/**
 * `TalePanel` (SPEC.md §5.6, J9, FR-TALE-05 to 08, A11Y-15): hook, facts,
 * backstory with a decorative drop cap, sources with licences, the AI label
 * and **Listen**. Tales render as plain text only.
 */
import { Pause, Play, Square, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDisplayDate } from "../../../shared/dates.ts";
import { type Tale, taleSourceMarker } from "../../../shared/schemas/tales.ts";
import { useRequestTale, useTale } from "../../hooks/use-tale.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { pauseSpeech, resumeSpeech, speak, speechSupported, stopSpeech } from "../../lib/speech.ts";
import { Button } from "../ui/button.tsx";
import { Card } from "../ui/card.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { ReportDialog } from "./report-dialog.tsx";

const MARKER = /\s*\[(\d)\]\.?$/;

function splitFact(fact: string): { text: string; marker: number | null } {
  const match = MARKER.exec(fact);
  return match
    ? { text: fact.slice(0, match.index), marker: Number(match[1]) }
    : { text: fact, marker: null };
}

function spokenText(tale: Tale): string {
  return [tale.hook, ...tale.facts.map((fact) => splitFact(fact).text), tale.backstory]
    .filter(Boolean)
    .join(" ");
}

type Playback = "idle" | "playing" | "paused";

function ListenControls({ tale }: { tale: Tale }) {
  const [state, setState] = useState<Playback>("idle");
  const [supported] = useState(speechSupported);
  useEffect(() => () => (supported ? stopSpeech() : undefined), [supported]);
  if (!supported) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        aria-pressed={state !== "idle"}
        icon={<Volume2 className="size-4" />}
        onClick={() => {
          if (state === "idle") {
            speak(spokenText(tale), () => setState("idle"));
            setState("playing");
          }
        }}
      >
        {t("tale.listen")}
      </Button>
      {state !== "idle" ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            icon={state === "playing" ? <Pause className="size-4" /> : <Play className="size-4" />}
            onClick={() => {
              if (state === "playing") {
                pauseSpeech();
                setState("paused");
              } else {
                resumeSpeech();
                setState("playing");
              }
            }}
          >
            {state === "playing" ? t("tale.pause") : t("tale.resume")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<Square className="size-4" />}
            onClick={() => {
              stopSpeech();
              setState("idle");
            }}
          >
            {t("tale.stop")}
          </Button>
        </>
      ) : null}
    </div>
  );
}

function ReadyTale({ tale, canReport }: { tale: Tale; canReport: boolean }) {
  const [reporting, setReporting] = useState(false);
  return (
    <div className="flex flex-col gap-4 font-reading text-lg">
      <ListenControls tale={tale} />
      {tale.hook ? <p className="italic">{tale.hook}</p> : null}
      <ul className="flex list-disc flex-col gap-1 ps-5">
        {tale.facts.map((fact) => {
          const { text, marker } = splitFact(fact);
          return (
            <li key={fact}>
              {text}
              {marker !== null ? (
                <sup>
                  <a href={`#tale-source-${marker}`} aria-label={t("tale.source", { n: marker })}>
                    [{marker}]
                  </a>
                </sup>
              ) : null}
            </li>
          );
        })}
      </ul>
      {tale.backstory ? (
        <p className="first-letter:float-start first-letter:me-2 first-letter:font-display first-letter:text-6xl first-letter:leading-none">
          {tale.backstory}
        </p>
      ) : null}
      <div className="flex flex-col gap-1 font-sans text-base">
        <h3 className="font-semibold text-sm">{t("tale.sources")}</h3>
        <ol className="flex flex-col gap-1 text-sm">
          {tale.sources.map((source) => {
            const marker = taleSourceMarker(source);
            return (
              <li key={source.url} id={`tale-source-${marker}`}>
                [{marker}]{" "}
                <a href={source.url} rel="noopener noreferrer" target="_blank">
                  {t("tale.sourceLine", { title: source.title, licence: source.licence })}
                </a>
              </li>
            );
          })}
        </ol>
        <p className="text-ink-muted text-sm">{t("tale.aiLabel")}</p>
        {canReport ? (
          <div>
            <Button variant="link" size="sm" onClick={() => setReporting(true)}>
              {t("tale.report")}
            </Button>
          </div>
        ) : null}
        {reporting ? (
          <ReportDialog taleWorkId={tale.workId} onClose={() => setReporting(false)} />
        ) : null}
      </div>
    </div>
  );
}

export function TalePanel({
  workId,
  status,
  canRequest,
}: {
  workId: string;
  /** `taleStatus` from the book detail. */
  status: Tale["status"] | null;
  /** Members may ask for a Tale (FR-TALE-07). */
  canRequest: boolean;
}) {
  const request = useRequestTale(workId);
  const tale = useTale(workId, status !== null || request.isSuccess);
  const current = tale.data?.status ?? (request.isSuccess ? request.data.status : status);

  let body: React.ReactNode = null;
  if (current === "ready" && tale.data)
    body = <ReadyTale tale={tale.data} canReport={canRequest} />;
  else if (current === "generating")
    body = (
      <p className="flex items-center gap-2" role="status">
        <Spinner />
        {t("tale.writing")}
      </p>
    );
  // A Tale cleared by a moderator (FR-TALE-03) has no retry date and can be asked for again.
  else if (current === "unavailable" && !(canRequest && tale.data && tale.data.retryAfter === null))
    body = <p>{t("tale.unavailable")}</p>;
  else if (current === "ready") body = <Spinner />;
  else if (canRequest)
    body = (
      <div className="flex flex-col gap-2">
        <div>
          <Button variant="secondary" loading={request.isPending} onClick={() => request.mutate()}>
            {t("tale.request")}
          </Button>
        </div>
        {request.isError ? (
          <p role="alert" className="text-danger">
            {isApiError(request.error, "AI_BUDGET_EXHAUSTED")
              ? t("tale.budget")
              : isApiError(request.error, "TALE_RETRY_LATER")
                ? t("tale.retryLater", {
                    date: formatDisplayDate(
                      Date.parse(
                        String((request.error.details as { retryAfter?: string })?.retryAfter),
                      ),
                      Date.now(),
                    ),
                  })
                : request.error.message}
          </p>
        ) : null}
      </div>
    );
  if (body === null) return null;
  return (
    <Card
      as="section"
      className="flex flex-col gap-3 p-4 md:col-span-2"
      aria-labelledby="tale-heading"
    >
      <h2 id="tale-heading" className="font-display text-lg">
        {t("tale.heading")}
      </h2>
      {body}
    </Card>
  );
}
