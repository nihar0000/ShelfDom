/** Condition label (SPEC.md §2.4, §5.5). */
import type { CopyCondition } from "../../../shared/enums.ts";
import { conditionLabel } from "../../lib/format.ts";
import { Badge } from "../ui/badge.tsx";

export function ConditionBadge({ condition }: { condition: CopyCondition }) {
  return <Badge tone="outline">{conditionLabel(condition)}</Badge>;
}
