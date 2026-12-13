import express from "express";
import { requireRole } from "../../Middleware/auth.middleware.js";
import { httpError } from "../../Security/input.js";
import { makeLimiter } from "../../Security/http.js";
import defaultService from "./Challenges.service.js";

const streams = new Map();
export function createChallengesRouter(service = defaultService, { storeFactory } = {}) {
  const router = express.Router();
  router.use(requireRole("student"));
  const invoke = (handler, status = 200) => async (req, res, next) => {
    try { res.status(status).json({ success: true, data: await handler(req) }); } catch (error) { next(error); }
  };
  router.get("/catalog", invoke((req) => service.catalog(req.authUser)));
  router.get("/rivalries", invoke((req) => service.rivalries.list(req.authUser)));
  router.post("/leagues", makeLimiter("challenge-leagues:", 3600000, 12, { storeFactory }), invoke((req) => service.rivalries.createLeague(req.authUser, req.body), 201));
  router.get("/leagues/:id", invoke((req) => service.rivalries.getLeague(req.authUser, req.params.id, req.query.week)));
  router.post("/leagues/:id/:action", invoke((req) => service.rivalries.respondLeague(req.authUser, req.params.id, req.params.action)));
  router.get("/series/:id", invoke((req) => service.rivalries.getSeries(req.authUser, req.params.id)));
  router.post("/series/:id/next", makeLimiter("challenge-series-next:", 60000, 12, { storeFactory }), invoke((req) => service.rivalries.nextGame(req.authUser, req.params.id), 201));
  router.get("/", invoke((req) => service.list(req.authUser)));
  router.post("/", makeLimiter("challenge-invites:", 60000, 12, { storeFactory }), invoke((req) => service.create(req.authUser, req.body), 201));
  router.get("/events", async (req, res, next) => {
    const uid = String(req.authUser._id);
    const roomId = req.query.room_id;
    const weekly = req.query.scope === "weekly";
    if (req.query.scope && !weekly) return next(httpError(400, "Unknown challenge feed."));
    if (weekly && roomId) return next(httpError(400, "Choose one live feed."));
    if (roomId && !/^[a-f\d-]{36}$/i.test(roomId)) return next(httpError(400, "Invalid challenge identifier."));
    if ((streams.get(uid) || 0) >= 4) return next(httpError(429, "Close another challenge tab and try again."));
    let closed = false, busy = false, pending = false, last = "", lastTouch = 0;
    let poll, heartbeat, expiry;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(poll); clearInterval(heartbeat); clearTimeout(expiry);
      service.events.off("change", onChange);
      streams.set(uid, Math.max(0, (streams.get(uid) || 1) - 1));
      if (streams.get(uid) === 0) streams.delete(uid);
    };
    const send = async () => {
      if (closed) return;
      if (busy) { pending = true; return; }
      busy = true;
      try {
        const touch = Date.now() - lastTouch > 10000;
        const data = weekly ? await service.rivalries.list(req.authUser) : roomId ? await service.get(req.authUser, roomId, { touch }) : await service.list(req.authUser);
        if (closed || res.destroyed) return;
        if (touch) lastTouch = Date.now();
        const signature = JSON.stringify({ ...data, server_time: undefined, ...(Array.isArray(data.challenges) ? { challenges: data.challenges.map(({ server_time, ...item }) => item) } : {}) });
        if (!res.headersSent) {
          res.status(200).set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, private, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
          res.flushHeaders();
          res.write("retry: 1000\n\n");
        }
        if (signature !== last) {
          // A slow client cannot accumulate an unbounded response queue.
          if (res.writableLength > 256 * 1024) { cleanup(); res.end(); return; }
          last = signature;
          res.write(`event: snapshot\ndata: ${JSON.stringify(data)}\n\n`);
        }
      } catch (error) {
        if (closed || res.destroyed) return;
        if (!res.headersSent) { cleanup(); return next(error); }
        res.write(`event: fault\ndata: ${JSON.stringify({ error: "Live updates interrupted. Reconnecting." })}\n\n`);
        cleanup(); res.end();
      } finally {
        busy = false;
        if (pending && !closed) { pending = false; queueMicrotask(() => void send()); }
      }
    };
    const onChange = (ids) => { if (ids.includes(uid)) void send(); };
    streams.set(uid, (streams.get(uid) || 0) + 1);
    service.events.on("change", onChange);
    res.on("close", cleanup);
    await send();
    if (closed) return;
    // Local changes push immediately. Reconciliation also works across API
    // processes and standalone MongoDB, without requiring a replica set.
    poll = setInterval(() => void send(), weekly ? 5000 : 1000);
    heartbeat = setInterval(() => { if (!closed) res.write(`event: ping\ndata: ${JSON.stringify({ server_time: new Date().toISOString() })}\n\n`); }, 10000);
    // Reopening revalidates the persistent auth session and rotates frontend tokens.
    expiry = setTimeout(() => { cleanup(); res.end(); }, 50000);
  });
  router.get("/:id", invoke((req) => service.get(req.authUser, req.params.id)));
  router.post("/:id/submit", makeLimiter("challenge-submit:", 60000, 30, { storeFactory }), invoke((req) => service.submit(req.authUser, req.params.id, req.body)));
  router.post("/:id/run", makeLimiter("challenge-run:", 60000, 20, { storeFactory }), invoke((req) => service.submit(req.authUser, req.params.id, req.body, { practice: true })));
  router.post("/:id/:action", invoke((req) => service.respond(req.authUser, req.params.id, req.params.action)));
  return router;
}
