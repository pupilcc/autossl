import type { messages } from "./i18n";

export const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const normalizeDomain = (domain: string) => domain.trim().toLowerCase().replace(/\.$/, "");
export const defaultKeyAlgorithm = "ec-384";
export const keyAlgorithms = [
  { value: defaultKeyAlgorithm, label: "ECDSA P-384" },
  { value: "ec-256", label: "ECDSA P-256" },
  { value: "2048", label: "RSA 2048" },
  { value: "3072", label: "RSA 3072" },
  { value: "4096", label: "RSA 4096" },
];

export type IssueRequest =
  | { intent: "create"; domain: string; algorithm: string }
  | { intent: "rekey"; code: string; algorithm: string };

export function parseIssue(form: FormData): IssueRequest | {
  error: "invalidAlgorithm" | "invalidDomain" | "invalidCertificate" | "unknownAction";
} {
  const algorithm = String(form.get("algorithm") ?? defaultKeyAlgorithm);
  if (!keyAlgorithms.some(option => option.value === algorithm)) return { error: "invalidAlgorithm" };
  const intent = form.get("intent");
  if (intent === "create") {
    const domain = normalizeDomain(String(form.get("domain") ?? ""));
    if (!domainPattern.test(domain)) return { error: "invalidDomain" };
    return { intent, domain, algorithm };
  }
  if (intent === "rekey") {
    const code = String(form.get("code") ?? "");
    if (!/^[A-Za-z0-9_-]+$/.test(code)) return { error: "invalidCertificate" };
    return { intent, code, algorithm };
  }
  return { error: "unknownAction" };
}

export type IssueStep = {
  step: keyof typeof messages.en.certificates.issueSteps;
  time: number;
};

export type IssueResult = {
  ok: boolean;
  time?: number;
  code?: string;
  record?: string;
  target?: string;
};

export async function readIssueStream(body: Response["body"], report: (step: IssueStep) => void) {
  if (!body) throw new Error("Missing issuance stream");
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Missing issuance result");
      const lines = (pending + value).split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line) as IssueStep | IssueResult;
        if ("ok" in event && typeof event.ok === "boolean") return event;
        if ("step" in event) report(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
