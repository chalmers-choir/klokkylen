/** The colour theme a person picked on this device. `system` follows the device's light or dark setting. */
export type ThemeChoice = "system" | "light" | "dark";

/**
 * Kept outside the `klokkylen:` prefix on purpose: auth/device-data.ts clears that prefix when another account signs in, and
 * the theme belongs to the device rather than to an account. public/theme.js reads the same key before the page paints.
 */
export const themeStorageKey = "klokkylen-theme";

export function readThemeChoice(): ThemeChoice {
  try {
    const value = localStorage.getItem(themeStorageKey);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

/** Saves the choice and asks public/theme.js to apply it to this page. */
export function saveThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(themeStorageKey);
    else localStorage.setItem(themeStorageKey, choice);
  } catch {
    // Private browsing may refuse storage; the theme then lasts for this page only.
    document.documentElement.classList.toggle(
      "dark",
      choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches),
    );
    return;
  }
  window.dispatchEvent(new Event(themeStorageKey));
}
