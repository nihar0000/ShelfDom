import { RadioGroup as RadixRadioGroup } from "radix-ui";
import { useId } from "react";
import { cn } from "../../lib/cn.ts";

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
}

export interface RadioGroupProps {
  legend: string;
  options: readonly RadioOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  className?: string;
}

/** A labelled fieldset of Radix radios; arrow keys move between options (§5.5). */
export function RadioGroup({
  legend,
  options,
  value,
  onValueChange,
  name,
  disabled,
  className,
}: RadioGroupProps) {
  const groupId = useId();
  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-1 font-medium text-ink">{legend}</legend>
      <RadixRadioGroup.Root
        {...(value === undefined ? {} : { value })}
        {...(onValueChange ? { onValueChange } : {})}
        {...(name ? { name } : {})}
        {...(disabled ? { disabled } : {})}
        className="flex flex-col gap-3"
      >
        {options.map((option) => {
          const id = `${groupId}-${option.value}`;
          const descriptionId = option.description ? `${id}-description` : undefined;
          return (
            <div key={option.value} className="flex items-start gap-3">
              <RadixRadioGroup.Item
                id={id}
                value={option.value}
                {...(descriptionId ? { "aria-describedby": descriptionId } : {})}
                className="relative mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-border-strong bg-surface after:absolute after:-inset-2.5 after:content-[''] data-[state=checked]:border-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RadixRadioGroup.Indicator className="block size-3 rounded-full bg-primary" />
              </RadixRadioGroup.Item>
              <div className="flex flex-col">
                <label htmlFor={id} className="min-h-6 cursor-pointer text-ink">
                  {option.label}
                </label>
                {option.description ? (
                  <p id={descriptionId} className="text-ink-muted text-sm">
                    {option.description}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
      </RadixRadioGroup.Root>
    </fieldset>
  );
}
