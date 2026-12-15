/**
 * Barcode reading (SPEC.md FR-BAR-01, FR-BAR-02, PERF-03). Uses the browser's
 * `BarcodeDetector` (EAN-13) when available; otherwise loads `zxing-wasm` on
 * demand, with its WebAssembly file served from our own origin (CSP `'self'`).
 */
import { isBookEan } from "../../shared/isbn.ts";

export interface BarcodeReader {
  /** The first valid book EAN (978/979, valid checksum) in the frame, or null. */
  read(source: HTMLVideoElement): Promise<string | null>;
}

interface DetectedBarcode {
  rawValue: string;
}
interface NativeDetector {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface NativeDetectorConstructor {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

/** FR-BAR-02: only 13-digit book EANs with a valid checksum. */
export function pickBookEan(values: readonly string[]): string | null {
  return values.find((value) => isBookEan(value)) ?? null;
}

async function nativeReader(): Promise<BarcodeReader | null> {
  const Detector = (globalThis as { BarcodeDetector?: NativeDetectorConstructor }).BarcodeDetector;
  if (!Detector) return null;
  try {
    if (!(await Detector.getSupportedFormats()).includes("ean_13")) return null;
  } catch {
    return null;
  }
  const detector = new Detector({ formats: ["ean_13"] });
  return {
    async read(video) {
      const found = await detector.detect(video);
      return pickBookEan(found.map((code) => code.rawValue));
    },
  };
}

async function wasmReader(): Promise<BarcodeReader> {
  const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
    import("zxing-wasm/reader"),
    import("zxing-wasm/reader/zxing_reader.wasm?url"),
  ]);
  prepareZXingModule({
    overrides: { locateFile: (path: string) => (path.endsWith(".wasm") ? wasmUrl : path) },
  });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas unavailable");
  return {
    async read(video) {
      if (video.videoWidth === 0) return null;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      context.drawImage(video, 0, 0);
      const results = await readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), {
        formats: ["EAN13"],
        maxNumberOfSymbols: 1,
      });
      return pickBookEan(results.filter((result) => result.isValid).map((result) => result.text));
    },
  };
}

/** Native detector first, else the WebAssembly fallback; throws if neither can run. */
export async function createBarcodeReader(): Promise<BarcodeReader> {
  return (await nativeReader()) ?? wasmReader();
}
