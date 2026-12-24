import {
  ChevronDown,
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
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useRef } from "react";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BackendError,
  createCertificate,
  deleteCertificate,
  listCertificates,
  rekeyCertificate,
  rotateDownloadCode,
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
    return { certificates: await listCertificates(session.token), locale };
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
    if (intent === "create") {
      const domain = String(formData.get("domain") ?? "")
        .trim()
        .toLowerCase()
        .replace(/\.$/, "");
      const validDomain = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain);
      if (!validDomain) return { ok: false, message: text.invalidDomain };

      const algorithm = formData.get("algorithm") ?? defaultKeyAlgorithm;
      if (typeof algorithm !== "string" || !keyAlgorithms.some(option => option.value === algorithm)) {
        return { ok: false, message: text.invalidAlgorithm };
      }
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
        await rekeyCertificate(session.token, code);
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

function AddCertificateForm({ locale }: { locale: Locale }) {
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  const formRef = useRef<HTMLFormElement>(null);
  useActionToast(fetcher, () => formRef.current?.reset());
  const submitting = fetcher.state !== "idle";

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-card sm:p-6" aria-labelledby="issue-title">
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
        ref={formRef}
        method="post"
        className="grid gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_13rem_auto]"
      >
        <input type="hidden" name="intent" value="create" />
        <Label htmlFor="domain">{text.baseDomain}</Label>
        <div className="relative md:col-start-1 md:row-start-2">
          <Globe aria-hidden="true" className="pointer-events-none absolute top-3.5 left-3.5 size-4 text-muted-foreground" />
          <Input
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
        <div className="relative md:col-start-2 md:row-start-2">
          <select
            id="algorithm"
            name="algorithm"
            defaultValue={defaultKeyAlgorithm}
            disabled={submitting}
            className={cn(inputStyles, "cursor-pointer appearance-none pr-10")}
          >
            {keyAlgorithms.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted-foreground" />
        </div>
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
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-body-medium first-letter:uppercase lg:hidden">{label}</span>
      <ButtonGroup aria-label={`${domain} · ${label}`}>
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
              <span className="max-[360px]:hidden lg:max-xl:hidden">{text.rotate}</span>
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
          <span className="lg:hidden">{text.delete}</span>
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
          className="group px-1.5 text-xs"
          disabled={fetcher.state !== "idle"}
        >
          <span aria-hidden="true" className="flex h-5 w-9 items-center rounded-full bg-neutral-400 p-0.5 group-aria-checked:bg-button-primary">
            <span className="size-4 rounded-full bg-card shadow-xs motion-safe:transition-transform group-aria-checked:translate-x-4" />
          </span>
          {text.autoSync}
          {fetcher.state !== "idle" && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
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

function UploadDooki({ certificate, locale }: { certificate: Certificate; locale: Locale }) {
  const text = messages[locale].certificates;
  const fetcher = useFetcher<ActionResult>();
  useActionToast(fetcher);
  const submitting = fetcher.state !== "idle";

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-w-11 max-md:px-1.5 max-md:text-xs"
          disabled={submitting}
          title={text.dookiUpload}
          aria-label={`${submitting ? text.dookiUploading : text.dookiUpload} · ${certificate.domain}`}
        >
          {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <CloudUpload aria-hidden="true" />}
          <span className="lg:hidden">{submitting ? text.dookiUploading : text.dookiUpload}</span>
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
  useActionToast(fetcher);
  const submitting = fetcher.state !== "idle";

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-w-11"
          disabled={submitting}
          title={text.rekey}
          aria-label={`${submitting ? text.rekeying : text.rekey} · ${domain}`}
        >
          {submitting ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
          <span className="lg:max-xl:hidden">{submitting ? text.rekeying : text.rekey}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.rekeyTitle(domain)}</AlertDialogTitle>
          <AlertDialogDescription>{text.rekeyDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={() => fetcher.submit({ intent: "rekey", code }, { method: "post" })}>
            {text.rekeyConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function CertificatesPage() {
  const { certificates, locale } = useLoaderData<typeof loader>();
  const text = messages[locale].certificates;
  const deleteFetcher = useFetcher<ActionResult>();
  const rotateFetcher = useFetcher<ActionResult>();
  const { revalidate } = useRevalidator();
  useActionToast(deleteFetcher, revalidate);
  useActionToast(rotateFetcher, revalidate);

  const showDooki = certificates.some((certificate) => certificate.dookiAutoSync !== undefined);

  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 text-title-3-semibold">
            <span className="grid size-9 place-items-center rounded-2lg bg-button-primary text-primary-foreground shadow-xs">
              <ShieldCheck aria-hidden="true" className="size-5" />
            </span>
            AutoSSL
          </div>
          <div className="flex items-center sm:gap-2">
            <span className="mr-2 hidden items-center gap-2 border-r pr-5 text-caption-1-medium text-muted-foreground sm:flex">
              <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
              {text.apiOnline}
            </span>
            <LanguageSwitcher locale={locale} />
            <Form method="post">
              <input type="hidden" name="intent" value="logout" />
              <Button type="submit" variant="ghost" size="sm">
                <LogOut aria-hidden="true" />
                <span className="hidden sm:inline">{text.logout}</span>
                <span className="sm:hidden">{text.logoutShort}</span>
              </Button>
            </Form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:space-y-6 sm:px-6 sm:py-8 lg:px-8">
        <div>
          <h1 className="text-title-1-semibold">{text.resources}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{text.description}</p>
        </div>
        <AddCertificateForm locale={locale} />

        <section aria-labelledby="certificate-list-title" className="rounded-2xl border bg-card shadow-card">
          <div className="flex items-center gap-2 px-4 py-4 sm:px-6">
            <h2 id="certificate-list-title" className="text-title-3-semibold">{text.listTitle}</h2>
            <Badge className="min-w-6">{certificates.length}</Badge>
          </div>
          {certificates.length === 0 ? (
            <div className="border-t px-4 py-12 text-center">
              <FileBadge aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
              <h3 className="mt-3 font-medium">{text.empty}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{text.emptyHint}</p>
            </div>
          ) : (
            <Table aria-labelledby="certificate-list-title" className="border-t max-lg:block">
              <TableHeader className="sticky top-0 z-10 shadow-xs max-lg:hidden">
                <TableRow>
                  <TableHead scope="col">{text.domain}</TableHead>
                  <TableHead scope="col">{text.keyAlgorithm}</TableHead>
                  <TableHead scope="col">
                    <div className="flex items-center gap-1.5">
                      <FileBadge aria-hidden="true" className="size-4" />
                      <span className="first-letter:uppercase">{text.certificateUrl}</span>
                    </div>
                  </TableHead>
                  <TableHead scope="col">
                    <div className="flex items-center gap-1.5">
                      <LockKeyhole aria-hidden="true" className="size-4" />
                      <span className="first-letter:uppercase">{text.privateKeyUrl}</span>
                    </div>
                  </TableHead>
                  {showDooki && <TableHead scope="col">Dooki CDN</TableHead>}
                  <TableHead scope="col" className="text-right">{text.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-lg:block">
                {certificates.map((certificate) => (
                  <TableRow
                    key={certificate.code}
                    className="max-lg:grid max-lg:gap-3 max-lg:p-4 md:max-lg:grid-cols-2 md:max-lg:gap-x-8 sm:max-lg:px-6 lg:[&_button]:scroll-mt-12"
                  >
                    <TableCell className="min-w-0 lg:w-full">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-2lg bg-blue-50 text-primary lg:max-xl:hidden">
                          <Globe aria-hidden="true" className="size-5" />
                        </span>
                        <div className="min-w-0 wrap-anywhere">
                          <h3 className="font-semibold">{certificate.domain}</h3>
                          <p className="mt-1 text-xs leading-4 text-muted-foreground">
                            {(certificate.dnsNames?.length
                              ? certificate.dnsNames
                              : [certificate.domain, `*.${certificate.domain}`]
                            ).join(" · ")}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2 md:max-lg:justify-end lg:flex-col lg:items-start lg:gap-1">
                        <Badge variant="secondary">{certificate.algorithm || text.unknownAlgorithm}</Badge>
                        <span className="whitespace-nowrap text-xs text-muted-foreground lg:pl-1.5">{text.dnsVerification}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <DownloadActions certificate={certificate} fileType="crt" fetcher={rotateFetcher} locale={locale} />
                    </TableCell>
                    <TableCell>
                      <DownloadActions certificate={certificate} fileType="key" fetcher={rotateFetcher} locale={locale} />
                    </TableCell>
                    {showDooki && (
                      <TableCell>
                        {certificate.dookiAutoSync !== undefined && (
                          <div className="flex flex-wrap items-center justify-between gap-1 lg:flex-nowrap">
                            <DookiAutoSync certificate={certificate} locale={locale} />
                            <UploadDooki certificate={certificate} locale={locale} />
                          </div>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="md:max-lg:col-start-2">
                      <div className="flex items-center justify-between gap-1 max-md:border-t max-md:pt-2 md:justify-end">
                        <ReplaceKey code={certificate.code} domain={certificate.domain} locale={locale} />
                        <DeleteCertificate
                          code={certificate.code}
                          domain={certificate.domain}
                          fetcher={deleteFetcher}
                          locale={locale}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </main>
    </>
  );
}
