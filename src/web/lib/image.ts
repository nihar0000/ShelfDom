/**
 * Shelf photo preparation (SPEC.md FR-SCAN-02, FR-SCAN-07): decode, downscale
 * the longest edge to 1600 px and re-encode as JPEG through a canvas, which
 * drops all EXIF metadata (including GPS). Quality 0.82, then 0.70 if the
 * result is still over 1.5 MiB.
 */
import { SCAN_IMAGE_MAX_BYTES, SCAN_IMAGE_MAX_EDGE_PX } from "../../shared/constants.ts";

export const JPEG_QUALITY = 0.82;
export const JPEG_FALLBACK_QUALITY = 0.7;

export class ImageTooLargeError extends Error {
  constructor() {
    super("image too large");
    this.name = "ImageTooLargeError";
  }
}

export class ImageDecodeError extends Error {
  constructor() {
    super("image could not be decoded");
    this.name = "ImageDecodeError";
  }
}

/** Target size keeping the aspect ratio, never upscaling. */
export function scaledSize(
  width: number,
  height: number,
  maxEdge = SCAN_IMAGE_MAX_EDGE_PX,
): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageDecodeError())),
      "image/jpeg",
      quality,
    );
  });
}

/** Returns a JPEG ready for `POST /scans`; throws `ImageTooLargeError` or `ImageDecodeError`. */
export async function prepareScanImage(source: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
  } catch {
    throw new ImageDecodeError();
  }
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new ImageDecodeError();
    context.drawImage(bitmap, 0, 0, width, height);
    for (const quality of [JPEG_QUALITY, JPEG_FALLBACK_QUALITY]) {
      const blob = await toJpeg(canvas, quality);
      if (blob.size <= SCAN_IMAGE_MAX_BYTES) return blob;
    }
    throw new ImageTooLargeError();
  } finally {
    bitmap.close();
  }
}
