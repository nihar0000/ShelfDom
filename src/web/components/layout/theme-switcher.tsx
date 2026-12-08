import { Monitor, Moon, Sun } from "lucide-react";
import { useId } from "react";
import { THEME_CHOICES, type ThemeChoice } from "../../../shared/constants.ts";
import { useTheme } from "../../hooks/use-theme.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

const ICONS: Record<ThemeChoice, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/** Light, dark or system theme (§5.2), as a native radio group. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const [choice, setChoice] = useTheme();
  const name = useId();
  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-2 font-medium text-ink text-sm">{t("theme.legend")}</legend>
      <div className="flex flex-wrap gap-2">
        {THEME_CHOICES.map((option) => {
          const Icon = ICONS[option];
          const id = `${name}-${option}`;
          return (
            <div key={option}>
              <input
                type="radio"
                id={id}
                name={name}
                value={option}
                checked={choice === option}
                onChange={() => setChoice(option)}
                className="peer sr-only"
              />
              <label
                htmlFor={id}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-ink text-sm peer-checked:border-2 peer-checked:border-primary peer-checked:font-semibold peer-focus-visible:outline-3 peer-focus-visible:outline-focus peer-focus-visible:outline-offset-2"
              >
                <Icon aria-hidden="true" className="size-4" />
                {t(`theme.${option}`)}
              </label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
