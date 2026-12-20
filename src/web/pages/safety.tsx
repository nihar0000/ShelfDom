/** `/safety` (SPEC.md §2.1): static, pre-rendered public page. Content: `src/web/content/safety.md`. */

import { StaticPage } from "../components/layout/static-page.tsx";
import source from "../content/safety.md?raw";

export function SafetyPage() {
  return <StaticPage source={source} />;
}
