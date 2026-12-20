/** §3.8 rule 9: the licence check covers production packages, not optional peers linked from dev tools. */
import { describe, expect, it } from "vitest";
import {
  isAllowed,
  licenceOf,
  type Manifest,
  productionPackages,
} from "../../scripts/check-licences.ts";

const MANIFESTS: Record<string, Manifest> = {
  "/sdk": {
    name: "sdk",
    license: "MIT",
    peerDependenciesMeta: { vite: { optional: true }, shared: { optional: true } },
  },
  "/vite": { name: "vite", license: "MIT" },
  "/css": { name: "css", license: "MPL-2.0" },
  "/shared": { name: "shared", license: "ISC" },
  "/app": { name: "app", license: { type: "Apache-2.0" } },
};

describe("Licence check", () => {
  it("§3.8 rule 9 skips optional peers, but still checks a peer that is a production dependency itself", () => {
    const found = productionPackages(
      {
        sdk: {
          path: "/sdk",
          dependencies: {
            vite: { path: "/vite", dependencies: { css: { path: "/css" } } },
            shared: { path: "/shared" },
          },
        },
        app: { path: "/app", dependencies: { shared: { path: "/shared" } } },
      },
      (path) => MANIFESTS[path] as Manifest,
    );
    expect([...found.values()].map((manifest) => manifest.name).sort()).toEqual([
      "app",
      "sdk",
      "shared",
    ]);
  });

  it("§6.12 reads every manifest licence form and applies the allowlist", () => {
    expect(licenceOf({ name: "a", license: { type: "ISC" } })).toBe("ISC");
    expect(licenceOf({ name: "b", licenses: [{ type: "MIT" }, { type: "GPL-2.0" }] })).toBe(
      "MIT OR GPL-2.0",
    );
    expect(licenceOf({ name: "c" })).toBe("UNKNOWN");
    expect(isAllowed("(MIT OR GPL-3.0)")).toBe(true);
    expect(isAllowed("Apache-2.0 AND LGPL-3.0-or-later")).toBe(false);
    expect(isAllowed("UNKNOWN")).toBe(false);
  });
});
