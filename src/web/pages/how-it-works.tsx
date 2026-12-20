/** `/how-it-works` (SPEC.md §2.1): static, pre-rendered public page. Content: `src/web/content/how-it-works.md`. */

import { StaticPage } from "../components/layout/static-page.tsx";
import source from "../content/how-it-works.md?raw";

export function HowItWorksPage() {
  return <StaticPage source={source} />;
}
