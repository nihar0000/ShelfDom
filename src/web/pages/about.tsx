/** `/about` (SPEC.md §2.1): static, pre-rendered public page. Content: `src/web/content/about.md`. */

import { StaticPage } from "../components/layout/static-page.tsx";
import source from "../content/about.md?raw";

export function AboutPage() {
  return <StaticPage source={source} />;
}
