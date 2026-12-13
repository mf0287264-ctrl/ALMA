"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import type { ChallengeFeed, ChallengeRoom, LiveConnection, RivalryFeed } from "@/types/Challenge.type";

type Snapshot<T> = { scope: string; data: T | null; connection: LiveConnection; error: string | null; receivedAt: number };

/** SSE pushes changes immediately; bounded polling keeps restricted networks usable. */
export function useChallengeFeed<T extends ChallengeFeed | ChallengeRoom | RivalryFeed>({ roomId, userId, enabled = true, weekly = false }: { roomId?: string; userId?: string; enabled?: boolean; weekly?: boolean }) {
  const scope = `${userId || "guest"}:${weekly ? "weekly" : roomId || "lobby"}`;
  const [state, setState] = useState<Snapshot<T>>({ scope, data: null, connection: "connecting", error: null, receivedAt: 0 });
  const [revision, setRevision] = useState(0);
  const leaving = useRef(false);
  const requestRefresh = useRef<(() => void) | null>(null);
  const refresh = useCallback(() => { if (requestRefresh.current) requestRefresh.current(); else setRevision((value) => value + 1); }, []);
  const update = useCallback((data: T) => {
    setState((previous) => {
      if (previous.scope === scope && "id" in data && previous.data && "id" in previous.data && previous.data.revision > data.revision) return previous;
      return { scope, data, connection: previous.scope === scope ? previous.connection : "connecting", error: null, receivedAt: performance.now() };
    });
  }, [scope]);

  useEffect(() => {
    const leave = () => { leaving.current = true; };
    const restore = (event: PageTransitionEvent) => {
      leaving.current = false;
      if (event.persisted) setRevision((value) => value + 1);
    };
    window.addEventListener("beforeunload", leave);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    return () => { window.removeEventListener("beforeunload", leave); window.removeEventListener("pagehide", leave); window.removeEventListener("pageshow", restore); };
  }, []);

  useEffect(() => {
    if (!enabled || !userId || leaving.current) return;
    let disposed = false, fetching = false, lastEvent = 0;
    const controller = new AbortController();
    let source: EventSource | null = null;
    const timer = setInterval(() => { if (!source || source.readyState !== EventSource.OPEN || Date.now() - lastEvent > 15000) void poll(); }, weekly ? 5000 : 2500);
    const stop = () => { disposed = true; controller.abort(); source?.close(); clearInterval(timer); requestRefresh.current = null; };
    const setConnection = (connection: LiveConnection, error: string | null = null) => {
      if (!disposed && !leaving.current) setState((previous) => ({ ...previous, scope, data: previous.scope === scope ? previous.data : null, connection, error }));
    };
    const receive = (data: T, connection: LiveConnection) => {
      if (disposed || leaving.current || !data || typeof data !== "object" || typeof data.server_time !== "string") return;
      if (weekly ? !("leagues" in data) || !Array.isArray(data.leagues) || !("series" in data) || !Array.isArray(data.series) : roomId ? !("id" in data) || data.id !== roomId : !("challenges" in data) || !Array.isArray(data.challenges)) return;
      lastEvent = Date.now();
      setState((previous) => {
        if (previous.scope === scope && "id" in data && previous.data && "id" in previous.data && previous.data.revision > data.revision) return { ...previous, connection, error: null };
        return { scope, data, connection, error: null, receivedAt: performance.now() };
      });
    };
    const poll = async () => {
      if (disposed || leaving.current || fetching) return;
      fetching = true;
      try {
        const result = await api.get<{ data: T }>(weekly ? "/challenges/rivalries" : roomId ? `/challenges/${encodeURIComponent(roomId)}` : "/challenges", { signal: controller.signal, timeout: 10000 });
        receive(result.data.data, source?.readyState === 1 ? "connected" : "polling");
      } catch (error) {
        if (!disposed) setConnection("offline", apiError(error, "Could not connect to the challenge service."));
      } finally { fetching = false; }
    };
    requestRefresh.current = () => void poll();
    if (typeof EventSource !== "undefined") {
      try { source = new EventSource(`/api/challenges/events${weekly ? "?scope=weekly" : roomId ? `?room_id=${encodeURIComponent(roomId)}` : ""}`); }
      catch { source = null; }
    }
    if (source) {
      source.onopen = () => { lastEvent = Date.now(); setConnection("connected"); };
      source.addEventListener("snapshot", (event: MessageEvent<string>) => {
        try { receive(JSON.parse(event.data) as T, "connected"); } catch { setConnection("reconnecting"); }
      });
      source.addEventListener("ping", () => { lastEvent = Date.now(); setConnection("connected"); });
      source.addEventListener("fault", () => { setConnection("reconnecting"); void poll(); });
      source.onerror = () => { if (!disposed) { setConnection("reconnecting"); void poll(); } };
    } else void poll();
    return stop;
  }, [scope, roomId, userId, enabled, revision, weekly]);

  const visible = state.scope === scope && enabled ? state : { scope, data: null, connection: "connecting" as const, error: null, receivedAt: 0 };
  return { ...visible, refresh, update };
}

/** Count down from server time with a monotonic clock, so changing local time has no effect. */
export function useChallengeTime(serverTime?: string, deadline?: string, receivedAt = 0) {
  const [monotonic, setMonotonic] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setMonotonic(performance.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const server = Date.parse(serverTime || "");
  const end = Date.parse(deadline || "");
  const advanced = receivedAt ? Math.max(0, monotonic - receivedAt) : 0;
  const remaining = Number.isFinite(server) && Number.isFinite(end) ? Math.max(0, (end - server - advanced) / 1000) : 0;
  return { remaining, seconds: Math.ceil(remaining) };
}
