import type { TextareaHTMLAttributes } from "react";
import { cn } from "../../lib/cn.ts";
import { CONTROL_CLASSES } from "./input.tsx";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: React.Ref<HTMLTextAreaElement>;
}

export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return <textarea rows={rows} className={cn(CONTROL_CLASSES, "py-2.5", className)} {...props} />;
}
