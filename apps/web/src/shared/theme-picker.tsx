import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "~/shared/utils";
import { readThemeChoice, saveThemeChoice, type ThemeChoice } from "./theme";

const choices: { value: ThemeChoice; label: string; Icon: LucideIcon }[] = [
  { value: "system", label: "Som enheten", Icon: Monitor },
  { value: "light", label: "Ljust", Icon: Sun },
  { value: "dark", label: "Mörkt", Icon: Moon },
];

/** Light, dark or the device's own setting, remembered on this device. */
export function ThemePicker() {
  const [theme, setTheme] = useState(readThemeChoice);
  return (
    <div role="group" aria-label="Utseende" className="grid grid-cols-3 gap-1 rounded-full bg-muted p-1">
      {choices.map(({ value, label, Icon }) => (
        <button key={value} type="button" aria-pressed={theme === value} title={label}
          onClick={() => { saveThemeChoice(value); setTheme(value); }}
          className={cn(
            "flex min-h-9 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-medium text-muted-foreground",
            "hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
            "aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm",
          )}>
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}
