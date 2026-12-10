/**
 * Generated crest avatars (SPEC.md §5.3, FR-PROF-05): a heater shield drawn
 * deterministically from `crest_seed` with mulberry32. Original line icons.
 */

/** mulberry32: a tiny, fast 32-bit seeded PRNG returning [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const TINCTURES = [
  { name: "gules", fill: "#7b1e2b" },
  { name: "azure", fill: "#1f4e79" },
  { name: "vert", fill: "#2f5d3a" },
  { name: "purpure", fill: "#5b2a6e" },
  { name: "sable", fill: "#24201b" },
  { name: "or", fill: "#c9a227" },
] as const;

export const DIVISIONS = ["none", "per-pale", "per-fess", "per-bend", "quarterly"] as const;
export const CHARGES = [
  "book",
  "quill",
  "key",
  "tower",
  "star",
  "lantern",
  "owl",
  "scroll",
] as const;

export type Division = (typeof DIVISIONS)[number];
export type Charge = (typeof CHARGES)[number];

export interface CrestDesign {
  field: string;
  /** Second tincture for divided fields. */
  second: string;
  division: Division;
  charge: Charge;
  /** Line colour of the charge, chosen for contrast with the field. */
  ink: string;
}

const ARGENT = "#f3ead7";
const SABLE_INK = "#1c1a17";

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] as T;
}

export function crestDesign(seed: number): CrestDesign {
  const random = mulberry32(seed);
  const field = pick(TINCTURES, random);
  const others = TINCTURES.filter((tincture) => tincture.name !== field.name);
  const second = pick(others, random);
  const division = pick(DIVISIONS, random);
  const charge = pick(CHARGES, random);
  const lightField = field.name === "or" || (division !== "none" && second.name === "or");
  return {
    field: field.fill,
    second: second.fill,
    division,
    charge,
    ink: lightField ? SABLE_INK : ARGENT,
  };
}

/** A new random seed for **Re-roll** (unsigned 32-bit). */
export function newCrestSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

/** Heater shield in a 64 × 72 box. */
export const SHIELD_PATH = "M6 6h52v26c0 17-11 29-26 36C17 61 6 49 6 32Z";

/** Areas of the second tincture per division, clipped to the shield. */
export const DIVISION_PATHS: Record<Division, string | null> = {
  none: null,
  "per-pale": "M32 0h32v72H32Z",
  "per-fess": "M0 34h64v38H0Z",
  "per-bend": "M0 0h64L0 72Z",
  quarterly: "M32 0h32v34H32ZM0 34h32v38H0Z",
};

/** Charges as 24 × 24 line drawings (stroke only), placed at the shield's centre. */
export const CHARGE_PATHS: Record<Charge, string> = {
  book: "M4 6c3-1 6-1 8 1 2-2 5-2 8-1v12c-3-1-6-1-8 1-2-2-5-2-8-1ZM12 7v12",
  quill: "M19 3C12 4 7 9 6 17l-1 4M19 3c-1 6-5 10-11 11M9 11l3 1",
  key: "M9 9m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M13 9h8M18 9v3M21 9v2",
  tower: "M6 21V7h2V5h2v2h4V5h2v2h2v14ZM10 21v-4a2 2 0 0 1 4 0v4M11 11h2",
  star: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7Z",
  lantern: "M9 4h6M12 2v2M8 7h8l-1 11H9ZM7 7h10M8 18h8M12 11v4",
  owl: "M6 7l2 2M18 7l-2 2M6 9c0 7 2 11 6 11s6-4 6-11c-2-2-10-2-12 0ZM10 12m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M14 12m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M12 14v1.5",
  scroll:
    "M7 5h11a2 2 0 0 1 0 4H8M7 5a2 2 0 0 0-2 2v10a2 2 0 0 0 4 0V9M9 17h9a2 2 0 0 0 2-2V9M11 12h5",
};
