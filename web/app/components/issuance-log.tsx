import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { messages, type Locale } from "@/lib/i18n";
import { readIssueStream, type IssueResult, type IssueStep } from "@/lib/issuance";

type IssueLog = {
  domain: string;
  code?: string;
  steps: IssueStep[];
  result?: IssueResult;
};

export function useIssuance(locale: Locale) {
  const { revalidate } = useRevalidator();
  const [log, setLog] = useState<IssueLog>();
  const [open, setOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function submit(domain: string, algorithm: string, code?: string) {
    if (controller.current) return;
    controller.current = new AbortController();
    const { signal } = controller.current;
    const text = messages[locale].certificates;
    const steps: IssueStep[] = [];
    setLog({ domain, code, steps: [] });
    setOpen(true);
    let result: IssueResult;
    try {
      const response = await fetch("/issue", {
        method: "POST",
        headers: { "X-AutoSSL-Stream": "1" },
        body: new URLSearchParams(code ? { intent: "rekey", code, algorithm } : { intent: "create", domain, algorithm }),
        signal,
      });
      if (response.redirected || response.status === 401) {
        window.location.assign("/login");
        return;
      }
      if (!response.ok) {
        result = await response.json();
      } else {
        result = await readIssueStream(response.body, (step) => {
          steps.push(step);
          setLog({ domain, code, steps: [...steps] });
        });
      }
    } catch {
      if (signal.aborted) return;
      result = { ok: false, code: "stream_lost" };
    }
    const issued = result.ok || result.code === "dooki_rekey_sync_failed";
    if (result.time) steps.push({ step: issued ? "complete" : "failed", time: result.time });
    if (issued || result.code === "stream_lost") {
      await revalidate();
    }
    if (signal.aborted) return;
    controller.current = null;
    setLog({ domain, code, steps, result });
    if (result.ok) toast.success(code ? text.rekeyed : text.created(domain));
  }

  return { submit, log, open, setOpen, submitting: !!log && !log.result, clear: () => setLog(undefined) };
}

export function issueError(locale: Locale, code?: string) {
  const text = messages[locale].certificates;
  switch (code) {
    case "acme_dns_nxdomain": return text.dnsNxDomain;
    case "acme_incorrect_txt_record": return text.incorrectTxtRecord;
    case "key_family_conflict": return text.keyFamilyConflict;
    case "dooki_rekey_sync_failed": return text.dookiErrors.dooki_rekey_sync_failed;
    case "certificate_busy": return text.busy;
    case "certificate_exists": return text.alreadyExists;
    case "stream_lost": return text.issueDisconnected;
    case "invalidDomain":
    case "invalidAlgorithm":
    case "invalidCertificate":
    case "unknownAction": return text[code];
    default: return text.issueFailed;
  }
}

function IssuanceSteps({ steps, locale }: { steps: IssueStep[]; locale: Locale }) {
  const text = messages[locale].certificates;
  const viewport = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  const previousTop = useRef(0);

  useEffect(() => {
    const list = viewport.current;
    if (!list || !rows.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    observer.observe(rows.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={viewport}
      role="log"
      aria-label={text.issueLog}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "End") follow.current = true;
      }}
      onScroll={({ currentTarget: list }) => {
        if (list.scrollTop < previousTop.current) follow.current = false;
        if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) follow.current = true;
        previousTop.current = list.scrollTop;
      }}
      className="h-52 min-h-16 overflow-y-auto overscroll-contain rounded-lg bg-slate-50 px-3 py-2 text-sm text-caption scrollbar-none motion-safe:scroll-smooth dark:bg-background [&::-webkit-scrollbar]:hidden"
    >
      <ol ref={rows} className="space-y-1">
        {steps.map(({ step, time }, index) => (
          <li key={index} className="flex gap-3 leading-6 last:font-medium last:text-foreground">
            <time className="shrink-0 text-xs leading-6 tabular-nums text-caption">
              {new Date(time).toLocaleTimeString(locale, { hour12: false })}
            </time>
            <span>{text.issueSteps[step]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function IssuanceLog({ issuance, locale }: {
  issuance: ReturnType<typeof useIssuance>;
  locale: Locale;
}) {
  const { log, open, setOpen } = issuance;
  if (!log) return null;
  const text = messages[locale].certificates;
  const { steps, result } = log;
  const icon = !result ? <LoaderCircle className="size-5 motion-safe:animate-spin" aria-hidden="true" />
    : result.ok ? <CircleCheck className="size-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
    : <CircleAlert className="size-5 text-destructive" aria-hidden="true" />;

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={`${text.issueLog} · ${log.domain}`}>
          {icon}
          {text.issueLog}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent role="dialog" className="max-w-xl gap-4 overscroll-contain p-4 scrollbar-none sm:p-5 [&::-webkit-scrollbar]:hidden">
        <div className="flex shrink-0 items-center justify-between gap-3">
          <AlertDialogHeader className="min-w-0 space-y-1 overflow-hidden">
            <AlertDialogTitle className="flex items-center gap-2">
              {icon}
              {text.issueLog}
            </AlertDialogTitle>
            <AlertDialogDescription className="line-clamp-2 wrap-anywhere" title={log.domain}>
              {log.domain}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogCancel>{result ? text.close : text.hideLog}</AlertDialogCancel>
        </div>
        {(!result || steps.length > 0) && <IssuanceSteps steps={steps} locale={locale} />}
        {result && !result.ok && (
          <div role="alert" className="shrink-0 space-y-2 text-sm leading-6">
            <p className="font-medium text-red-700 dark:text-destructive">{issueError(locale, result.code)}</p>
            {result.code === "acme_dns_nxdomain" && result.target && <p>{text.checkCname}</p>}
            {result.record && (
              <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
                <dt className="text-caption">{result.target ? text.cnameName : text.txtName}</dt>
                <dd className="font-mono text-[13px] break-all select-all">{result.record}</dd>
                {result.target && (
                  <>
                    <dt className="text-caption">{text.cnameTarget}</dt>
                    <dd className="font-mono text-[13px] break-all select-all">{result.target}</dd>
                  </>
                )}
              </dl>
            )}
          </div>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
