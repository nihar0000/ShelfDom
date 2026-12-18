/**
 * Forward Sortation Areas (SPEC.md §4.5, §4.10): parse a postal code to its FSA,
 * look it up in the bundled GeoNames dataset, label it, and compute distances.
 * Only the FSA is ever kept (FR-ONB-02). The dataset is imported here only, so
 * the browser bundle (which validates the format through `schemas/common.ts`)
 * never carries it.
 */
import type { RadiusKm } from "../constants.ts";
import { POSTAL_CODE_REGEX } from "../schemas/common.ts";
import data from "./fsa-data.json" with { type: "json" };

export interface FsaInfo {
  fsa: string;
  /** GeoNames place name. */
  place: string;
  /** Province or territory code, for example "ON". */
  province: string;
  lat: number;
  lng: number;
}

interface RawEntry {
  p: string;
  pr: string;
  lat: number;
  lng: number;
}

const DATASET = data as Record<string, RawEntry>;

/**
 * The FSA (first three characters, uppercase) of a full postal code or an FSA,
 * or null when the format is invalid (§2.6). Existence is checked by `lookupFsa`.
 */
export function toFsa(input: string): string | null {
  const value = input.trim();
  return POSTAL_CODE_REGEX.test(value) ? value.slice(0, 3).toUpperCase() : null;
}

export function lookupFsa(fsa: string): FsaInfo | null {
  const key = fsa.toUpperCase();
  const entry = Object.hasOwn(DATASET, key) ? DATASET[key] : undefined;
  if (!entry) return null;
  return { fsa: key, place: entry.p, province: entry.pr, lat: entry.lat, lng: entry.lng };
}

/** Quebec FSAs start with G, H or J (§4.10). */
export function isQuebecFsa(fsa: string): boolean {
  return /^[GHJ]/i.test(fsa);
}

/**
 * Area label (§2.4): "{place} area", keeping only the first neighbourhood in
 * brackets: "Scarborough (Malvern / Rouge River)" → "Scarborough (Malvern) area".
 */
export function placeLabel(place: string): string {
  return `${place.replace(/\(\s*([^/)]+?)\s*\/[^)]*\)/, "($1)")} area`;
}

export function areaLabel(fsa: string): string | null {
  const info = lookupFsa(fsa);
  return info ? placeLabel(info.place) : null;
}

const EARTH_RADIUS_KM = 6_371.0088;
const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in km between two points (Haversine, §4.5). */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance between two FSA centroids, or null when either is unknown. */
export function fsaDistanceKm(from: string, to: string): number | null {
  const a = lookupFsa(from);
  const b = lookupFsa(to);
  return a && b ? haversineKm(a, b) : null;
}

const withinCache = new Map<string, ReadonlyMap<string, number>>();

/**
 * Every FSA within `radiusKm` of `originFsa`, with its distance, memoized per
 * isolate (§4.5). Empty when the origin is unknown.
 */
export function fsasWithin(originFsa: string, radiusKm: RadiusKm): ReadonlyMap<string, number> {
  const key = `${originFsa.toUpperCase()}:${radiusKm}`;
  const cached = withinCache.get(key);
  if (cached) return cached;
  const origin = lookupFsa(originFsa);
  const result = new Map<string, number>();
  if (origin) {
    for (const [fsa, entry] of Object.entries(DATASET)) {
      const distance = haversineKm(origin, entry);
      if (distance <= radiusKm) result.set(fsa, distance);
    }
  }
  withinCache.set(key, result);
  return result;
}

/**
 * §2.4 distance display: under 1 km → "under 1 km"; 1 to 10 km → "~N km";
 * over 10 km → "~N km" rounded to the nearest 5.
 */
export function formatDistance(km: number): string {
  if (km < 1) return "under 1 km";
  if (km <= 10) return `~${Math.round(km)} km`;
  return `~${Math.round(km / 5) * 5} km`;
}
