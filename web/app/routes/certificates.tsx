import {
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudUpload,
  Copy,
  FileBadge,
  Globe,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
  Form,
  redirect,
  useFetcher,
  useLoaderData,
  useRevalidator,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from "react-router";
import { toast } from "sonner";

import { LanguageSwitcher } from "@/components/language-switcher";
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
  uploadDooki,
  type Certificate,
} from "@/lib/backend.server";
import { getLocale, messages, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  destroySessionCookie,
  requireSession,
} from "@/lib/session.server";

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: messages[data?.locale ?? "en"].certificates.metaTitle },
];

export type ActionResult = { ok: boolean; message: string };
type ActionFetcher = ReturnType<typeof useFetcher<ActionResult>>;

const domainCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const defaultKeyAlgorithm = "ec-384";
const keyAlgorithms = [
  { value: defaultKeyAlgorithm, label: "ECDSA P-384" },
  { value: "ec-256", label: "ECDSA P-256" },
  { value: "2048", label: "RSA 2048" },
  { value: "3072", label: "RSA 3072" },
  { value: "4096", label: "RSA 4096" },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const locale = getLocale(request);
  const text = messages[locale].certificates;
  const session = requireSession(request);
  try {
    const [list, dooki] = await Promise.all([
      listCertificates(session.token),
      getDookiSettings(session.token),
    ]);
    list.sort((a, b) => domainCollator.compare(a.domain, b.domain));
    const certificates = list.map((cert, index) => {
      const duplicate = list[index - 1]?.domain === cert.domain || list[index + 1]?.domain === cert.domain;
      const label = duplicate && cert.dnsNames?.length ? cert.dnsNames.join(", ") : cert.domain;
      return { ...cert, label };
    });
    return { certificates, dookiConfigured: dooki.configured, locale };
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
      const domain = String(formData.get("domain") ?? "")
        .trim()
        .toLowerCase()
        .replace(/\.$/, "");
      const validDomain = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain);
      if (!validDomain) return { ok: false, message: text.invalidDomain };

      await createCertificate(session.token, domain, algorithm);
      return { ok: true, message: text.created(domain) };
    }

    if (intent === "delete" || intent === "rekey" || intent === "dooki" || intent === "dookiAutoSync") {
      const code = String(formData.get("code") ?? "");
      if (!/^[A-Za-z0-9_-]+$/.test(code)) {
        return { ok: false, message: text.invalidCertificate };
      }
      if (intent === "dooki") {
        const { changed } = await uploadDooki(session.token, code);
        return { ok: true, message: changed ? text.dookiUploaded : text.dookiUnchanged };
      }
      if (intent === "dookiAutoSync") {
        const enabled = formData.get("enabled");
        if (enabled !== "true" && enabled !== "false") {
          return { ok: false, message: text.unknownAction };
        }
        await setDookiAutoSync(session.token, code, enabled === "true");
        return { ok: true, message: enabled === "true" ? text.dookiEnabled : text.dookiDisabled };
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

function AddCertificateForm({ locale, empty, onIssued }: {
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
  const open = empty || expanded || submitting;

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
          <p className="mt-1 hidden text-sm text-slate-600 sm:block">{text.description}</p>
        </div>
        {!empty && (
          <Button
            ref={triggerRef}
            variant={open ? "outline" : "default"}
            aria-expanded={open}
            aria-controls="issue-panel"
            disabled={submitting}
            onClick={() => setExpanded(!expanded)}
          >
            {open ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {open ? text.cancel : text.issueTitle}
          </Button>
        )}
      </div>
      <section id="issue-panel" hidden={!open} className="rounded-2xl border border-slate-200 bg-card p-4 shadow-card sm:p-6" aria-labelledby="issue-title">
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
          <FileBadge aria-hidden="true" className="size-10 rounded-xl bg-blue-50 p-2.5 text-blue-700" />
        ) : (
          <LockKeyhole aria-hidden="true" className="size-10 rounded-xl bg-amber-50 p-2.5 text-amber-800" />
        )}
        <span className="text-body-medium first-letter:uppercase">{label}</span>
        <span className="font-mono text-xs text-slate-500">.{fileType}</span>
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

function DookiSettings({ selected, onSelect }: {
  selected?: Certificate;
  onSelect: (code: string) => void;
}) {
  const { certificates, dookiConfigured, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  const [editing, setEditing] = useState(false);
  const submitting = fetcher.state !== "idle";
  useActionToast(fetcher, () => setEditing(false));

  return (
    <section id="dooki-settings" aria-labelledby="dooki-title" className="space-y-4 rounded-2xl border border-slate-200 bg-card p-4 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <h2 id="dooki-title" className="text-title-3-semibold">Dooki CDN</h2>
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
              autoFocus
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
          <p id="dooki-token-hint" className="text-sm text-slate-600">{text.dookiTokenHint}</p>
        </fetcher.Form>
      ) : selected ? (
        <div className="space-y-2">
          <Label className="block" htmlFor="dooki-domain">{text.dookiDomain}</Label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <select
                id="dooki-domain"
                className={cn(inputStyles, "cursor-pointer appearance-none truncate pr-10")}
                value={selected.code}
                onChange={(event) => onSelect(event.target.value)}
                disabled={submitting}
                autoFocus
              >
                {certificates.map((cert) => <option key={cert.code} value={cert.code}>{cert.label}</option>)}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted-foreground" />
            </div>
            <UploadDooki certificate={selected} locale={locale} primary disabled={submitting} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-600">{text.dookiEmpty}</p>
      )}
    </section>
  );
}

function DookiAutoSync({ certificate, locale }: { certificate: Certificate; locale: Locale }) {
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  useActionToast(fetcher);
  const enabled = certificate.dookiAutoSync;

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={`${certificate.domain} · ${text.dookiAutoSync}`}
          variant="ghost"
          className="group px-2 max-sm:px-1 max-sm:text-xs"
          disabled={fetcher.state !== "idle"}
        >
          <span aria-hidden="true" className="flex h-5 w-9 items-center rounded-full bg-neutral-400 p-0.5 group-aria-checked:bg-button-primary">
            <span className="size-4 rounded-full bg-card shadow-xs motion-safe:transition-transform group-aria-checked:translate-x-4" />
          </span>
          {text.autoSync}
          {fetcher.formData?.get("code") === certificate.code && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {enabled ? text.dookiDisableTitle(certificate.domain) : text.dookiEnableTitle(certificate.domain)}
          </AlertDialogTitle>
          <AlertDialogDescription>{enabled ? text.dookiDisableDescription : text.dookiEnableDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants()}
            onClick={() => fetcher.submit(
              { intent: "dookiAutoSync", code: certificate.code, enabled: String(!enabled) },
              { method: "post" },
            )}
          >
            {enabled ? text.dookiDisable : text.dookiEnable}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function UploadDooki({ certificate, locale, primary, disabled }: {
  certificate: Certificate;
  locale: Locale;
  primary?: boolean;
  disabled?: boolean;
}) {
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  useActionToast(fetcher);
  const submitting = fetcher.formData?.get("code") === certificate.code;

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant={primary ? "default" : "outline"}
          size={primary ? "default" : "sm"}
          className={primary ? undefined : "max-sm:px-2 max-sm:text-xs"}
          disabled={disabled || fetcher.state !== "idle"}
          title={text.dookiUpload}
          aria-label={`${submitting ? text.dookiUploading : text.dookiUpload} · ${certificate.domain}`}
        >
          {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <CloudUpload aria-hidden="true" />}
          {submitting ? text.dookiUploading : text.dookiUpload}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.dookiTitle(certificate.domain)}</AlertDialogTitle>
          <AlertDialogDescription>{text.dookiDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants()}
            onClick={() => fetcher.submit({ intent: "dooki", code: certificate.code }, { method: "post" })}
          >
            {text.dookiConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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

function CertificateDetails({ certificate, locale, onConfigureDooki }: {
  certificate: Certificate;
  locale: Locale;
  onConfigureDooki: () => void;
}) {
  const text = messages[locale].certificates;
  const { domain, code, algorithm } = certificate;
  const deleteFetcher = useFetcher<ActionResult>();
  const rotateFetcher = useFetcher<ActionResult>();
  const { revalidate } = useRevalidator();
  useActionToast(deleteFetcher, revalidate);
  useActionToast(rotateFetcher, revalidate);

  return (
    <article aria-labelledby="certificate-domain" className="overflow-hidden rounded-2xl border border-slate-200 bg-card shadow-card">
      <div className="relative flex min-h-32 flex-col justify-center gap-3 overflow-hidden bg-linear-to-r from-[#112958] from-40% to-[#124b99] px-5 py-6 text-white sm:min-h-44 sm:px-8">
        <img src="/certificate.svg" alt="" className="pointer-events-none absolute top-1/2 right-0 h-full max-h-44 w-auto max-w-none -translate-y-1/2 max-lg:opacity-25" />
        <h2
          id="certificate-domain"
          className={cn(
            "relative font-semibold tracking-tight wrap-anywhere lg:pr-44",
            domain.length > 32 ? "text-lg sm:text-xl" : "text-2xl sm:text-3xl",
          )}
        >
          {domain}
        </h2>
        <div className="relative flex flex-wrap items-center gap-3 text-caption-1-medium text-blue-100 lg:pr-44">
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
      <div className="divide-y divide-slate-100 px-5 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-5">
          <h3 className="text-sm text-slate-600">{text.coverage}</h3>
          <ul className="flex min-w-0 flex-wrap gap-2 text-sm">
            {coveredDomains(certificate).map((name) => (
              <li key={name} className="rounded-md bg-slate-100 px-2 py-1 wrap-anywhere text-slate-700">{name}</li>
            ))}
          </ul>
        </div>
        <DownloadActions certificate={certificate} fileType="crt" fetcher={rotateFetcher} locale={locale} />
        <DownloadActions certificate={certificate} fileType="key" fetcher={rotateFetcher} locale={locale} />
        <div className="flex flex-wrap items-center justify-between gap-2 py-4">
          <h3 className="flex items-center gap-3 text-body-medium">
            <Cloud aria-hidden="true" className="size-10 rounded-xl bg-slate-100 p-2.5 text-slate-700" />
            Dooki CDN
          </h3>
          {certificate.dookiAutoSync === undefined ? (
            <Button variant="outline" size="sm" onClick={onConfigureDooki}>
              <Settings aria-hidden="true" />
              {text.dookiConfigure}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-between">
              <DookiAutoSync certificate={certificate} locale={locale} />
              <UploadDooki certificate={certificate} locale={locale} />
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-2 py-3 sm:px-5">
        <ReplaceKey code={code} domain={domain} locale={locale} />
        <DeleteCertificate code={code} domain={domain} fetcher={deleteFetcher} locale={locale} />
      </div>
    </article>
  );
}

export default function CertificatesPage() {
  const { certificates, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;
  const [query, setQuery] = useState("");
  const [selectedCode, setSelectedCode] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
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
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b border-slate-200 bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 text-title-3-semibold max-[360px]:gap-1.5 max-[360px]:text-base">
            <span className="grid size-9 place-items-center rounded-2lg bg-[#112958] text-sky-200">
              <ShieldCheck aria-hidden="true" className="size-6" />
            </span>
            AutoSSL
          </div>
          <div className="flex items-center sm:gap-2">
            <span className="mr-2 hidden items-center gap-2 border-r border-slate-200 pr-5 text-caption-1-medium text-slate-600 md:flex">
              <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
              {text.apiOnline}
            </span>
            <Button
              variant={settingsOpen ? "secondary" : "ghost"}
              size="sm"
              className="max-sm:px-2"
              aria-expanded={settingsOpen}
              aria-controls={settingsOpen ? "dooki-settings" : undefined}
              aria-label={text.dookiSettings}
              onClick={() => setSettingsOpen(!settingsOpen)}
            >
              <Settings aria-hidden="true" className="max-[375px]:hidden" />
              <span className="hidden sm:inline">{text.dookiSettings}</span>
              <span className="sm:hidden">Dooki</span>
            </Button>
            <LanguageSwitcher locale={locale} />
            <Form method="post">
              <input type="hidden" name="intent" value="logout" />
              <Button type="submit" variant="ghost" size="sm" className="max-sm:px-2" aria-label={text.logout}>
                <LogOut aria-hidden="true" />
                <span className="hidden sm:inline">{text.logout}</span>
                <span className="max-[375px]:hidden sm:hidden">{text.logoutShort}</span>
              </Button>
            </Form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-8 lg:px-8">
        {settingsOpen && <DookiSettings selected={selected} onSelect={selectCertificate} />}
        <AddCertificateForm
          locale={locale}
          empty={!certificates.length}
          onIssued={(domain) => selectCertificate(certificates.find((cert) => cert.domain === domain)?.code ?? "")}
        />
        {certificates.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <FileBadge aria-hidden="true" className="mx-auto size-9 text-slate-500" />
            <h2 className="mt-3 font-medium">{text.empty}</h2>
            <p className="mt-1 text-sm text-slate-600">{text.emptyHint}</p>
          </div>
        ) : (
          <div className="grid items-start gap-4 md:grid-cols-[minmax(15rem,31%)_minmax(0,1fr)] lg:gap-6">
            <section aria-labelledby="certificate-list-title" className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-card shadow-card">
              <div className="space-y-3 p-3 md:p-4 lg:p-5">
                <div className="flex items-center gap-2">
                  <h2 id="certificate-list-title" className="font-semibold">{text.listTitle}</h2>
                  <Badge aria-live="polite" className="min-w-6">
                    {search ? `${matches.length} / ${certificates.length}` : certificates.length}
                  </Badge>
                </div>
                <div className="relative">
                  <Search aria-hidden="true" className="pointer-events-none absolute top-3.5 left-3.5 size-4 text-slate-500" />
                  <Input
                    type="search"
                    aria-label={text.search}
                    placeholder={text.search}
                    autoComplete="off"
                    className="border-slate-200 bg-slate-50 pl-10 shadow-none"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
              </div>
              <div role="radiogroup" aria-labelledby="certificate-list-title" className="max-h-40 space-y-1 overflow-y-auto overscroll-contain border-t border-slate-100 p-2 empty:hidden md:max-h-[max(22rem,calc(100dvh-23rem))]">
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
                    <span className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 md:min-h-16 text-slate-700 transition-colors hover:bg-slate-50 peer-checked:bg-blue-50 peer-checked:text-blue-800 peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                      <Globe aria-hidden="true" className="size-5 shrink-0" />
                      <span className="min-w-0 flex-1 max-md:flex max-md:items-center max-md:justify-between max-md:gap-2">
                        <span className="line-clamp-2 text-sm font-medium wrap-anywhere" title={cert.label}>{cert.label}</span>
                        <span className="block shrink-0 text-xs text-slate-600 md:mt-1">{cert.algorithm || text.unknownAlgorithm}</span>
                      </span>
                      {cert.code === selected.code && <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
                    </span>
                  </label>
                ))}
              </div>
            </section>
            <div hidden={!matches.length}>
              <CertificateDetails
                certificate={selected}
                locale={locale}
                onConfigureDooki={() => {
                  setSettingsOpen(true);
                  document.getElementById("dooki-token")?.focus();
                }}
              />
            </div>
            {!matches.length && (
              <div className="px-4 py-12 text-center">
                <SearchX aria-hidden="true" className="mx-auto size-9 text-slate-500" />
                <h2 className="mt-3 font-medium">{text.noMatches}</h2>
                <Button className="mt-3" variant="outline" onClick={() => setQuery("")}>{text.clearSearch}</Button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
