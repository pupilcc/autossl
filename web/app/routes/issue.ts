import type { ActionFunctionArgs } from "react-router";

import { BackendError, issueCertificate } from "@/lib/backend.server";
import { parseIssue } from "@/lib/issuance";
import { destroySessionCookie, requireSession } from "@/lib/session.server";

export async function action({ request }: ActionFunctionArgs) {
  const session = requireSession(request);
  if (request.method !== "POST" || request.headers.get("X-AutoSSL-Stream") !== "1") {
    return new Response(null, { status: 400 });
  }
  const input = parseIssue(await request.formData());
  if ("error" in input) return Response.json({ ok: false, code: input.error }, { status: 400 });

  try {
    const response = await issueCertificate(session.token, input, true);
    return new Response(response.body, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    if (error instanceof BackendError && error.status === 401) {
      return new Response(null, { status: 401, headers: { "Set-Cookie": destroySessionCookie(request) } });
    }
    if (error instanceof BackendError) {
      return Response.json({ ok: false, code: error.code }, { status: error.status });
    }
    return new Response(null, { status: 502 });
  }
}
