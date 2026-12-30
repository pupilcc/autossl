import type { IssueRequest } from "./issuance";

const apiBaseUrl = (process.env.AUTOSSL_API_URL ?? "http://127.0.0.1:1323").replace(
  /\/$/,
  "",
);

export type Certificate = {
  code: string;
  domain: string;
  algorithm: string;
  dnsNames: string[] | null;
  dookiDomains?: string[];
  cert: string;
  key: string;
};

export class BackendError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

async function backendResponse(
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${apiBaseUrl}${path}`, { ...init, headers });
  if (!response.ok) {
    let message = `Backend request failed (${response.status})`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as { code?: string; message?: string };
      if (body.message) message = body.message;
      code = body.code;
    } catch {
      // Keep the status-based message for non-JSON responses.
    }
    throw new BackendError(message, response.status, code);
  }

  return response;
}

async function backendRequest<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const response = await backendResponse(path, init, token);
  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function login(username: string, password: string) {
  return backendRequest<{ token: string }>("/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
}

export function listCertificates(token: string) {
  return backendRequest<Certificate[]>("/list", {}, token);
}

export function issueCertificate(token: string, input: IssueRequest, stream = false) {
  const path = input.intent === "create" ? "/generate" : `/${encodeURIComponent(input.code)}/rekey`;
  return backendResponse(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: stream ? "application/x-ndjson" : "application/json",
    },
    body: JSON.stringify({
      domain: input.intent === "create" ? input.domain : undefined,
      algorithm: input.algorithm,
    }),
  }, token);
}

export function getDookiSettings(token: string) {
  return backendRequest<{ configured: boolean }>("/dooki/settings", {}, token);
}

export function saveDookiToken(token: string, dookiToken: string) {
  return backendRequest<void>(
    "/dooki/settings",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: dookiToken }),
      redirect: "error",
    },
    token,
  );
}

export function removeDookiToken(token: string) {
  return backendRequest<void>("/dooki/settings", { method: "DELETE" }, token);
}

export function setDookiAutoSync(token: string, code: string, remoteDomain: string, enabled: boolean) {
  return backendRequest<void>(
    `/${encodeURIComponent(code)}/dooki/auto-sync`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remoteDomain, enabled }),
    },
    token,
  );
}

export function deleteCertificate(token: string, code: string) {
  return backendRequest<void>(
    `/${encodeURIComponent(code)}`,
    { method: "DELETE" },
    token,
  );
}

export function rotateDownloadCode(token: string, code: string, fileType: "crt" | "key") {
  return backendRequest<void>(
    `/${encodeURIComponent(code)}/rotate/${fileType}`,
    { method: "POST" },
    token,
  );
}

export function downloadFromBackend(file: string, method: string, authorization: string | null) {
  const headers = new Headers();
  if (authorization) headers.set("Authorization", authorization);
  return fetch(`${apiBaseUrl}/dl/${encodeURIComponent(file)}`, { method, headers });
}
