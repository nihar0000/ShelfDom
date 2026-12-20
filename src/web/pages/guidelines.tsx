/** `/guidelines` (SPEC.md §2.1): static, pre-rendered public page. Content: `docs/legal/guidelines.md`. */
import source from "../../../docs/legal/guidelines.md?raw";
import { StaticPage } from "../components/layout/static-page.tsx";

export function GuidelinesPage() {
  return <StaticPage source={source} />;
}
