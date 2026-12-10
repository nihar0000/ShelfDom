import { useId } from "react";
import { cn } from "../../lib/cn.ts";
import { CHARGE_PATHS, crestDesign, DIVISION_PATHS, SHIELD_PATH } from "../../lib/crest-art.ts";

export interface CrestAvatarProps {
  seed: number;
  /** Accessible name; omit when the crest is decorative next to the name. */
  label?: string;
  className?: string;
}

/** The generated heraldic crest (§5.3, FR-PROF-05). */
export function CrestAvatar({ seed, label, className }: CrestAvatarProps) {
  const design = crestDesign(seed);
  const clipId = `crest-${useId().replace(/:/g, "")}`;
  const division = DIVISION_PATHS[design.division];
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: labelled crests render a <title>; unlabelled ones are aria-hidden.
    <svg
      viewBox="0 0 64 72"
      className={cn("shrink-0", className)}
      role={label ? "img" : undefined}
      aria-hidden={label ? undefined : true}
      data-division={design.division}
      data-charge={design.charge}
    >
      {label ? <title>{label}</title> : null}
      <defs>
        <clipPath id={clipId}>
          <path d={SHIELD_PATH} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path d={SHIELD_PATH} fill={design.field} />
        {division ? <path d={division} fill={design.second} /> : null}
      </g>
      <g
        transform="translate(17 18) scale(1.25)"
        fill="none"
        stroke={design.ink}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={CHARGE_PATHS[design.charge]} />
      </g>
      <path
        d={SHIELD_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
