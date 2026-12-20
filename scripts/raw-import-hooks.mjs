/**
 * Node module hooks for `scripts/prerender.tsx`: Vite's `?raw` imports (static
 * page Markdown) become modules whose default export is the file's text.
 * Loaded with `tsx --import ./scripts/raw-import-hooks.mjs`.
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const RAW = "?raw";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.endsWith(RAW)) return nextResolve(specifier, context);
    const { url } = nextResolve(specifier.slice(0, -RAW.length), context);
    return { url: `${url}${RAW}`, format: "module", shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(RAW)) return nextLoad(url, context);
    const text = readFileSync(new URL(url.slice(0, -RAW.length)), "utf8");
    return {
      format: "module",
      source: `export default ${JSON.stringify(text)};`,
      shortCircuit: true,
    };
  },
});
