import { Moon, Sun } from "lucide-react";
import { createContext, useContext } from "react";

import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n";

export const ThemeContext = createContext({ dark: false, toggle: () => {} });

export function ThemeSwitcher({ locale }: { locale: Locale }) {
  const { dark, toggle } = useContext(ThemeContext);
  const label = locale === "en" ? "Dark mode" : "深色模式";
  const title = locale === "en"
    ? dark ? "Switch to light mode" : "Switch to dark mode"
    : dark ? "切换至浅色模式" : "切换至深色模式";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-pressed={dark}
      title={title}
      onClick={toggle}
    >
      <Moon aria-hidden="true" className="dark:hidden" />
      <Sun aria-hidden="true" className="hidden dark:block" />
    </Button>
  );
}
