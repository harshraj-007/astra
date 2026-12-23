const { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } =
  require("node:crypto");
const { readFileSync } = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const express = require("express");
const { WebSocketServer } = require("ws");
const { findTracks } = require("./music.cjs");

const app = express();
const server = http.createServer(app);
const cookieName = "astra_access";
const sessionLifetime = 8 * 60 * 60;
const revoked = new Map();
const attempts = new Map();
// Rooms live in memory. Signed seats let either person rebuild one after a restart.
const rooms = new Map();
const roomsByCode = new Map();
const seatLifetime = 12 * 60 * 60 * 1000;
const hostGrace = 15 * 60 * 1000;
const guestGrace = 45 * 1000;
const endedRooms = new Map();
const lookupAttempts = new Map();
// A guest key must never shadow a normal four-letter atlas search.
const atlasTerms = new Set();
for (const entry of [
  ...require("./dist/data/photographs.json"),
  ...require("./dist/data/constellations.json"),
]) {
  for (const term of [entry.name, entry.meaning, entry.code]) {
    const normalized = (term || "")
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toUpperCase();
    for (let i = 0; i + 4 <= normalized.length; i++)
      atlasTerms.add(normalized.slice(i, i + 4));
  }
}
const relayAttempts = new Map();
const musicAttempts = new Map();
const turnKeyId = process.env.ASTRA_TURN_KEY_ID;
const turnToken = process.env.ASTRA_TURN_API_TOKEN;
const windowMs = 15 * 60 * 1000;

let hostCode = process.env.ASTRA_HOST_CODE;
if (hostCode === undefined) {
  try {
    hostCode = readFileSync(
      path.join(__dirname, ".astra-host-code"),
      "utf8",
    ).trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

const digest = (value) => createHash("sha256").update(value).digest();
const hostDigest = hostCode?.length >= 12 ? digest(hostCode) : null;
// Derived from the host code so signatures survive restarts and spin-downs.
const signingKey = hostDigest
  ? createHmac("sha256", hostCode).update("astra signing key v1").digest()
  : randomBytes(32);
const signature = (body) =>
  createHmac("sha256", signingKey).update(body).digest();
function seal(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return body + "." + signature(body).toString("base64url");
}
function unseal(token, kind) {
  if (typeof token !== "string" || token.length > 600) return null;
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const given = Buffer.from(mac, "base64url");
  const expected = signature(body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    return payload.kind === kind && payload.expires > Date.now()
      ? payload
      : null;
  } catch {
    return null;
  }
}

function clientAddress(request) {
  return (
    (process.env.RENDER &&
      request.headers["x-forwarded-for"]?.split(",").at(-1)?.trim()) ||
    request.socket.remoteAddress
  );
}
function overLimit(counters, key, limit) {
  const now = Date.now();
  let attempt = counters.get(key);
  if (!attempt || attempt.expires <= now) {
    attempt = { count: 0, expires: now + windowMs };
    counters.set(key, attempt);
  }
  return ++attempt.count > limit;
}
function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function sessionToken(request) {
  return request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
}

function canHost(request) {
  const token = sessionToken(request);
  return Boolean(unseal(token, "host")) && !revoked.has(token);
}

setInterval(() => {
  const now = Date.now();
  for (const store of [revoked, endedRooms]) {
    for (const [key, expires] of store) if (expires <= now) store.delete(key);
  }
  for (const counters of [
    attempts,
    relayAttempts,
    lookupAttempts,
    musicAttempts,
  ]) {
    for (const [key, attempt] of counters) {
      if (attempt.expires <= now) counters.delete(key);
    }
  }
  for (const room of rooms.values()) {
    if (!room.host && !room.guest && now - room.quietSince > hostGrace)
      closeRoom(room);
  }
}, 60 * 1000).unref();

app.disable("x-powered-by");
app.use("/api/atlas/access", (_request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});

app.get("/api/atlas/access", (request, response) => {
  response.sendStatus(canHost(request) ? 204 : 404);
});

app.post(
  "/api/atlas/access",
  express.json({ limit: "1kb" }),
  (request, response) => {
    const code = request.body?.query;
    if (
      !hostDigest ||
      !sameOrigin(request) ||
      typeof code !== "string" ||
      code.length < 12 ||
      code.length > 128
    ) {
      return response.sendStatus(404);
    }

    if (
      overLimit(attempts, clientAddress(request), 20) ||
      !timingSafeEqual(hostDigest, digest(code))
    ) {
      return response.sendStatus(404);
    }

    const token = seal({
      kind: "host",
      nonce: randomBytes(12).toString("hex"),
      expires: Date.now() + sessionLifetime * 1000,
    });
    response.cookie(cookieName, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: request.headers.origin.startsWith("https:"),
      maxAge: sessionLifetime * 1000,
      path: "/",
    });
    response.sendStatus(204);
  },
);

app.delete("/api/atlas/access", (request, response) => {
  if (!sameOrigin(request)) return response.sendStatus(404);
  if (canHost(request))
    revoked.set(sessionToken(request), Date.now() + sessionLifetime * 1000);
  response.clearCookie(cookieName, { path: "/" });
  response.sendStatus(204);
});

function createRoom(id, code) {
  const room = {
    id,
    code,
    host: null,
    guest: null,
    guestId: null,
    guestLeftAt: 0,
    quietSince: Date.now(),
  };
  rooms.set(id, room);
  roomsByCode.set(code, room);
  return room;
}
function closeRoom(room) {
  rooms.delete(room.id);
  if (roomsByCode.get(room.code) === room) roomsByCode.delete(room.code);
}
function issueSeat(room, role) {
  return seal({
    kind: "seat",
    room: room.id,
    code: room.code,
    role,
    id: randomBytes(8).toString("hex"),
    expires: Date.now() + seatLifetime,
  });
}

// Creates a room, or hands back its key when the host is only reconnecting.
app.post(
  "/api/atlas/room",
  express.json({ limit: "1kb" }),
  (request, response) => {
    response.set("Cache-Control", "no-store");
    if (!sameOrigin(request) || !canHost(request))
      return response.sendStatus(404);
    for (let i = 0; i < 64; i++) {
      const code = Array.from({ length: 4 }, () =>
        String.fromCharCode(65 + randomInt(26)),
      ).join("");
      if (roomsByCode.has(code) || atlasTerms.has(code)) continue;
      const room = createRoom(randomBytes(8).toString("hex"), code);
      return response.json({ code, seat: issueSeat(room, "host") });
    }
    response.sendStatus(503);
  },
);

app.post(
  "/api/atlas/lookup",
  express.json({ limit: "1kb" }),
  (request, response) => {
    response.set("Cache-Control", "no-store");
    const code = request.body?.code;
    if (
      !sameOrigin(request) ||
      typeof code !== "string" ||
      !/^[a-z]{4}$/i.test(code)
    )
      return response.sendStatus(404);
    const address = clientAddress(request);
    if ((lookupAttempts.get(address)?.count || 0) >= 30)
      return response.sendStatus(429);
    const room = roomsByCode.get(code.toUpperCase());
    if (!room) {
      overLimit(lookupAttempts, address, 30);
      return response.sendStatus(404);
    }
    response.json({ code: room.code, seat: issueSeat(room, "guest") });
  },
);

app.post(
  "/api/atlas/music",
  express.json({ limit: "2kb" }),
  async (request, response) => {
    response.set("Cache-Control", "no-store");
    const seat = unseal(request.body?.seat, "seat");
    const query = request.body?.query;
    if (
      !sameOrigin(request) ||
      !seat ||
      typeof query !== "string" ||
      !query.trim() ||
      query.length > 500
    )
      return response.sendStatus(404);
    if (overLimit(musicAttempts, seat.room, 90)) return response.sendStatus(429);
    try {
      response.json({ tracks: await findTracks(query.trim()) });
    } catch (error) {
      console.error("Music lookup failed:", error.message);
      response.sendStatus(502);
    }
  },
);

app.post(
  "/api/atlas/ice",
  express.json({ limit: "1kb" }),
  async (request, response) => {
    response.set("Cache-Control", "no-store");
    const seat = unseal(request.body?.seat, "seat");
    if (!sameOrigin(request) || !seat) return response.sendStatus(404);
    if (!turnKeyId || !turnToken) return response.sendStatus(204);
    if (overLimit(relayAttempts, seat.room, 60)) return response.sendStatus(429);

    try {
      const upstream = await fetch(
        "https://rtc.live.cloudflare.com/v1/turn/keys/" +
          encodeURIComponent(turnKeyId) +
          "/credentials/generate-ice-servers",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + turnToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 14400 }),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!upstream.ok) return response.sendStatus(503);
      const { iceServers } = await upstream.json();
      if (!Array.isArray(iceServers) || !iceServers.length)
        return response.sendStatus(503);
      const servers = iceServers
        .map((server) => ({
          ...server,
          urls: (Array.isArray(server.urls)
            ? server.urls
            : [server.urls]
          ).filter(
            (url) => typeof url === "string" && !/:53(?:\?|$)/.test(url),
          ),
        }))
        .filter((server) => server.urls.length);
      response.json({ iceServers: servers });
    } catch {
      response.sendStatus(503);
    }
  },
);

const signaling = new WebSocketServer({
  server,
  path: "/signal",
  maxPayload: 64 * 1024,
  verifyClient: ({ req }) => sameOrigin(req),
});
const tell = (socket, packet) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(packet));
};

function takeSeat(socket, packet) {
  const seat = unseal(packet.seat, "seat");
  if (!seat || endedRooms.has(seat.room))
    return tell(socket, { t: "gone" }), socket.close();
  let room = rooms.get(seat.room);
  if (!room) {
    // The server restarted while this room was open.
    if (roomsByCode.has(seat.code))
      return tell(socket, { t: "gone" }), socket.close();
    room = createRoom(seat.room, seat.code);
  }
  if (seat.role === "guest" && room.guestId && room.guestId !== seat.id) {
    const held =
      room.guest || (room.guestLeftAt && Date.now() - room.guestLeftAt < guestGrace);
    if (held) return tell(socket, { t: "full" }), socket.close();
  }
  const previous = room[seat.role];
  room[seat.role] = socket;
  if (seat.role === "guest") room.guestId = seat.id;
  socket.room = room;
  socket.role = seat.role;
  socket.client = String(packet.client || "").slice(0, 40);
  if (previous && previous !== socket) {
    if (previous.client !== socket.client) tell(previous, { t: "replaced" });
    previous.close();
  }
  const other = room[seat.role === "host" ? "guest" : "host"];
  tell(socket, { t: "joined", code: room.code, peer: other?.client || null });
  tell(other, { t: "peer", client: socket.client });
}

function leaveSeat(socket, forGood) {
  const { room, role } = socket;
  if (!room || room[role] !== socket) return;
  room[role] = null;
  room.quietSince = Date.now();
  const other = room[role === "host" ? "guest" : "host"];
  if (role === "guest") {
    room.guestLeftAt = forGood ? 0 : Date.now();
    if (forGood) room.guestId = null;
  }
  tell(other, { t: forGood ? "left" : "away" });
  if (forGood && role === "host") {
    endedRooms.set(room.id, Date.now() + seatLifetime);
    closeRoom(room);
  }
}

signaling.on("connection", (socket) => {
  socket.lastSeen = Date.now();
  socket.on("message", (raw) => {
    socket.lastSeen = Date.now();
    let packet;
    try {
      packet = JSON.parse(raw);
    } catch {
      return;
    }
    if (packet?.t === "ping") tell(socket, { t: "pong" });
    else if (packet?.t === "join" && !socket.room) takeSeat(socket, packet);
    else if (packet?.t === "leave") leaveSeat(socket, true);
    else if (packet?.t === "signal" && socket.room?.[socket.role] === socket)
      tell(socket.room[socket.role === "host" ? "guest" : "host"], {
        t: "signal",
        data: packet.data,
      });
  });
  socket.on("close", () => leaveSeat(socket, false));
  socket.on("error", () => socket.terminate());
});
// Browsers ping every 15 seconds. Allow for timers slowed down in background tabs.
setInterval(() => {
  for (const socket of signaling.clients)
    if (Date.now() - socket.lastSeen > 150 * 1000) socket.terminate();
}, 30 * 1000).unref();

app.use(express.static(path.join(__dirname, "dist")));
const port = Number(process.env.PORT || 4174);
server.listen(port, () =>
  console.log("Astra is listening on port " + server.address().port),
);
