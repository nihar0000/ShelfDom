import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

/**
 * On client-side navigation, move focus to the page's H1 and announce the new
 * page title in a polite live region (A11Y-05). Skips the first render so the
 * initial page load keeps the browser's default focus.
 */
export function RouteAnnouncer() {
  const location = useLocation();
  const [message, setMessage] = useState("");
  const first = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per navigation by design
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Wait a frame so the new page has rendered and set its title.
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>("main h1");
      if (heading) {
        if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
        heading.focus();
      }
      setMessage(document.title);
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  );
}
