import { Check } from "lucide-react";
import { Checkbox as RadixCheckbox } from "radix-ui";
import { useId } from "react";
import { cn } from "../../lib/cn.ts";

export interface CheckboxProps {
  label: string;
  description?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  invalid?: boolean;
  className?: string;
}

/** Radix checkbox with a visible, clickable label (§5.5, A11Y-17). */
export function Checkbox({
  label,
  description,
  onCheckedChange,
  invalid = false,
  className,
  id,
  ...props
}: CheckboxProps) {
  const generated = useId();
  const controlId = id ?? `checkbox-${generated}`;
  const descriptionId = description ? `${controlId}-description` : undefined;
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <RadixCheckbox.Root
        id={controlId}
        {...props}
        {...(descriptionId ? { "aria-describedby": descriptionId } : {})}
        {...(invalid ? { "aria-invalid": true } : {})}
        onCheckedChange={(state) => onCheckedChange?.(state === true)}
        className="relative mt-0.5 inline-flex size-6 after:absolute after:-inset-2.5 after:content-[''] shrink-0 items-center justify-center rounded-sm border-2 border-border-strong bg-surface text-on-primary aria-invalid:border-danger data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:cursor-not-allowed disabled:opacity-60"
      >
        <RadixCheckbox.Indicator>
          <Check className="size-4" strokeWidth={3} aria-hidden="true" />
        </RadixCheckbox.Indicator>
      </RadixCheckbox.Root>
      <div className="flex flex-col">
        <label htmlFor={controlId} className="min-h-6 cursor-pointer text-ink">
          {label}
        </label>
        {description ? (
          <p id={descriptionId} className="text-ink-muted text-sm">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}
