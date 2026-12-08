import { Switch as RadixSwitch } from "radix-ui";
import { useId } from "react";
import { cn } from "../../lib/cn.ts";

export interface SwitchProps {
  label: string;
  description?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  name?: string;
  id?: string;
  className?: string;
}

/** On/off setting with a visible label; Radix exposes role="switch" (A11Y-17). */
export function Switch({ label, description, className, id, ...props }: SwitchProps) {
  const generated = useId();
  const controlId = id ?? `switch-${generated}`;
  const descriptionId = description ? `${controlId}-description` : undefined;
  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <div className="flex flex-col">
        <label htmlFor={controlId} className="cursor-pointer text-ink">
          {label}
        </label>
        {description ? (
          <p id={descriptionId} className="text-ink-muted text-sm">
            {description}
          </p>
        ) : null}
      </div>
      <RadixSwitch.Root
        id={controlId}
        {...props}
        {...(descriptionId ? { "aria-describedby": descriptionId } : {})}
        className="relative inline-flex h-7 w-12 after:absolute after:-inset-2 after:content-[''] shrink-0 items-center rounded-full border-2 border-border-strong bg-surface-2 transition-colors duration-(--motion-fast) data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:cursor-not-allowed disabled:opacity-60"
      >
        <RadixSwitch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-ink-muted shadow-1 transition-transform duration-(--motion-fast) data-[state=checked]:translate-x-[1.375rem] data-[state=checked]:bg-on-primary" />
      </RadixSwitch.Root>
    </div>
  );
}
