/**
 * `GET /api/v1/geo/fsa/:code` (SPEC.md §4.7.2): validate a postal code or FSA
 * and return its area label. Public; nothing is stored.
 */
import { Hono } from "hono";
import { isQuebecFsa, lookupFsa, placeLabel, toFsa } from "../../shared/geo/fsa.ts";
import type { FsaResponse } from "../../shared/schemas/me.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";

export const geoRoutes = new Hono<AppEnv>().get("/geo/fsa/:code", (c) => {
  const fsa = toFsa(decodeURIComponent(c.req.param("code")));
  if (!fsa) throw new AppError("POSTAL_CODE_INVALID");
  const info = lookupFsa(fsa);
  if (!info) throw new AppError("FSA_NOT_FOUND");
  const body: FsaResponse = {
    fsa,
    areaLabel: placeLabel(info.place),
    province: info.province,
    quebec: isQuebecFsa(fsa),
  };
  c.header("Cache-Control", "public, max-age=300");
  return c.json(body);
});
