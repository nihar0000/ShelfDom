import { DropdownMenu as RadixDropdownMenu } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface DropdownMenuProps {
  /** The trigger element (rendered `asChild`): a button with an accessible name. */
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
}

/** Radix menu: arrow keys, typeahead, Esc closes and focus returns (§5.5). */
export function DropdownMenu({ trigger, children, align = "end" }: DropdownMenuProps) {
  return (
    <RadixDropdownMenu.Root>
      <RadixDropdownMenu.Trigger asChild>{trigger}</RadixDropdownMenu.Trigger>
      <RadixDropdownMenu.Portal>
        <RadixDropdownMenu.Content
          align={align}
          sideOffset={6}
          className="z-(--z-dropdown) min-w-48 border border-border-strong bg-surface p-1 shadow-3"
        >
          {children}
        </RadixDropdownMenu.Content>
      </RadixDropdownMenu.Portal>
    </RadixDropdownMenu.Root>
  );
}

const ITEM_CLASSES =
  "flex min-h-11 cursor-pointer select-none items-center gap-3 px-3 text-ink no-underline outline-none data-highlighted:bg-surface-2 data-disabled:opacity-60";

export interface DropdownMenuItemProps {
  children: ReactNode;
  onSelect?: () => void;
  /** Render the child (for example a router `Link`) as the item. */
  asChild?: boolean;
  disabled?: boolean;
  className?: string;
}

export function DropdownMenuItem({
  children,
  onSelect,
  asChild,
  disabled,
  className,
}: DropdownMenuItemProps) {
  return (
    <RadixDropdownMenu.Item
      {...(onSelect ? { onSelect } : {})}
      {...(asChild ? { asChild } : {})}
      {...(disabled ? { disabled } : {})}
      className={cn(ITEM_CLASSES, className)}
    >
      {children}
    </RadixDropdownMenu.Item>
  );
}

export function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return (
    <RadixDropdownMenu.Label className="px-3 py-2 text-ink-muted text-sm">
      {children}
    </RadixDropdownMenu.Label>
  );
}

export function DropdownMenuSeparator() {
  return <RadixDropdownMenu.Separator className="my-1 h-px bg-border" />;
}
