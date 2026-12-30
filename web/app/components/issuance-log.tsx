import { ChevronDown, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { toast } from "sonner";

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
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function submit(domain: string, algorithm: string, code?: string) {
    if (controller.current) return;
    controller.current = new AbortController();
    const { signal } = controller.current;
    const text = messages[locale].certificates;
    const steps: IssueStep[] = [];
    setLog({ domain, code, steps: [] });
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

  return { submit, log, submitting: !!log && !log.result, clear: () => setLog(undefined) };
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

export function IssuanceLog({ log, locale }: { log: IssueLog; locale: Locale }) {
  const text = messages[locale].certificates;
  const { steps, result } = log;
  const rows = useRef<HTMLOListElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!result?.ok) panel.current?.scrollIntoView({ block: "nearest" });
  }, [result]);

  useEffect(() => {
    if (rows.current) rows.current.scrollTop = rows.current.scrollHeight;
  }, [steps.length]);

  return (
    <div ref={panel} className="min-w-0 scroll-my-4 text-sm">
      <details open={!result?.ok} className="group">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md font-medium focus-visible:outline-2">
          {!result ? <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            : result.ok ? <CircleCheck className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            : <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />}
          <span className="min-w-0 wrap-anywhere">
            {result?.ok ? text.issueSteps.complete : text.issueLog} · {log.domain}
          </span>
          <ChevronDown className="ml-auto size-4 shrink-0 text-caption group-open:rotate-180" aria-hidden="true" />
        </summary>
        <ol
          ref={rows}
          role="log"
          aria-label={text.issueLog}
          tabIndex={0}
          className="max-h-52 space-y-1 overflow-y-auto rounded-lg bg-slate-50 px-3 py-2 text-caption empty:hidden dark:bg-background"
        >
          {steps.map(({ step, time }, index) => (
            <li key={index} className="flex gap-3 leading-6 last:font-medium last:text-foreground">
              <time className="shrink-0 text-xs leading-6 tabular-nums text-caption">
                {new Date(time).toLocaleTimeString(locale, { hour12: false })}
              </time>
              <span>{text.issueSteps[step]}</span>
            </li>
          ))}
        </ol>
      </details>
      {result && !result.ok && (
        <div role="alert" className="mt-3 space-y-2 leading-6">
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
    </div>
  );
}
