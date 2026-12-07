const { createHash, randomBytes, randomInt, timingSafeEqual } =
  require("node:crypto");
const { readFileSync } = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const express = require("express");
const { ExpressPeerServer } = require("peer");
const { WebSocketServer } = require("ws");

const app = express();
const server = http.createServer(app);
const cookieName = "astra_access";
const sessionLifetime = 8 * 60 * 60;
const sessions = new Map();
const attempts = new Map();
const activeHosts = new Map();
const guestKeys = new Map();
const keysByPeer = new Map();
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
const roomPeerPattern = /^astra-observatory-astra-[0-9a-f]{12}$/i;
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
  return (sessions.get(sessionToken(request)) || 0) > Date.now();
}

setInterval(() => {
  const now = Date.now();
  for (const [token, expires] of sessions) {
    if (expires <= now) sessions.delete(token);
  }
  for (const counters of [attempts, relayAttempts, lookupAttempts]) {
    for (const [key, attempt] of counters) {
      if (attempt.expires <= now) counters.delete(key);
    }
  }
}, windowMs).unref();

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

    const now = Date.now();
    const address = request.socket.remoteAddress;
    let attempt = attempts.get(address);
    if (!attempt || attempt.expires <= now) {
      attempt = { count: 0, expires: now + windowMs };
      attempts.set(address, attempt);
    }
    if (++attempt.count > 20 || !timingSafeEqual(hostDigest, digest(code))) {
      return response.sendStatus(404);
    }

    sessions.delete(sessionToken(request));
    const token = randomBytes(32).toString("hex");
    sessions.set(token, now + sessionLifetime * 1000);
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
  sessions.delete(sessionToken(request));
  response.clearCookie(cookieName, { path: "/" });
  response.sendStatus(204);
});

app.post(
  "/api/atlas/invite",
  express.json({ limit: "1kb" }),
  (request, response) => {
    response.set("Cache-Control", "no-store");
    const peerId = request.body?.peerId;
    if (!sameOrigin(request) || !canHost(request) || !activeHosts.has(peerId))
      return response.sendStatus(404);
    let code = keysByPeer.get(peerId);
    if (!code) {
      for (let i = 0; i < 32; i++) {
        const candidate = Array.from({ length: 4 }, () =>
          String.fromCharCode(65 + randomInt(26)),
        ).join("");
        if (!guestKeys.has(candidate) && !atlasTerms.has(candidate)) {
          code = candidate;
          break;
        }
      }
      if (!code) return response.sendStatus(503);
      guestKeys.set(code, peerId);
      keysByPeer.set(peerId, code);
    }
    response.json({ code });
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
    const address =
      (process.env.RENDER &&
        request.headers["x-forwarded-for"]?.split(",").at(-1)?.trim()) ||
      request.socket.remoteAddress;
    const now = Date.now();
    let attempt = lookupAttempts.get(address);
    if (!attempt || attempt.expires <= now) {
      attempt = { count: 0, expires: now + windowMs };
      lookupAttempts.set(address, attempt);
    }
    if (attempt.count >= 30) return response.sendStatus(429);
    const peerId = guestKeys.get(code.toUpperCase());
    if (!peerId) {
      attempt.count++;
      return response.sendStatus(404);
    }
    response.json({ peerId });
  },
);

app.post(
  "/api/atlas/ice",
  express.json({ limit: "1kb" }),
  async (request, response) => {
    response.set("Cache-Control", "no-store");
    const peerId = request.body?.peerId;
    if (
      !sameOrigin(request) ||
      typeof peerId !== "string" ||
      !roomPeerPattern.test(peerId)
    ) {
      return response.sendStatus(404);
    }
    if (!turnKeyId || !turnToken) return response.sendStatus(204);
    if (!canHost(request) && !activeHosts.has(peerId))
      return response.sendStatus(404);

    const now = Date.now();
    let attempt = relayAttempts.get(peerId);
    if (!attempt || attempt.expires <= now) {
      attempt = { count: 0, expires: now + windowMs };
      relayAttempts.set(peerId, attempt);
    }
    if (++attempt.count > 20) return response.sendStatus(429);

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

const peerServer = ExpressPeerServer(server, {
  path: "/",
  allow_discovery: false,
  createWebSocketServer(options) {
    return new WebSocketServer({
      ...options,
      verifyClient({ req }) {
        if (!sameOrigin(req)) return false;
        const id = new URL(req.url, "http://localhost").searchParams.get("id");
        if (roomPeerPattern.test(id || "")) return canHost(req);
        return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id || "");
      },
    });
  },
});
peerServer.on("connection", (client) => {
  if (roomPeerPattern.test(client.getId()))
    activeHosts.set(client.getId(), client);
});
peerServer.on("disconnect", (client) => {
  const id = client.getId();
  if (activeHosts.get(id) === client) {
    activeHosts.delete(id);
    guestKeys.delete(keysByPeer.get(id));
    keysByPeer.delete(id);
  }
});
app.use("/signal", peerServer);
app.use(express.static(path.join(__dirname, "dist")));
const port = Number(process.env.PORT || 4174);
server.listen(port, () =>
  console.log("Astra is listening on port " + server.address().port),
);
