import type { NextRequest } from "next/server";
import { getBackendSession } from "@/lib/server-auth";
import { backendApiUrl, allowedRequestOrigin, frontendRequestOrigin } from "@/lib/request-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" };
  if (request.headers.get("sec-fetch-site") === "cross-site" || (request.headers.get("origin") && !allowedRequestOrigin(request.headers.get("origin"), frontendRequestOrigin(request))))
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
  const roomId = request.nextUrl.searchParams.get("room_id");
  const scope = request.nextUrl.searchParams.get("scope");
  if ((scope && scope !== "weekly") || (scope && roomId)) return Response.json({ error: "Invalid challenge feed." }, { status: 400, headers });
  if (roomId && !/^[a-f\d-]{36}$/i.test(roomId)) return Response.json({ error: "Invalid challenge identifier." }, { status: 400, headers });
  try {
    const session = await getBackendSession();
    if (session?.error === "AuthenticationServiceUnavailable") return Response.json({ error: "Authentication is temporarily unavailable." }, { status: 503, headers });
    if (!session?.backendAccessToken || session.error) return Response.json({ error: "Authentication required." }, { status: 401, headers });
    const destination = new URL(`${backendApiUrl()}/challenges/events`);
    if (!["http:", "https:"].includes(destination.protocol) || destination.username || destination.password) throw new Error("Invalid backend configuration");
    if (roomId) destination.searchParams.set("room_id", roomId);
    if (scope) destination.searchParams.set("scope", scope);
    const response = await fetch(destination, { headers: { Accept: "text/event-stream", Authorization: `Bearer ${session.backendAccessToken}` }, cache: "no-store", redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(55000)]) });
    if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
      await response.body?.cancel();
      return Response.json({ error: response.status === 404 ? "Challenge not found." : "Live updates are unavailable." }, { status: response.ok ? 502 : response.status, headers });
    }
    const reader = response.body.getReader();
    let closed = false;
    // A cancelled page or bounded stream timeout closes the transport normally.
    // EventSource reconnects; an aborted upstream body must not break response piping.
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (closed) return;
          if (chunk.done) { closed = true; controller.close(); reader.releaseLock(); }
          else controller.enqueue(chunk.value);
        } catch {
          if (!closed) { closed = true; controller.close(); }
          try { reader.releaseLock(); } catch {}
        }
      },
      async cancel() {
        closed = true;
        await reader.cancel().catch(() => {});
        try { reader.releaseLock(); } catch {}
      },
    });
    return new Response(stream, { headers: { ...headers, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, private, no-transform", "X-Accel-Buffering": "no" } });
  } catch {
    return Response.json({ error: "Live updates are unavailable. Reconnecting." }, { status: 502, headers });
  }
}
