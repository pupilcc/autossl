import {
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  FileBadge,
  Globe,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
  Link,
  matchPath,
  redirect,
  useFetcher,
  useLoaderData,
  useRevalidator,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from "react-router";
import { toast } from "sonner";

import { ConsoleSidebar } from "@/components/console-sidebar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonGroup, buttonVariants } from "@/components/ui/button";
import { Input, inputStyles } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BackendError,
  createCertificate,
  deleteCertificate,
  getDookiSettings,
  listCertificates,
  rekeyCertificate,
  removeDookiToken,
  rotateDownloadCode,
  saveDookiToken,
  setDookiAutoSync,
  type Certificate,
} from "@/lib/backend.server";
import { getLocale, messages, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  destroySessionCookie,
  requireSession,
} from "@/lib/session.server";

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const text = messages[loaderData?.locale ?? "en"].certificates;
  return [{ title: loaderData?.cloudSync ? `${text.cloudSync} · AutoSSL` : text.metaTitle }];
};

export type ActionResult = { ok: boolean; message: string };
type ActionFetcher = ReturnType<typeof useFetcher<ActionResult>>;

const domainCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const normalizeDomain = (domain: string) => domain.trim().toLowerCase().replace(/\.$/, "");
const defaultKeyAlgorithm = "ec-384";
const keyAlgorithms = [
  { value: defaultKeyAlgorithm, label: "ECDSA P-384" },
  { value: "ec-256", label: "ECDSA P-256" },
  { value: "2048", label: "RSA 2048" },
  { value: "3072", label: "RSA 3072" },
  { value: "4096", label: "RSA 4096" },
];

export async function loader({ request, url }: LoaderFunctionArgs) {
  const locale = getLocale(request);
  const text = messages[locale].certificates;
  const session = requireSession(request);
  const cloudSync = !!matchPath("/cloud-sync", url.pathname);
  try {
    const [list, dooki] = await Promise.all([
      listCertificates(session.token),
      cloudSync ? getDookiSettings(session.token) : null,
    ]);
    list.sort((a, b) => domainCollator.compare(a.domain, b.domain));
    const certificates = list.map((cert, index) => {
      const duplicate = list[index - 1]?.domain === cert.domain || list[index + 1]?.domain === cert.domain;
      const label = duplicate && cert.dnsNames?.length ? cert.dnsNames.join(", ") : cert.domain;
      return { ...cert, label };
    });
    return { certificates, cloudSync, dookiConfigured: dooki?.configured, locale };
  } catch (error) {
    if (error instanceof BackendError && error.status === 401) {
      return redirect("/login", {
        headers: { "Set-Cookie": destroySessionCookie(request) },
      });
    }
    throw new Response(text.loadFailed, { status: 502 });
  }
}

export async function action({ request }: ActionFunctionArgs): Promise<ActionResult | Response> {
  const locale = getLocale(request);
  const text = messages[locale].certificates;
  const session = requireSession(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "logout") {
    return redirect("/login", {
      headers: { "Set-Cookie": destroySessionCookie(request) },
    });
  }

  try {
    if (intent === "saveDookiToken") {
      const token = formData.get("dookiToken");
      if (typeof token !== "string" || !token.trim() || token.length > 4096) {
        return { ok: false, message: text.dookiErrors.dooki_invalid_token };
      }
      await saveDookiToken(session.token, token);
      return { ok: true, message: text.dookiSaved };
    }
    if (intent === "removeDookiToken") {
      await removeDookiToken(session.token);
      return { ok: true, message: text.dookiRemoved };
    }

    const algorithm = String(formData.get("algorithm") ?? defaultKeyAlgorithm);
    if ((intent === "create" || intent === "rekey") && !keyAlgorithms.some(option => option.value === algorithm)) {
      return { ok: false, message: text.invalidAlgorithm };
    }

    if (intent === "create") {
      const domain = normalizeDomain(String(formData.get("domain") ?? ""));
      if (!domainPattern.test(domain)) return { ok: false, message: text.invalidDomain };

      await createCertificate(session.token, domain, algorithm);
      return { ok: true, message: text.created(domain) };
    }

    const dookiDomainAction = intent === "addDookiDomain" || intent === "removeDookiDomain";
    if (intent === "delete" || intent === "rekey" || dookiDomainAction) {
      const code = String(formData.get("code") ?? "");
      if (!/^[A-Za-z0-9_-]+$/.test(code)) {
        return { ok: false, message: text.invalidCertificate };
      }
      if (dookiDomainAction) {
        const remoteDomain = normalizeDomain(String(formData.get("remoteDomain") ?? ""));
        if (!domainPattern.test(remoteDomain)) {
          return { ok: false, message: text.dookiErrors.dooki_invalid_domain };
        }
        const adding = intent === "addDookiDomain";
        await setDookiAutoSync(session.token, code, remoteDomain, adding);
        return { ok: true, message: adding ? text.dookiDomainAdded : text.dookiDomainRemoved };
      }
      if (intent === "rekey") {
        await rekeyCertificate(session.token, code, algorithm);
        return { ok: true, message: text.rekeyed };
      }
      await deleteCertificate(session.token, code);
      return { ok: true, message: text.deleted };
    }

    if (intent === "rotate") {
      const code = String(formData.get("code") ?? "");
      const fileType = String(formData.get("fileType") ?? "");
      if (!/^[A-Za-z0-9_-]+$/.test(code) || (fileType !== "crt" && fileType !== "key")) {
        return { ok: false, message: text.invalidCertificate };
      }
      const label = fileType === "crt" ? text.certificateUrl : text.privateKeyUrl;
      await rotateDownloadCode(session.token, code, fileType);
      return { ok: true, message: text.rotated(label) };
    }

    return { ok: false, message: text.unknownAction };
  } catch (error) {
    if (error instanceof BackendError && error.status === 401) {
      return redirect("/login", {
        headers: { "Set-Cookie": destroySessionCookie(request) },
      });
    }
    if (error instanceof BackendError && error.code === "certificate_busy") {
      return { ok: false, message: text.busy };
    }
    if (error instanceof BackendError && error.code === "key_family_conflict") {
      return { ok: false, message: text.keyFamilyConflict };
    }
    if (error instanceof BackendError && error.code === "acme_incorrect_txt_record") {
      return { ok: false, message: text.incorrectTxtRecord };
    }
    if (error instanceof BackendError && error.code && Object.hasOwn(text.dookiErrors, error.code)) {
      return { ok: false, message: text.dookiErrors[error.code as keyof typeof text.dookiErrors] };
    }
    return {
      ok: false,
      message:
        error instanceof BackendError && locale === "en"
          ? error.message
          : text.operationFailed,
    };
  }
}

function useActionToast(fetcher: ActionFetcher, onSuccess?: () => void) {
  const handled = useRef<ActionResult | undefined>(undefined);

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || fetcher.data === handled.current) return;
    handled.current = fetcher.data;
    if (fetcher.data.ok) {
      toast.success(fetcher.data.message);
      onSuccess?.();
    } else {
      toast.error(fetcher.data.message);
    }
  }, [fetcher.data, fetcher.state, onSuccess]);
}

function KeyAlgorithmSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <div className={cn("relative", className)}>
      <select
        name="algorithm"
        defaultValue={defaultKeyAlgorithm}
        className={cn(inputStyles, "cursor-pointer appearance-none pr-10")}
        {...props}
      >
        {keyAlgorithms.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted-foreground" />
    </div>
  );
}

function CertificateActions({ locale, empty, onIssued }: {
  locale: Locale;
  empty: boolean;
  onIssued: (domain: string) => void;
}) {
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  const domainRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const submitting = fetcher.state !== "idle";
  const issueOpen = empty || expanded || submitting;

  useActionToast(fetcher, () => {
    if (domainRef.current) {
      onIssued(domainRef.current.value.trim().toLowerCase());
      domainRef.current.form?.reset();
    }
    setExpanded(false);
    triggerRef.current?.focus();
  });

  useEffect(() => {
    if (expanded) domainRef.current?.focus();
  }, [expanded]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{text.resources}</h1>
          <p className="mt-1 hidden text-sm text-caption sm:block">{text.description}</p>
        </div>
        {!empty && (
          <Button
            ref={triggerRef}
            variant={issueOpen ? "outline" : "default"}
            aria-expanded={issueOpen}
            aria-controls="issue-panel"
            disabled={submitting}
            onClick={() => setExpanded(!expanded)}
          >
            {issueOpen ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {issueOpen ? text.cancel : text.issueTitle}
          </Button>
        )}
      </div>
      <section id="issue-panel" hidden={!issueOpen} className="rounded-2xl border border-panel bg-card p-4 shadow-card sm:p-6" aria-labelledby="issue-title">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <h2 id="issue-title" className="text-title-3-semibold">{text.issueTitle}</h2>
          <div className="flex flex-wrap items-center gap-2 text-caption-1-medium text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <ShieldCheck aria-hidden="true" className="size-4" />
              {text.dnsVerification}
            </span>
            <span className="border-l border-input pl-2">{text.rootAndWildcard}</span>
          </div>
        </div>
        <fetcher.Form
          method="post"
          className="grid gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_13rem_auto]"
        >
          <input type="hidden" name="intent" value="create" />
          <Label htmlFor="domain">{text.baseDomain}</Label>
          <div className="relative md:col-start-1 md:row-start-2">
            <Globe aria-hidden="true" className="pointer-events-none absolute top-3.5 left-3.5 size-4 text-muted-foreground" />
            <Input
              ref={domainRef}
              id="domain"
              name="domain"
              inputMode="url"
              autoComplete="off"
              placeholder="example.com"
              className="pl-10"
              pattern="(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?"
              title={text.domainValidation}
              aria-describedby="domain-hint"
              required
              disabled={submitting}
            />
          </div>
          <p id="domain-hint" className="text-xs text-muted-foreground md:col-start-1 md:row-start-3">
            {text.domainHint}
          </p>
          <Label htmlFor="algorithm" className="mt-2 md:col-start-2 md:row-start-1 md:mt-0">{text.keyAlgorithm}</Label>
          <KeyAlgorithmSelect id="algorithm" disabled={submitting} className="md:col-start-2 md:row-start-2" />
          <Button
            type="submit"
            className="mt-3 min-w-36 md:col-start-3 md:row-start-2 md:mt-0"
            disabled={submitting}
          >
            {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {submitting ? text.issuing : text.issue}
          </Button>
        </fetcher.Form>
      </section>
    </>
  );
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

function DownloadActions({
  certificate,
  fileType,
  fetcher,
  locale,
}: {
  certificate: Certificate;
  fileType: "crt" | "key";
  fetcher: ActionFetcher;
  locale: Locale;
}) {
  const text = messages[locale].certificates;
  const { code, domain } = certificate;
  const label = fileType === "crt" ? text.certificateUrl : text.privateKeyUrl;
  const value = fileType === "crt" ? certificate.cert : certificate.key;
  const submitting = fetcher.state !== "idle";
  const copy = async () => {
    try {
      await copyText(value);
      toast.success(text.copySuccess(label));
    } catch {
      toast.error(text.copyFailed);
    }
  };

  const copyLabel = value ? text.copy(label) : text.notConfigured(label);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div className="flex items-center gap-3">
        {fileType === "crt" ? (
          <FileBadge aria-hidden="true" className="size-10 rounded-xl bg-accent p-2.5 text-blue-700 dark:text-accent-foreground" />
        ) : (
          <LockKeyhole aria-hidden="true" className="size-10 rounded-xl bg-amber-50 p-2.5 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300" />
        )}
        <span className="text-body-medium first-letter:uppercase">{label}</span>
        <span className="font-mono text-xs text-slate-500 dark:text-muted-foreground">.{fileType}</span>
      </div>
      <ButtonGroup className="max-sm:grow max-sm:*:flex-1" aria-label={`${domain} · ${label}`}>
        <Button
          type="button"
          variant="grouped"
          size="sm"
          onClick={copy}
          disabled={!value}
          aria-label={`${copyLabel} · ${domain}`}
          title={copyLabel}
        >
          <Copy aria-hidden="true" />
          {value ? text.copyAction : text.unavailable}
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="grouped"
              size="sm"
              className="min-w-11 text-muted-foreground hover:text-foreground"
              disabled={submitting}
              aria-label={`${text.rotateLabel(label)} · ${domain}`}
              title={text.rotateLabel(label)}
            >
              <RefreshCw aria-hidden="true" />
              {text.rotate}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{text.rotateTitle(label, domain)}</AlertDialogTitle>
              <AlertDialogDescription>{text.rotateDescription(label)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={submitting}>{text.cancel}</AlertDialogCancel>
              <AlertDialogAction
                type="button"
                disabled={submitting}
                onClick={() =>
                  fetcher.submit(
                    { intent: "rotate", code, fileType },
                    { method: "post", defaultShouldRevalidate: false },
                  )
                }
              >
                {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
                {text.confirmRotate}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </ButtonGroup>
    </div>
  );
}

function DeleteCertificate({
  code,
  domain,
  fetcher,
  locale,
}: {
  code: string;
  domain: string;
  fetcher: ActionFetcher;
  locale: Locale;
}) {
  const text = messages[locale].certificates;
  const submitting = fetcher.state !== "idle";

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-w-11 text-destructive hover:bg-destructive/8"
          aria-label={`${text.delete} · ${domain}`}
          title={text.delete}
          disabled={submitting}
        >
          <Trash2 aria-hidden="true" />
          {text.delete}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.deleteTitle(domain)}</AlertDialogTitle>
          <AlertDialogDescription>
            {text.deleteDescription}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>{text.cancel}</AlertDialogCancel>
          <AlertDialogAction
            type="button"
            disabled={submitting}
            onClick={() =>
              fetcher.submit(
                { intent: "delete", code },
                { method: "post", defaultShouldRevalidate: false },
              )
            }
          >
            {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
            {text.confirmDelete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CloudSyncPanel() {
  const { dookiConfigured, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  const [editing, setEditing] = useState(false);
  const submitting = fetcher.state !== "idle";
  useActionToast(fetcher, () => setEditing(false));

  return (
    <section id="cloud-sync" aria-labelledby="dooki-title" className="space-y-4 rounded-2xl border border-panel bg-card p-4 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <h2 id="dooki-title" className="flex items-center gap-2 text-title-3-semibold">
            <Cloud aria-hidden="true" className="size-5 text-caption" />
            Dooki CDN
          </h2>
          <Badge variant={dookiConfigured ? "default" : "secondary"}>
            {dookiConfigured ? text.dookiConfigured : text.unavailable}
          </Badge>
        </div>
        {dookiConfigured && !editing && (
          <div className="flex flex-wrap items-center gap-1 max-sm:*:px-1.5 max-sm:*:text-xs">
            <Button variant="ghost" size="sm" disabled={submitting} onClick={() => setEditing(true)}>
              <KeyRound aria-hidden="true" />
              {text.dookiReplace}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/8" disabled={submitting}>
                  <Trash2 aria-hidden="true" />
                  {text.dookiRemove}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{text.dookiRemoveTitle}</AlertDialogTitle>
                  <AlertDialogDescription>{text.dookiRemoveDescription}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => fetcher.submit({ intent: "removeDookiToken" }, { method: "post" })}>
                    {text.dookiRemove}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
      </div>
      {!dookiConfigured || editing ? (
        <fetcher.Form method="post" className="space-y-2">
          <input type="hidden" name="intent" value="saveDookiToken" />
          <Label className="block" htmlFor="dooki-token">{text.dookiToken}</Label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Input
              id="dooki-token"
              name="dookiToken"
              type="password"
              autoComplete="new-password"
              placeholder="dkn_live_…"
              aria-describedby="dooki-token-hint"
              autoFocus={editing}
              required
              maxLength={4096}
              disabled={submitting}
            />
            <Button type="submit" disabled={submitting}>
              {submitting && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
              {text.dookiSave}
            </Button>
            {editing && (
              <Button type="button" variant="outline" disabled={submitting} onClick={() => setEditing(false)}>
                {text.cancel}
              </Button>
            )}
          </div>
          <p id="dooki-token-hint" className="text-sm text-caption">{text.dookiTokenHint}</p>
        </fetcher.Form>
      ) : (
        <DookiCertificates fetcher={fetcher} />
      )}
    </section>
  );
}

function DookiCertificates({ fetcher }: { fetcher: ActionFetcher }) {
  const { certificates, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;
  const [code, setCode] = useState("");
  const [input, setInput] = useState("");
  const remoteDomain = normalizeDomain(input);
  const added = certificates.flatMap((cert) => (cert.dookiDomains ?? []).map((domain) => ({ cert, domain })));
  const selected = certificates.find((cert) => cert.code === code);
  const domainError = selected?.dookiDomains?.includes(remoteDomain)
    ? text.dookiDuplicate
    : input && !domainPattern.test(remoteDomain) ? text.dookiErrors.dooki_invalid_domain : "";
  const submitting = fetcher.state !== "idle";
  const adding = fetcher.formData?.get("intent") === "addDookiDomain";
  const label = (cert: typeof certificates[number]) => cert.algorithm ? `${cert.label} (${cert.algorithm})` : cert.label;

  useEffect(() => {
    if (fetcher.data?.ok) setInput("");
  }, [fetcher.data]);

  if (!certificates.length) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-caption">{text.dookiEmpty}</p>
        <Button asChild variant="outline">
          <Link to="/">{text.resources}<ChevronRight aria-hidden="true" /></Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-2">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
          <div className="min-w-0 space-y-2">
            <Label className="block" htmlFor="dooki-domain">{text.dookiDomain}</Label>
            <div className="relative">
              <select
                id="dooki-domain"
                className={cn(inputStyles, "cursor-pointer appearance-none truncate pr-10")}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                disabled={submitting}
                required
              >
                <option value="" disabled>{text.dookiChoose}</option>
                {certificates.map((cert) => <option key={cert.code} value={cert.code}>{label(cert)}</option>)}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted-foreground" />
            </div>
          </div>
          <div className="min-w-0 space-y-2">
            <Label className="block" htmlFor="dooki-remote-domain">{text.dookiRemoteDomain}</Label>
            <Input
              id="dooki-remote-domain"
              name="remoteDomain"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="cdn.example.com"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-describedby="dooki-domain-hint"
              aria-invalid={!!domainError}
              disabled={submitting}
              required
            />
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button disabled={!selected || !remoteDomain || !!domainError || submitting}>
                {adding ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                {adding ? text.dookiAdding : text.dookiAdd}
              </Button>
            </AlertDialogTrigger>
            {selected && (
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{text.dookiAddTitle(label(selected), remoteDomain)}</AlertDialogTitle>
                  <AlertDialogDescription>{text.dookiAddDescription}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
                  <AlertDialogAction
                    className={buttonVariants()}
                    onClick={() => fetcher.submit({ intent: "addDookiDomain", code, remoteDomain }, { method: "post" })}
                  >
                    {text.dookiAddConfirm}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            )}
          </AlertDialog>
        </div>
        <p id="dooki-domain-hint" aria-live="polite" className={cn("text-sm text-caption", domainError && "text-destructive")}>
          {domainError || text.dookiDomainHint}
        </p>
      </div>
      <section aria-labelledby="dooki-domains" className="border-t border-panel pt-4">
        <h3 id="dooki-domains" className="flex items-center gap-2 font-semibold">
          {text.dookiDomains}
          <Badge aria-live="polite">{added.length}</Badge>
        </h3>
        {added.length === 0 ? (
          <p className="mt-2 text-sm text-caption">{text.dookiNoDomains}</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-border">
            {added.map(({ cert, domain }) => (
              <li key={`${cert.code}:${domain}`} className="flex items-center gap-3 py-2">
                <Globe aria-hidden="true" className="size-5 shrink-0 text-caption max-sm:hidden" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium wrap-anywhere">{domain}</p>
                  <p className="text-xs wrap-anywhere text-caption">{text.dookiDomain} · {label(cert)}</p>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/8 max-sm:px-1.5 max-sm:text-xs"
                      aria-label={`${text.dookiRemoveDomain} · ${domain} · ${label(cert)}`}
                      disabled={submitting}
                    >
                      {fetcher.formData?.get("code") === cert.code && fetcher.formData.get("remoteDomain") === domain
                        ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
                        : <Trash2 aria-hidden="true" />}
                      {text.dookiRemoveDomain}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{text.dookiRemoveDomainTitle(domain)}</AlertDialogTitle>
                      <AlertDialogDescription>{text.dookiRemoveDomainDescription(label(cert))}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => fetcher.submit({ intent: "removeDookiDomain", code: cert.code, remoteDomain: domain }, { method: "post" })}
                      >
                        {text.dookiRemoveDomain}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function ReplaceKey({ code, domain, locale }: { code: string; domain: string; locale: Locale }) {
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  const algorithmRef = useRef<HTMLSelectElement>(null);
  useActionToast(fetcher);
  const submitting = fetcher.formData?.get("code") === code;

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-w-11"
          disabled={fetcher.state !== "idle"}
          title={text.rekey}
          aria-label={`${submitting ? text.rekeying : text.rekey} · ${domain}`}
        >
          {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
          {submitting ? text.rekeying : text.rekey}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.rekeyTitle(domain)}</AlertDialogTitle>
          <AlertDialogDescription>{text.rekeyDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label className="block" htmlFor="rekey-algorithm">{text.keyAlgorithm}</Label>
          <KeyAlgorithmSelect id="rekey-algorithm" ref={algorithmRef} disabled={submitting} />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
          <AlertDialogAction
            disabled={submitting}
            onClick={() => {
              if (algorithmRef.current) {
                fetcher.submit({ intent: "rekey", code, algorithm: algorithmRef.current.value }, { method: "post" });
              }
            }}
          >
            {text.rekeyConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function coveredDomains(certificate: Certificate) {
  return certificate.dnsNames?.length
    ? certificate.dnsNames
    : [certificate.domain, `*.${certificate.domain}`];
}

function CertificateDetails({ certificate, locale }: { certificate: Certificate; locale: Locale }) {
  const text = messages[locale].certificates;
  const { domain, code, algorithm } = certificate;
  const deleteFetcher = useFetcher<ActionResult>();
  const rotateFetcher = useFetcher<ActionResult>();
  const { revalidate } = useRevalidator();
  useActionToast(deleteFetcher, revalidate);
  useActionToast(rotateFetcher, revalidate);

  return (
    <article aria-labelledby="certificate-domain" className="overflow-hidden rounded-2xl border border-panel bg-card shadow-card">
      <div className="relative flex min-h-32 flex-col justify-center gap-3 overflow-hidden bg-linear-to-r from-[#112958] from-40% to-[#124b99] px-5 py-6 text-white sm:min-h-44 sm:px-8">
        <img src="/certificate.svg" alt="" className="pointer-events-none absolute top-1/2 right-0 h-full max-h-44 w-auto max-w-none -translate-y-1/2 max-xl:opacity-25" />
        <h2
          id="certificate-domain"
          className={cn(
            "relative font-semibold tracking-tight wrap-anywhere xl:pr-44",
            domain.length > 32 ? "text-lg sm:text-xl" : "text-2xl sm:text-3xl",
          )}
        >
          {domain}
        </h2>
        <div className="relative flex flex-wrap items-center gap-3 text-caption-1-medium text-blue-100 xl:pr-44">
          <span className="flex items-center gap-1.5">
            <KeyRound className="size-4" aria-hidden="true" />
            {algorithm || text.unknownAlgorithm}
          </span>
          <span className="flex items-center gap-1.5 sm:border-l sm:border-blue-200/35 sm:pl-3">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {text.dnsVerification}
          </span>
        </div>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-border px-5 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-5">
          <h3 className="text-sm text-caption">{text.coverage}</h3>
          <ul className="flex min-w-0 flex-wrap gap-2 text-sm">
            {coveredDomains(certificate).map((name) => (
              <li key={name} className="rounded-md bg-slate-100 dark:bg-secondary px-2 py-1 wrap-anywhere text-body">{name}</li>
            ))}
          </ul>
        </div>
        <DownloadActions certificate={certificate} fileType="crt" fetcher={rotateFetcher} locale={locale} />
        <DownloadActions certificate={certificate} fileType="key" fetcher={rotateFetcher} locale={locale} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-panel bg-slate-50 dark:bg-background/50 px-2 py-3 sm:px-5">
        <ReplaceKey code={code} domain={domain} locale={locale} />
        <DeleteCertificate code={code} domain={domain} fetcher={deleteFetcher} locale={locale} />
      </div>
    </article>
  );
}

function CertificateManager() {
  const { certificates, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;
  const [query, setQuery] = useState("");
  const [selectedCode, setSelectedCode] = useState("");
  const selectCertificate = (code: string) => {
    setQuery("");
    setSelectedCode(code);
  };
  const selectedRow = useRef<HTMLLabelElement>(null);
  const search = query.trim().toLowerCase();
  const matches = search
    ? certificates.filter((cert) =>
        cert.domain.toLowerCase().includes(search) ||
        coveredDomains(cert).some((name) => name.toLowerCase().includes(search))
      )
    : certificates;
  const selected = matches.find((cert) => cert.code === selectedCode) ?? matches[0] ?? certificates[0];

  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [selected?.code, search]);

  return (
    <>
      <CertificateActions
        locale={locale}
        empty={!certificates.length}
        onIssued={(domain) => selectCertificate(certificates.find((cert) => cert.domain === domain)?.code ?? "")}
      />
      {certificates.length === 0 ? (
        <div className="px-4 py-12 text-center">
          <FileBadge aria-hidden="true" className="mx-auto size-9 text-slate-500 dark:text-muted-foreground" />
          <h2 className="mt-3 font-medium">{text.empty}</h2>
          <p className="mt-1 text-sm text-caption">{text.emptyHint}</p>
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-[minmax(15rem,31%)_minmax(0,1fr)] lg:gap-6">
          <section aria-labelledby="certificate-list-title" className="flex min-w-0 flex-col rounded-2xl border border-panel bg-card shadow-card">
            <div className="space-y-3 p-3 md:p-4 lg:p-5">
              <div className="flex items-center gap-2">
                <h2 id="certificate-list-title" className="font-semibold">{text.listTitle}</h2>
                <Badge aria-live="polite" className="min-w-6">
                  {search ? `${matches.length} / ${certificates.length}` : certificates.length}
                </Badge>
              </div>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute top-3.5 left-3.5 size-4 text-slate-500 dark:text-muted-foreground" />
                <Input
                  type="search"
                  aria-label={text.search}
                  placeholder={text.search}
                  autoComplete="off"
                  className="border-panel bg-slate-50 pl-10 shadow-none dark:border-input dark:bg-background"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            </div>
            <div role="radiogroup" aria-labelledby="certificate-list-title" className="max-h-40 space-y-1 overflow-y-auto overscroll-contain border-t border-slate-100 dark:border-border p-2 empty:hidden md:max-h-[max(22rem,calc(100dvh-23rem))]">
              {matches.map((cert) => (
                <label
                  key={cert.code}
                  ref={cert.code === selected.code ? selectedRow : undefined}
                  className="relative block scroll-my-2 cursor-pointer"
                >
                  <input
                    type="radio"
                    name="certificate"
                    className="peer sr-only"
                    checked={cert.code === selected.code}
                    onChange={() => setSelectedCode(cert.code)}
                  />
                  <span className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 md:min-h-16 text-body transition-colors peer-not-checked:hover:bg-secondary peer-checked:bg-accent peer-checked:text-accent-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                    <Globe aria-hidden="true" className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 max-md:flex max-md:items-center max-md:justify-between max-md:gap-2">
                      <span className="line-clamp-2 text-sm font-medium wrap-anywhere" title={cert.label}>{cert.label}</span>
                      <span className="block shrink-0 text-xs text-caption md:mt-1">{cert.algorithm || text.unknownAlgorithm}</span>
                    </span>
                    {cert.code === selected.code && <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
                  </span>
                </label>
              ))}
            </div>
          </section>
          <div hidden={!matches.length}>
            <CertificateDetails certificate={selected} locale={locale} />
          </div>
          {!matches.length && (
            <div className="px-4 py-12 text-center">
              <SearchX aria-hidden="true" className="mx-auto size-9 text-slate-500 dark:text-muted-foreground" />
              <h2 className="mt-3 font-medium">{text.noMatches}</h2>
              <Button className="mt-3" variant="outline" onClick={() => setQuery("")}>{text.clearSearch}</Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default function CertificatesPage() {
  const { cloudSync, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-950 lg:flex dark:bg-background dark:text-foreground">
      <ConsoleSidebar locale={locale} />
      <main className="mx-auto min-w-0 max-w-7xl flex-1 space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-8 xl:px-8">
        {cloudSync ? (
          <>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{text.cloudSync}</h1>
              <p className="mt-1 text-sm text-caption">{text.cloudSyncDescription}</p>
            </div>
            <CloudSyncPanel />
          </>
        ) : (
          <CertificateManager />
        )}
      </main>
    </div>
  );
}
