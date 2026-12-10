import { useState } from "react";
import type { Avatar as AvatarData } from "../../../shared/schemas/me.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { CrestAvatar } from "../domain/crest-avatar.tsx";

export interface AvatarProps {
  avatar: AvatarData;
  displayName: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZES = { sm: "size-8", md: "size-12", lg: "size-24" } as const;

/** Crest or opted-in Google photo (§5.5); falls back to the crest if the photo fails. */
export function Avatar({ avatar, displayName, size = "md", className }: AvatarProps) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const label = t("avatar.alt", { name: displayName || t("avatar.you") });
  if (avatar.kind === "photo" && avatar.photoUrl && !photoFailed) {
    return (
      <img
        src={avatar.photoUrl}
        alt={label}
        referrerPolicy="no-referrer"
        onError={() => setPhotoFailed(true)}
        className={cn(
          SIZES[size],
          "shrink-0 rounded-full border border-border object-cover",
          className,
        )}
      />
    );
  }
  return (
    <CrestAvatar
      seed={avatar.crestSeed}
      label={label}
      className={cn(SIZES[size], "text-ink", className)}
    />
  );
}
