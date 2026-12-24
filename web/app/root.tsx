import { useState, useSyncExternalStore } from "react";
import {
  data,
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
  type HeadersArgs,
  type LinksFunction,
  type LoaderFunctionArgs,
} from "react-router";
import { Toaster } from "sonner";

import { ThemeContext } from "@/components/theme-switcher";
import {
  createLocaleCookie,
  getLocale,
  getRequestedLocale,
  messages,
} from "@/lib/i18n";

import stylesheet from "./app.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: stylesheet },
];

export function loader({ request }: LoaderFunctionArgs) {
  const locale = getLocale(request);
  const selectedLocale = getRequestedLocale(request);
  const saved = request.headers.get("Cookie")?.match(/(?:^|;\s*)autossl_theme=([^;]+)/)?.[1];
  const theme = saved === "dark" || saved === "light" ? saved : "system";
  const headers = new Headers({ Vary: "Accept-Language, Cookie" });
  if (selectedLocale) {
    headers.set("Set-Cookie", createLocaleCookie(request, selectedLocale));
  }
  return data({ locale, theme }, { headers });
}

export function headers({ loaderHeaders }: HeadersArgs) {
  return loaderHeaders;
}

const darkModeQuery = "(prefers-color-scheme: dark)";

function subscribeToColorScheme(notify: () => void) {
  const media = window.matchMedia(darkModeQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function Layout({ children }: { children: React.ReactNode }) {
  const root = useRouteLoaderData<typeof loader>("root");
  const [theme, setTheme] = useState(root?.theme ?? "system");
  const dark = useSyncExternalStore(
    subscribeToColorScheme,
    () => theme === "system" ? window.matchMedia(darkModeQuery).matches : theme === "dark",
    () => theme === "dark",
  );

  function toggle() {
    const next = dark ? "light" : "dark";
    setTheme(next);
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `autossl_theme=${next}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
  }

  return (
    <html lang={root?.locale ?? "en"} data-theme={theme}>
      <head>
        <meta charSet="utf-8" />
        <meta name="color-scheme" content={theme === "system" ? "light dark" : theme} />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        <ThemeContext value={{ dark, toggle }}>{children}</ThemeContext>
        <Toaster theme={dark ? "dark" : "light"} position="bottom-right" richColors closeButton />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: { error: unknown }) {
  const locale = useRouteLoaderData<typeof loader>("root")?.locale ?? "en";
  const text = messages[locale].root;
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const message =
    status === 404
      ? text.notFound
      : isRouteErrorResponse(error) && typeof error.data === "string"
      ? error.data
      : text.pageLoadFailed;

  return (
    <main className="grid min-h-screen place-items-center px-6">
      <section className="max-w-md text-center">
        <p className="font-mono text-sm text-muted-foreground">{status}</p>
        <h1 className="mt-3 text-2xl font-semibold">{text.problem}</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{message}</p>
        <a
          className="mt-6 inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:focus-visible:ring-offset-background"
          href="/"
        >
          {text.backToConsole}
        </a>
      </section>
    </main>
  );
}
