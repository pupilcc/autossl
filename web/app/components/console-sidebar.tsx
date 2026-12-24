import { CloudUpload, FileBadge, LogOut, Menu, ShieldCheck, X } from "lucide-react";
import { useRef, useState } from "react";
import { Form, NavLink } from "react-router";

import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { messages, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function ConsoleSidebar({ locale }: { locale: Locale }) {
  const text = messages[locale].certificates;
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const links = [
    { to: "/", label: text.resources, icon: FileBadge },
    { to: "/cloud-sync", label: text.cloudSync, icon: CloudUpload },
  ];

  return (
    <aside
      className="border-b border-panel bg-card lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:border-r lg:border-b-0"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="flex min-h-16 items-center justify-between px-4 sm:px-6 lg:min-h-20">
        <div className="mr-auto flex items-center gap-2.5 text-title-3-semibold">
          <span className="grid size-9 place-items-center rounded-2lg bg-[#112958] text-sky-200">
            <ShieldCheck aria-hidden="true" className="size-6" />
          </span>
          AutoSSL
        </div>
        <ThemeSwitcher locale={locale} />
        <Button
          ref={toggle}
          variant="ghost"
          size="sm"
          className="lg:hidden"
          aria-expanded={open}
          aria-controls="console-menu"
          onClick={() => setOpen(!open)}
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          {text.menu}
        </Button>
      </div>
      <div id="console-menu" className={cn("flex flex-1 flex-col justify-between", !open && "max-lg:hidden")}>
        <nav aria-label={text.menu} className="space-y-1 px-3 pb-3 sm:px-5 lg:px-3 lg:pt-3">
          {links.map(({ to, label, icon: Icon }) => (
            <Button
              key={to}
              asChild
              variant="ghost"
              className="w-full justify-start gap-3 px-3 text-body aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground [&_svg]:size-5"
            >
              <NavLink to={to} end onClick={() => setOpen(false)}>
                <Icon aria-hidden="true" />
                {label}
              </NavLink>
            </Button>
          ))}
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-1 border-t border-panel px-3 py-2 sm:px-5 lg:px-3 lg:py-4">
          <span className="flex items-center gap-2 pl-2 text-caption-1-medium text-caption lg:mb-2 lg:w-full lg:pl-3">
            <span className="size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
            {text.apiOnline}
          </span>
          <LanguageSwitcher locale={locale} />
          <Form method="post">
            <input type="hidden" name="intent" value="logout" />
            <Button type="submit" variant="ghost" size="sm" aria-label={text.logout}>
              <LogOut aria-hidden="true" />
              <span className="hidden sm:inline">{text.logout}</span>
              <span className="sm:hidden">{text.logoutShort}</span>
            </Button>
          </Form>
        </div>
      </div>
    </aside>
  );
}
