import { Check, ChevronDown } from "lucide-react";
import { Select as RadixSelect } from "radix-ui";
import { cn } from "../../lib/cn.ts";
import type { FieldControlProps } from "./field.tsx";
import { CONTROL_CLASSES } from "./input.tsx";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends FieldControlProps {
  options: readonly SelectOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  name?: string;
  className?: string;
}

/** Radix select inside a `Field`: arrow-key navigation, typeahead (§5.5). */
export function Select({
  options,
  value,
  onValueChange,
  placeholder,
  name,
  className,
  id,
  disabled,
  ...aria
}: SelectProps) {
  return (
    <RadixSelect.Root
      {...(value === undefined ? {} : { value })}
      {...(onValueChange ? { onValueChange } : {})}
      {...(name ? { name } : {})}
      {...(disabled ? { disabled } : {})}
    >
      <RadixSelect.Trigger
        id={id}
        {...aria}
        className={cn(
          CONTROL_CLASSES,
          "flex min-h-11 items-center justify-between gap-2 text-start",
          className,
        )}
      >
        <RadixSelect.Value {...(placeholder ? { placeholder } : {})} />
        <RadixSelect.Icon>
          <ChevronDown aria-hidden="true" className="size-4 text-ink-muted" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          // Above --z-modal: selects also open inside dialogs (the copy edit form).
          className="z-[calc(var(--z-modal)+1)] max-h-72 min-w-(--radix-select-trigger-width) overflow-hidden border border-border-strong bg-surface shadow-3"
        >
          <RadixSelect.Viewport className="p-1">
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                className="relative flex min-h-11 cursor-pointer select-none items-center ps-8 pe-3 text-ink outline-none data-highlighted:bg-surface-2"
              >
                <RadixSelect.ItemIndicator className="absolute start-2 inline-flex">
                  <Check aria-hidden="true" className="size-4 text-primary" />
                </RadixSelect.ItemIndicator>
                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
