// A two-person WebRTC link that repairs itself.
//
// The host always makes the offers, so the two sides never collide. Every media
// slot is negotiated once, up front: turning a camera on or off only swaps the
// track. A network change triggers an ICE restart on the same connection, and
// signaling can drop and return without touching a call that is already running.

const slots = ["mic", "cam", "screen", "sound"];
const kinds = { mic: "audio", cam: "video", screen: "video", sound: "audio" };
// Direct routes only. Strict networks also need the relay set by ASTRA_TURN_*.
const fallbackIce = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];
const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

export function createLink({ seat, host, on }) {
  const client = randomId();
  const tracks = { mic: null, cam: null, screen: null, sound: null };
  let socket;
  let joined = false;
  let ended = false;
  let retries = 0;
  let reconnectTimer;
  let lastPong = 0;

  let pc;
  let pcId;
  let channel;
  let transceivers = [];
  let peerClient;
  let offerCount = 0;
  let early = [];
  let work = Promise.resolve();
  let repairTimer;
  let repairs = 0;
  let everLive = false;
  let blockedTimer;
  let relay = false;
  let state = "waiting";
  let outbox = [];
  let lastLoss;

  function setState(next) {
    if (next === state || ended) return;
    state = next;
    clearTimeout(blockedTimer);
    // Repairs carry on in the background. This only tells people what is wrong.
    if (next === "connecting" || next === "reconnecting")
      blockedTimer = setTimeout(() => setState("blocked"), 25000);
    on.state?.(next);
  }
  const live = () => pc?.connectionState === "connected";

  // Signaling -------------------------------------------------------------
  function signal(data) {
    if (joined && socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ t: "signal", data }));
  }
  function connect() {
    clearTimeout(reconnectTimer);
    if (ended || (socket && socket.readyState <= WebSocket.OPEN)) return;
    const current = new WebSocket(
      location.origin.replace(/^http/, "ws") + "/signal",
    );
    socket = current;
    joined = false;
    lastPong = Date.now();
    current.onopen = () =>
      current.send(JSON.stringify({ t: "join", seat, client }));
    current.onmessage = ({ data }) => {
      if (socket !== current || ended) return;
      lastPong = Date.now();
      receive(JSON.parse(data));
    };
    current.onclose = () => {
      if (socket !== current || ended) return;
      joined = false;
      socket = null;
      on.signal?.(false);
      const delay = Math.min(8000, 600 * 2 ** retries++) + Math.random() * 400;
      reconnectTimer = setTimeout(connect, delay);
    };
  }
  function receive(packet) {
    if (packet.t === "joined") {
      joined = true;
      retries = 0;
      on.signal?.(true, packet.code);
      if (packet.peer) meet(packet.peer);
      else if (!live()) setState(everLive ? "away" : "waiting");
    } else if (packet.t === "peer") meet(packet.client);
    else if (packet.t === "signal")
      work = work.then(() => negotiate(packet.data)).catch(console.warn);
    else if (packet.t === "away") {
      if (!live()) setState("away");
    } else if (packet.t === "left") {
      dropPeer();
      everLive = false;
      setState("waiting");
      on.left?.();
    } else if (["full", "gone", "replaced"].includes(packet.t)) {
      const reason = packet.t;
      close();
      on.closed?.(reason);
    }
  }
  function meet(id) {
    const returning = peerClient === id;
    peerClient = id;
    if (returning && live()) return;
    if (!returning || (!live() && state !== "blocked")) setState(everLive ? "reconnecting" : "connecting");
    if (host) {
      work = work
        .then(() => (returning && pc ? offer(true) : build()))
        .catch(console.warn);
      scheduleRepair(10000);
    } else scheduleRepair(12000);
  }
  const wake = () => {
    if (document.visibilityState === "hidden") return;
    if (!socket) {
      retries = 0;
      connect();
    } else if (pc && !live()) scheduleRepair(500);
  };
  // Keeps the room alive, and notices sockets that died without closing.
  const heartbeat = setInterval(() => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (Date.now() - lastPong > 150000) {
      const stale = socket;
      stale.close();
      stale.onclose?.();
      return;
    }
    socket.send('{"t":"ping"}');
  }, 15000);

  // Peer connection ---------------------------------------------------------
  async function iceConfig() {
    try {
      const response = await fetch("/api/atlas/ice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seat }),
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 200) {
        const { iceServers } = await response.json();
        if (iceServers?.length) {
          relay = iceServers.some((server) =>
            [server.urls].flat().some((url) => /^turns?:/.test(url)),
          );
          return { iceServers };
        }
      }
    } catch {
      // Fall through to the public servers.
    }
    relay = false;
    return { iceServers: fallbackIce };
  }
  function dropPeer() {
    clearTimeout(repairTimer);
    const old = pc;
    pc = channel = null;
    transceivers = [];
    early = [];
    peerClient = null;
    lastLoss = null;
    old?.close();
  }
  function open(config, id) {
    const old = pc;
    const current = new RTCPeerConnection(config);
    pc = current;
    pcId = id;
    channel = null;
    transceivers = [];
    early = [];
    old?.close();
    current.onicecandidate = ({ candidate }) => {
      if (candidate && pc === current) signal({ id, candidate });
    };
    current.ondatachannel = (event) => attach(event.channel);
    current.onconnectionstatechange = () => {
      if (pc !== current || ended) return;
      const now = current.connectionState;
      if (now === "connected") {
        clearTimeout(repairTimer);
        repairs = 0;
        everLive = true;
        setState("live");
      } else if (now === "disconnected") {
        // Often heals by itself within a moment.
        scheduleRepair(2500);
      } else if (now === "failed") {
        if (everLive && state !== "blocked") setState("reconnecting");
        scheduleRepair(0);
      }
    };
    return current;
  }
  function attach(next) {
    channel = next;
    next.onopen = () => {
      if (channel !== next) return;
      on.open?.();
      for (const packet of outbox.splice(0)) next.send(packet);
    };
    next.onmessage = ({ data }) => {
      if (channel !== next || typeof data !== "string") return;
      let packet;
      try {
        packet = JSON.parse(data);
      } catch {
        return;
      }
      if (packet && typeof packet === "object") on.data?.(packet);
    };
    if (next.readyState === "open") next.onopen();
  }
  async function equip() {
    await Promise.all(
      slots.map((slot, i) =>
        transceivers[i]?.sender.replaceTrack(tracks[slot]).catch(console.warn),
      ),
    );
    on.tracks?.(
      Object.fromEntries(
        slots.map((slot, i) => [slot, transceivers[i]?.receiver.track || null]),
      ),
    );
  }
  async function build() {
    const config = await iceConfig();
    if (ended || !peerClient) return;
    const current = open(config, randomId());
    transceivers = slots.map((slot) =>
      current.addTransceiver(kinds[slot], { direction: "sendrecv" }),
    );
    attach(current.createDataChannel("astra"));
    await equip();
    await offer(false);
  }
  async function offer(iceRestart) {
    const current = pc;
    if (!current || current.signalingState === "closed") return;
    if (iceRestart) {
      const config = await iceConfig();
      if (pc !== current) return;
      current.setConfiguration(config);
    }
    await current.setLocalDescription(
      await current.createOffer({ iceRestart }),
    );
    signal({
      id: pcId,
      offer: current.localDescription.sdp,
      count: ++offerCount,
    });
  }
  async function negotiate(data) {
    if (ended || !data) return;
    if (data.repair) {
      if (host && !live()) await repair();
      return;
    }
    if (data.offer && !host) {
      if (data.id !== pcId || !pc) {
        const config = await iceConfig();
        if (ended) return;
        open(config, data.id);
      }
      await pc.setRemoteDescription({ type: "offer", sdp: data.offer });
      if (!transceivers.length) {
        transceivers = pc.getTransceivers().slice(0, slots.length);
        for (const item of transceivers) item.direction = "sendrecv";
        await equip();
      }
      await pc.setLocalDescription();
      signal({ id: pcId, answer: pc.localDescription.sdp, count: data.count });
      await flushEarly();
    } else if (data.answer && host) {
      if (data.id !== pcId || data.count !== offerCount) return;
      if (pc?.signalingState !== "have-local-offer") return;
      await pc.setRemoteDescription({ type: "answer", sdp: data.answer });
      await flushEarly();
      tune();
    } else if (data.candidate) {
      if (data.id !== pcId || !pc?.remoteDescription) {
        if (early.length < 200) early.push(data);
      } else await pc.addIceCandidate(data.candidate).catch(() => {});
    }
  }
  async function flushEarly() {
    for (const data of early.splice(0))
      if (data.id === pcId)
        await pc.addIceCandidate(data.candidate).catch(() => {});
  }
  function scheduleRepair(delay) {
    clearTimeout(repairTimer);
    repairTimer = setTimeout(() => {
      if (ended || live()) return;
      if (everLive && state === "live") setState("reconnecting");
      if (joined && peerClient) {
        if (host) work = work.then(repair).catch(console.warn);
        else signal({ repair: true });
      } else if (!socket) connect();
      scheduleRepair(8000);
    }, delay);
  }
  let lastRepair = 0;
  async function repair() {
    // Both sides notice a failure at once. One attempt is enough.
    if (ended || live() || Date.now() - lastRepair < 3000) return;
    lastRepair = Date.now();
    if (!pc || pc.signalingState === "closed" || ++repairs % 4 === 0)
      await build();
    else await offer(true);
  }
  function tune() {
    for (const [slot, maxBitrate] of [
      ["cam", 1_700_000],
      ["screen", 3_000_000],
    ]) {
      const sender = transceivers[slots.indexOf(slot)]?.sender;
      const settings = sender?.getParameters();
      if (!settings?.encodings?.length) continue;
      settings.encodings[0].maxBitrate = maxBitrate;
      sender.setParameters(settings).catch(() => {});
    }
  }

  async function quality() {
    if (!live()) return null;
    const report = await pc.getStats();
    let rtt = 0;
    let lost = 0;
    let received = 0;
    let relayed = false;
    report.forEach((item) => {
      if (item.type === "transport" && item.selectedCandidatePairId) {
        const pair = report.get(item.selectedCandidatePairId);
        rtt = (pair?.currentRoundTripTime || 0) * 1000;
        relayed =
          report.get(pair?.localCandidateId)?.candidateType === "relay";
      } else if (item.type === "inbound-rtp") {
        lost += item.packetsLost || 0;
        received += item.packetsReceived || 0;
      }
    });
    const since = lastLoss || { lost, received };
    lastLoss = { lost, received };
    const arrived = received - since.received;
    const missed = Math.max(0, lost - since.lost);
    const loss = arrived + missed ? missed / (arrived + missed) : 0;
    const bars = loss > 0.08 || rtt > 450 ? 1 : loss > 0.02 || rtt > 200 ? 2 : 3;
    return { rtt: Math.round(rtt), loss, relayed, bars };
  }

  function close(goodbye) {
    if (ended) return;
    if (goodbye && socket?.readyState === WebSocket.OPEN)
      socket.send('{"t":"leave"}');
    ended = true;
    clearTimeout(blockedTimer);
    clearInterval(heartbeat);
    clearTimeout(reconnectTimer);
    removeEventListener("online", wake);
    document.removeEventListener("visibilitychange", wake);
    dropPeer();
    socket?.close();
  }

  addEventListener("online", wake);
  document.addEventListener("visibilitychange", wake);
  connect();

  return {
    get state() {
      return state;
    },
    get relay() {
      return relay;
    },
    send(packet, keep = true) {
      const text = JSON.stringify(packet);
      if (channel?.readyState === "open") channel.send(text);
      else if (keep && everLive && outbox.length < 100) outbox.push(text);
    },
    setTrack(slot, track) {
      tracks[slot] = track;
      transceivers[slots.indexOf(slot)]?.sender
        .replaceTrack(track)
        .catch(console.warn);
    },
    quality,
    close,
  };
}
