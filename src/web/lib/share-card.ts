/**
 * The Crest share card (SPEC.md FR-CREST-08): a 1080×1350 PNG drawn in the
 * browser (no server rendering), shared with the Web Share API when it accepts
 * files, otherwise downloaded.
 */
import type { CrestTier } from "../../shared/enums.ts";
import { CHARGE_PATHS, crestDesign, DIVISION_PATHS, SHIELD_PATH } from "./crest-art.ts";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

export interface ShareCardInput {
  handle: string;
  crestSeed: number;
  tier: CrestTier;
  tierName: string;
  score: number;
  /** Lower bound of the next tier, or null at the top tier. */
  nextThreshold: number | null;
  rarestTitles: readonly string[];
  rarestHeading: string;
  domain: string;
}

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** Shorten text to fit `width`, adding an ellipsis. */
function fitText(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > width) end -= 1;
  return `${text.slice(0, end)}…`;
}

/** Draw the card; returns a PNG blob. */
export async function drawShareCard(input: ShareCardInput): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");

  // The card always uses the light parchment palette (§5.2.1), whatever the page theme.
  const parchment = "#f6efdf";
  const ink = "#2a1f16";
  const muted = "#5a4836";
  const track = "#efe4cc";
  const tierColour = cssVar(`--color-tier-${input.tier}`, "#7a5c3e");
  const display = cssVar("--font-display", "serif");
  const body = cssVar("--font-reading", "serif");

  ctx.fillStyle = parchment;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.strokeStyle = tierColour;
  ctx.lineWidth = 12;
  ctx.strokeRect(36, 36, CARD_WIDTH - 72, CARD_HEIGHT - 72);

  // Shield: the member's own crest, framed in the tier colour (64×72 art scaled ×5).
  const design = crestDesign(input.crestSeed);
  ctx.save();
  ctx.translate(CARD_WIDTH / 2 - 160, 110);
  ctx.scale(5, 5);
  const shield = new Path2D(SHIELD_PATH);
  ctx.save();
  ctx.clip(shield);
  ctx.fillStyle = design.field;
  ctx.fill(shield);
  const division = DIVISION_PATHS[design.division];
  if (division) {
    ctx.fillStyle = design.second;
    ctx.fill(new Path2D(division));
  }
  ctx.restore();
  ctx.save();
  ctx.translate(17, 18);
  ctx.scale(1.25, 1.25);
  ctx.strokeStyle = design.ink;
  ctx.lineWidth = 1.75;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(CHARGE_PATHS[design.charge]));
  ctx.restore();
  ctx.strokeStyle = tierColour;
  ctx.lineWidth = 2.5;
  ctx.stroke(shield);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.fillStyle = tierColour;
  ctx.font = `120px ${display}`;
  ctx.fillText(input.tierName, CARD_WIDTH / 2, 600);

  // Score bar: progress from 0 to the next tier (full at the top tier).
  const barX = 140;
  const barWidth = CARD_WIDTH - 280;
  const filled = input.nextThreshold === null ? 1 : Math.min(1, input.score / input.nextThreshold);
  ctx.fillStyle = track;
  ctx.fillRect(barX, 650, barWidth, 28);
  ctx.fillStyle = tierColour;
  ctx.fillRect(barX, 650, barWidth * filled, 28);
  ctx.fillStyle = muted;
  ctx.font = `40px ${body}`;
  ctx.fillText(input.score.toFixed(3), CARD_WIDTH / 2, 740);

  // shortcut: rarest finds are styled title text only (spec allows this when covers can't be drawn cross-origin); draw covers once the cover host sends CORS headers.
  ctx.fillStyle = ink;
  ctx.font = `52px ${display}`;
  ctx.fillText(input.rarestHeading, CARD_WIDTH / 2, 850);
  ctx.font = `italic 44px ${body}`;
  input.rarestTitles.slice(0, 3).forEach((title, index) => {
    ctx.fillText(fitText(ctx, title, barWidth), CARD_WIDTH / 2, 930 + index * 70);
  });

  ctx.fillStyle = muted;
  ctx.font = `44px ${body}`;
  ctx.fillText(`@${input.handle}`, CARD_WIDTH / 2, 1200);
  ctx.font = `36px ${display}`;
  ctx.fillText(input.domain, CARD_WIDTH / 2, 1260);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The card could not be drawn."))),
      "image/png",
    );
  });
}

/** Share the PNG with the device share sheet, or download it. Cancelling the sheet is not an error. */
export async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<void> {
  const file = new File([blob], filename, { type: "image/png" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // Any other share failure falls back to a download.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
