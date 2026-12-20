/** `/contact` (SPEC.md §2.1): static, pre-rendered public page. Content: `src/web/content/contact.md`. */

import { StaticPage } from "../components/layout/static-page.tsx";
import source from "../content/contact.md?raw";

export function ContactPage() {
  return <StaticPage source={source} />;
}
