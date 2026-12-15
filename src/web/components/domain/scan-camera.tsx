/**
 * Shelf capture (SPEC.md FR-SCAN-01, E-2.1, §5.5): rear-camera preview with a
 * framing guide, or a file picker, which is always offered. The captured frame
 * goes to the parent as a Blob; nothing is kept after it is handed over.
 */
import { Camera, ImageUp } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { t } from "../../i18n/t.ts";
import { Button, buttonClasses } from "../ui/button.tsx";

export interface ScanCameraProps {
  onPhoto: (photo: Blob) => void;
  disabled?: boolean;
}

type CameraState = "idle" | "starting" | "live" | "denied";

export function ScanCamera({ onPhoto, disabled = false }: ScanCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileId = useId();
  const [state, setState] = useState<CameraState>("idle");

  const stop = () => {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
  };
  useEffect(
    () => () => {
      for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    },
    [],
  );

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("denied");
      return;
    }
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      setState("live");
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setState("denied");
    }
  };

  const capture = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        stop();
        setState("idle");
        onPhoto(blob);
      },
      "image/jpeg",
      0.95,
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {state === "live" ? (
        <div className="relative overflow-hidden rounded-md border border-border-strong bg-ink">
          <video
            ref={videoRef}
            aria-label={t("scan.cameraLabel")}
            playsInline
            muted
            className="aspect-[4/3] w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-[6%] inset-y-[22%] rounded-sm border-2 border-surface border-dashed"
          />
          <p className="absolute inset-x-0 bottom-2 text-center text-sm text-surface">
            {t("scan.framing")}
          </p>
        </div>
      ) : null}
      {state === "denied" ? (
        <p role="alert" className="text-ink">
          {t("scan.cameraDenied")}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {state === "live" ? (
          <>
            <Button icon={<Camera className="size-5" />} onClick={capture} disabled={disabled}>
              {t("scan.capture")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                stop();
                setState("idle");
              }}
            >
              {t("copy.cancel")}
            </Button>
          </>
        ) : state !== "denied" ? (
          <Button
            icon={<Camera className="size-5" />}
            onClick={() => void start()}
            loading={state === "starting"}
            disabled={disabled}
          >
            {t("scan.startCamera")}
          </Button>
        ) : null}
        <label
          htmlFor={fileId}
          className={buttonClasses(
            state === "denied" ? "primary" : "secondary",
            "md",
            disabled ? "pointer-events-none opacity-60" : "cursor-pointer",
          )}
        >
          <ImageUp className="size-5" aria-hidden="true" />
          {t("scan.upload")}
        </label>
        <input
          id={fileId}
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={disabled}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              stop();
              setState("idle");
              onPhoto(file);
            }
          }}
        />
      </div>
    </div>
  );
}
