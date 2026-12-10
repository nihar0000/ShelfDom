import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_THEME_CHOICE, type ThemeChoice } from "../../shared/constants.ts";
import { readThemeChoice, setThemeChoice, subscribeTheme } from "../lib/theme.ts";

/**
 * Current theme choice and a setter. The server snapshot is the default so
 * pre-rendered HTML hydrates cleanly; the stored choice is applied right after.
 */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribeTheme, readThemeChoice, () => DEFAULT_THEME_CHOICE);
  const update = useCallback((next: ThemeChoice) => setThemeChoice(next), []);
  return [choice, update];
}
