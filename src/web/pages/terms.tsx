/** `/terms` (SPEC.md §2.1): static, pre-rendered public page. Content: `docs/legal/terms.md`. */
import source from "../../../docs/legal/terms.md?raw";
import { StaticPage } from "../components/layout/static-page.tsx";

export function TermsPage() {
  return <StaticPage source={source} />;
}
