/**
 * Barcode scanner (SPEC.md FR-BAR-01 to FR-BAR-03, E-3.2, §5.5): continuous
 * camera scanning with a reticle, a visual confirmation and a 50 ms vibration,
 * and manual ISBN entry that is always visible.
 */
import { ScanBarcode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toIsbn13 } from "../../../shared/isbn.ts";
import { t } from "../../i18n/t.ts";
import type { BarcodeReader } from "../../lib/barcode.ts";
import { Button } from "../ui/button.tsx";
import { Field } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";

const SCAN_INTERVAL_MS = 250;
const REPEAT_IGNORE_MS = 3_000;

export interface BarcodeScannerProps {
  /** Called with a valid ISBN-13. */
  onIsbn: (isbn13: string) => void;
  busy?: boolean;
}

type CameraState = "off" | "starting" | "on" | "denied" | "unavailable";

export function BarcodeScanner({ onIsbn, busy = false }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastRef = useRef<{ isbn: string; at: number } | null>(null);
  const onIsbnRef = useRef(onIsbn);
  onIsbnRef.current = onIsbn;
  const [camera, setCamera] = useState<CameraState>("off");
  const [found, setFound] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  const stop = () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
  };
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    },
    [],
  );

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera("unavailable");
      return;
    }
    setCamera("starting");
    let reader: BarcodeReader;
    try {
      const { createBarcodeReader } = await import("../../lib/barcode.ts");
      reader = await createBarcodeReader();
    } catch {
      setCamera("unavailable");
      return;
    }
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
    } catch {
      setCamera("denied");
      return;
    }
    setCamera("on");
    requestAnimationFrame(() => {
      const video = videoRef.current;
      if (!video || !streamRef.current) return;
      video.srcObject = streamRef.current;
      void video.play();
      let reading = false;
      timerRef.current = window.setInterval(async () => {
        if (reading || video.readyState < 2) return;
        reading = true;
        try {
          const isbn = await reader.read(video);
          const last = lastRef.current;
          if (isbn && !(last && last.isbn === isbn && Date.now() - last.at < REPEAT_IGNORE_MS)) {
            lastRef.current = { isbn, at: Date.now() };
            setFound(isbn);
            navigator.vibrate?.(50);
            onIsbnRef.current(isbn);
          }
        } catch {
          // A frame that can't be decoded is skipped; scanning continues.
        } finally {
          reading = false;
        }
      }, SCAN_INTERVAL_MS);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="barcode-heading">
        <h2 id="barcode-heading" className="font-display text-xl">
          {t("barcode.heading")}
        </h2>
        {camera === "on" ? (
          <div className="relative overflow-hidden rounded-md border border-border-strong bg-ink">
            <video
              ref={videoRef}
              aria-label={t("barcode.cameraLabel")}
              playsInline
              muted
              className="aspect-[4/3] w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-[15%] top-[35%] h-[30%] rounded-sm border-2 border-accent"
            />
            <p className="absolute inset-x-0 bottom-2 text-center text-sm text-surface">
              {t("barcode.aim")}
            </p>
          </div>
        ) : null}
        <p role="status" className="text-ink">
          {camera === "denied"
            ? t("barcode.cameraDenied")
            : camera === "unavailable"
              ? t("barcode.unavailable")
              : found
                ? t("barcode.found", { isbn: found })
                : ""}
        </p>
        {camera === "on" ? (
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => {
              stop();
              setCamera("off");
            }}
          >
            {t("barcode.stopCamera")}
          </Button>
        ) : camera === "off" || camera === "starting" ? (
          <Button
            icon={<ScanBarcode className="size-5" />}
            className="self-start"
            loading={camera === "starting"}
            onClick={() => void start()}
          >
            {t("barcode.startCamera")}
          </Button>
        ) : null}
      </section>
      <form
        noValidate
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const isbn13 = toIsbn13(manual);
          if (!isbn13) {
            setManualError(t("barcode.invalid"));
            return;
          }
          setManualError(null);
          onIsbn(isbn13);
        }}
      >
        <Field
          label={t("barcode.manualLabel")}
          description={t("barcode.manualHelp")}
          error={manualError}
          className="flex-1"
        >
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              autoComplete="off"
              maxLength={17}
              value={manual}
              onChange={(event) => setManual(event.target.value)}
            />
          )}
        </Field>
        <Button type="submit" loading={busy} loadingText={t("barcode.looking")}>
          {t("barcode.manualSubmit")}
        </Button>
      </form>
    </div>
  );
}
