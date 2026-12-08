import { NavLink } from "react-router";
import { cn } from "../../lib/cn.ts";

export interface NavItem {
  to: string;
  label: string;
}

/** Horizontal navigation for the public header and the member top bar (§5.2.4). */
export function TopNav({
  items,
  label,
  className,
}: {
  items: NavItem[];
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex items-center gap-1">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              className={({ isActive }) =>
                cn(
                  "inline-flex min-h-11 items-center rounded-md px-3 font-medium text-ink no-underline hover:bg-surface-2",
                  isActive && "text-primary underline decoration-2 underline-offset-8",
                )
              }
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
