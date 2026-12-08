import type { ComponentPropsWithoutRef, ElementType } from "react";

type VisuallyHiddenProps<T extends ElementType> = {
  as?: T;
} & Omit<ComponentPropsWithoutRef<T>, "as">;

/** Text for screen readers only (§5.5). */
export function VisuallyHidden<T extends ElementType = "span">({
  as,
  ...props
}: VisuallyHiddenProps<T>) {
  const Component: ElementType = as ?? "span";
  return <Component className="sr-only" {...props} />;
}
