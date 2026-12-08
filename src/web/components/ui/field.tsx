import { type ReactNode, useId } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

/** Props a `Field` passes to its control so label, help and error are linked. */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
  disabled?: boolean;
}

export interface FieldProps {
  label: string;
  description?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  /** Explicit id for the control (for example to link an error summary). */
  id?: string;
  children: (control: FieldControlProps) => ReactNode;
}

/**
 * Wraps every input (§5.5, A11Y-06): visible label, "(required)" in text,
 * description and error linked through `aria-describedby`.
 */
export function Field({
  label,
  description,
  error,
  required = false,
  disabled = false,
  className,
  id,
  children,
}: FieldProps) {
  const generated = useId();
  const controlId = id ?? `field-${generated}`;
  const descriptionId = `${controlId}-description`;
  const errorId = `${controlId}-error`;
  const describedBy = [description ? descriptionId : null, error ? errorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={controlId} className="font-medium text-ink">
        {label}
        {required ? (
          <span className="ms-1 font-normal text-ink-muted">{t("common.required")}</span>
        ) : null}
      </label>
      {description ? (
        <p id={descriptionId} className="text-ink-muted text-sm">
          {description}
        </p>
      ) : null}
      {children({
        id: controlId,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        ...(error ? { "aria-invalid": true as const } : {}),
        ...(required ? { "aria-required": true as const } : {}),
        ...(disabled ? { disabled: true } : {}),
      })}
      {error ? (
        <p id={errorId} className="font-medium text-danger text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
