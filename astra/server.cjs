const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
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
  for (const counters of [attempts, relayAttempts]) {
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
  if (activeHosts.get(client.getId()) === client)
    activeHosts.delete(client.getId());
});
app.use("/signal", peerServer);
app.use(express.static(path.join(__dirname, "dist")));
const port = Number(process.env.PORT || 4174);
server.listen(port, () =>
  console.log("Astra is listening on port " + server.address().port),
);
