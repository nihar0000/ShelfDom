/** `/privacy` (SPEC.md §2.1): static, pre-rendered public page. Content: `docs/legal/privacy.md`. */
import source from "../../../docs/legal/privacy.md?raw";
import { StaticPage } from "../components/layout/static-page.tsx";

export function PrivacyPage() {
  return <StaticPage source={source} />;
}
