(() => {
  const sheet = document.createElement("link");
  Object.assign(sheet, { rel: "stylesheet", href: "room.css" });
  document.head.append(sheet);
  let active,
    starting = false,
    peerLibrary,
    youtubeLibrary;
  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(
          new Error("Service unavailable. Check your connection and retry."),
        );
      };
      document.head.append(script);
    });
  }
  function youtube() {
    if (window.YT?.Player) return Promise.resolve();
    return (youtubeLibrary ||= new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = resolve;
      loadScript("https://www.youtube.com/iframe_api").catch((error) => {
        youtubeLibrary = null;
        reject(error);
      });
    }));
  }
  const validTrack = (id) => typeof id === "string" && /^[\w-]{11}$/.test(id);
  function trackId(input) {
    if (validTrack(input)) return input;
    try {
      const url = new URL(input);
      const host = url.hostname.replace(/^(www\.|m\.)/, "");
      const id =
        host === "youtu.be"
          ? url.pathname.slice(1)
          : host === "youtube.com"
            ? url.searchParams.get("v") ||
              url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1]
            : "";
      return validTrack(id) ? id : "";
    } catch {
      return "";
    }
  }
  window.openRoom = async (input, resolvedPeerId) => {
    if (active || starting) return;
    const host = !input;
    if (host) {
      starting = true;
      try {
        const access = await fetch("/api/atlas/access", { cache: "no-store" });
        if (access.status !== 204) return false;
      } catch {
        return false;
      } finally {
        starting = false;
      }
    }
    let code = host ? "" : String(input).trim().toUpperCase();
    if (!host && !/^(?:[A-Z]{4}|ASTRA-[0-9A-F]{12})$/.test(code)) return;
    const peerId = host
      ? "astra-observatory-astra-" +
        Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("")
      : resolvedPeerId || "astra-observatory-" + code.toLowerCase();
    if (!/^astra-observatory-astra-[0-9a-f]{12}$/.test(peerId)) return;
    const dialog = document.createElement("dialog");
    dialog.className = "astra-room";
    dialog.setAttribute("aria-labelledby", "ar-title");
    dialog.innerHTML = `
      <div class="ar-shell">
        <header class="ar-top">
          <div class="ar-brand"><span aria-hidden="true">✳</span> Astra</div>
          <div class="ar-top-actions">
            <button type="button" data-sidebar-toggle aria-controls="ar-sidebar" aria-expanded="true" hidden>Hide sidebar</button>
            <button type="button" data-leave>Return to atlas</button>
          </div>
        </header>
        <div class="ar-heading">
          <h1 id="ar-title">Waiting room</h1>
          <p data-status role="status">Connecting…</p>
          <button type="button" data-retry hidden>Retry connection</button>
        </div>
        <div class="ar-grid">
          <section class="ar-call" aria-label="Call">
            <div class="ar-stage">
              <div class="ar-empty" data-empty>
                <p data-stage-note>Camera off</p>
              </div>
              <video data-other aria-label="Your friend’s stream" autoplay playsinline hidden></video>
              <video data-self aria-label="Your preview" autoplay muted playsinline hidden></video>
            </div>
            <div class="ar-controls ar-devices">
              <button type="button" data-mic aria-pressed="false">Mic off</button>
              <button type="button" data-cam aria-pressed="false">Camera off</button>
              <button type="button" data-screen aria-pressed="false" hidden>Share screen</button>
              <button type="button" data-resume-media hidden>Play incoming media</button>
              <button type="button" class="ar-primary" data-enter disabled>Enter room</button>
            </div>
          </section>
          <aside id="ar-sidebar" aria-label="Room sidebar" data-sidebar>
            <nav class="ar-tabs" aria-label="Room sidebar views" data-panels hidden>
              <button type="button" data-show-chat aria-controls="ar-chat" aria-pressed="false">Chat</button>
              <button type="button" data-show-music aria-controls="ar-music" aria-pressed="false">Music</button>
              <button type="button" data-show-invite aria-controls="ar-invite" aria-pressed="true">Invite</button>
            </nav>
            <div class="ar-side">
              <section id="ar-invite" aria-label="Invite" data-invite>
                <h2>Room key</h2>
                <div class="ar-key"><code>${code || "…"}</code><button type="button" data-copy disabled>Copy key</button></div>
                <p>Enter this key in the atlas search to join.</p>
              </section>
              <section id="ar-chat" aria-label="Chat" data-chat hidden>
                <div class="ar-messages" role="log" aria-live="polite"></div>
                <p class="ar-ephemeral">Messages disappear when the session ends.</p>
                <form data-message><input aria-label="Message" maxlength="2000" placeholder="Message your friend…" required autocomplete="off"><button>Send</button></form>
              </section>
              <section id="ar-music" aria-label="Music" data-jam hidden>
                <form data-add><input aria-label="YouTube link" placeholder="Paste a YouTube link" maxlength="500" required><button>Add</button></form>
                <ol data-queue aria-label="Music queue"></ol>
                <div data-player></div>
                <div class="ar-controls"><button type="button" data-play hidden>Play music</button><button type="button" data-skip hidden>Skip</button></div>
                <label data-volume hidden>Volume <input type="range" min="0" max="100" value="50"></label>
                <p data-musicstatus role="status"></p>
              </section>
            </div>
          </aside>
        </div>
      </div>`;
    document.body.append(dialog);
    dialog.showModal();
    const $ = (key) => dialog.querySelector("[data-" + key + "]");
    const status = (s) => ($("status").textContent = s);
    const sidebarPanels = [
      ["show-chat", "chat"],
      ["show-music", "jam"],
      ["show-invite", "invite"],
    ];
    for (const [tab, panel] of sidebarPanels) {
      $(tab).onclick = () => showPanel(panel);
    }
    function showPanel(activePanel) {
      for (const [tab, panel] of sidebarPanels) {
        const selected = panel === activePanel;
        $(tab).setAttribute("aria-pressed", String(selected));
        $(panel).hidden = !selected;
      }
    }
    function setSidebar(open) {
      $("sidebar").hidden = !open;
      dialog.classList.toggle("ar-sidebar-closed", !open);
      $("sidebar-toggle").setAttribute("aria-expanded", String(open));
      $("sidebar-toggle").textContent = open ? "Hide sidebar" : "Show sidebar";
    }
    const stackedSidebar = matchMedia("(max-width: 740px)");
    $("sidebar-toggle").onclick = () => {
      const open = $("sidebar").hidden;
      setSidebar(open);
      if (open && stackedSidebar.matches) {
        $("sidebar").scrollIntoView({ block: "nearest" });
      }
    };

    let peer,
      conn,
      outgoing,
      incoming,
      entered = false,
      friendReady = false,
      ended = false,
      admitted = false;
    let connecting = false,
      relayAvailable = false;
    let mic,
      cam,
      screen,
      queue = [],
      player,
      playerReady = false,
      loading = false,
      current = "",
      playing = false,
      offset = 0;
    const selfVideo = $("self");
    const remoteVideo = $("other");
    const stage = dialog.querySelector(".ar-stage");
    let outgoingTracks = [];
    let remoteEnabled = false;
    let remoteRevision = 0;
    let mediaRevision = 0;
    let remoteSource;
    const send = (packet) => {
      if (conn?.open) conn.send(packet);
    };
    function cleanup() {
      if (ended) return;
      ended = true;
      clearInterval(syncTimer);
      [mic, cam, screen].forEach((t) => t?.stop());
      player?.destroy?.();
      peer?.destroy();
      dialog.close();
      dialog.remove();
      active = null;
      window.removeEventListener("pagehide", cleanup);
    }
    active = cleanup;
    const syncTimer = setInterval(() => {
      if (host && playerReady && friendReady && queue.length) broadcastMusic();
    }, 4500);
    window.addEventListener("pagehide", cleanup);
    $("leave").onclick = cleanup;
    dialog.oncancel = (event) => {
      event.preventDefault();
      cleanup();
    };
    $("copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        $("copy").textContent = "Copied";
      } catch {
        status("Select the room key and copy it.");
      }
    };
    function renderStage() {
      for (const video of [selfVideo, remoteVideo]) {
        const track = video.srcObject?.getVideoTracks()[0];
        const ready =
          track?.readyState === "live" &&
          !track.muted &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          !video.paused &&
          (video === selfVideo || remoteEnabled);
        video.toggleAttribute("data-ready", Boolean(ready));
      }
      const remoteReady = remoteVideo.hasAttribute("data-ready");
      const selfReady = selfVideo.hasAttribute("data-ready");
      stage.toggleAttribute("data-remote-ready", remoteReady);
      $("empty").hidden = remoteReady || selfReady;
      const awaitingVideo = cam || screen || (remoteEnabled && remoteSource);
      $("stage-note").textContent = awaitingVideo
        ? "Waiting for video…"
        : entered && friendReady
          ? "Video is off"
          : entered
            ? "Waiting for your friend"
            : "Camera off";
    }
    for (const video of [selfVideo, remoteVideo]) {
      for (const event of ["loadeddata", "playing", "pause", "emptied"]) {
        video.addEventListener(event, renderStage);
      }
    }

    function showStream(video, stream, source) {
      video.removeAttribute("data-ready");
      video.srcObject = stream;
      video.hidden = !stream;
      if (source) video.dataset.source = source;
      else delete video.dataset.source;
      renderStage();
      if (!stream) return;
      const refresh = () => {
        if (video.srcObject === stream) renderStage();
      };
      stream.addEventListener("removetrack", refresh);
      for (const track of stream.getVideoTracks()) {
        for (const event of ["mute", "unmute", "ended"])
          track.addEventListener(event, refresh);
      }
    }

    function playIncomingMedia() {
      const stream = remoteVideo.srcObject;
      if (!stream) return;
      remoteVideo.play().then(
        () => {
          if (remoteVideo.srcObject === stream) $("resume-media").hidden = true;
        },
        () => {
          if (remoteVideo.srcObject === stream)
            $("resume-media").hidden = false;
        },
      );
    }
    $("resume-media").onclick = playIncomingMedia;

    function publishMedia(tracks, source) {
      if (!entered || !friendReady || !conn?.open) return;
      if (
        tracks.length === outgoingTracks.length &&
        tracks.every((track, index) => track === outgoingTracks[index])
      )
        return;
      const revision = ++mediaRevision;
      outgoing?.close();
      outgoingTracks = tracks;
      outgoing = tracks.length
        ? peer.call(conn.peer, new MediaStream(tracks), {
            metadata: { source, revision },
          })
        : null;
      send({ kind: "visual", on: Boolean(source), source, revision });
    }

    function refreshMedia() {
      const video = screen || cam;
      const source = screen ? "screen" : cam ? "camera" : null;
      if (selfVideo.srcObject?.getVideoTracks()[0] !== (video || undefined)) {
        showStream(selfVideo, video ? new MediaStream([video]) : null, source);
        if (video) selfVideo.play().catch(renderStage);
      }
      publishMedia([mic, video].filter(Boolean), source);
      renderStage();
      for (const [key, t, on, off] of [
        ["mic", mic, "Mic on", "Mic off"],
        ["cam", cam, "Camera on", "Camera off"],
        ["screen", screen, "Stop sharing", "Share screen"],
      ]) {
        $(key).textContent = t ? on : off;
        $(key).setAttribute("aria-pressed", String(!!t));
      }
    }
    for (const key of ["mic", "cam", "screen"])
      $(key).onclick = async () => {
        $(key).disabled = true;
        try {
          let t = { mic, cam, screen }[key];
          if (t) {
            t.stop();
            t = null;
          } else {
            const media =
              key === "screen"
                ? await navigator.mediaDevices.getDisplayMedia({ video: true })
                : await navigator.mediaDevices.getUserMedia(
                    key === "mic" ? { audio: true } : { video: true },
                  );
            t = media.getTracks()[0];
            if (ended) {
              t.stop();
              return;
            }
            t.onended = () => {
              if (key === "screen") screen = null;
              else if (key === "mic") mic = null;
              else cam = null;
              refreshMedia();
            };
          }
          if (key === "mic") mic = t;
          else if (key === "cam") cam = t;
          else screen = t;
          refreshMedia();
        } catch {
          status(
            "Device access was unavailable. You can stay here with devices off.",
          );
        } finally {
          $(key).disabled = false;
        }
      };
    function roomStatus() {
      $("retry").hidden = true;
      renderStage();
      status(
        entered
          ? friendReady
            ? "Both participants are here."
            : "Waiting for your friend to enter."
          : host
            ? "Share your key and check your devices."
            : "Room found. Check your devices before entering.",
      );
    }
    $("enter").onclick = () => {
      entered = true;
      dialog.classList.add("ar-entered");
      dialog.querySelector("h1").textContent = "Observing room";
      $("enter").hidden = true;
      for (const key of ["panels", "screen", "sidebar-toggle"])
        $(key).hidden = false;
      showPanel("chat");
      setSidebar(!stackedSidebar.matches);
      send({ kind: "ready" });
      refreshMedia();
      roomStatus();
      if (host) broadcastMusic();
    };
    function message(who, body) {
      const line = document.createElement("p"),
        author = document.createElement("strong");
      author.textContent = who + "  ";
      line.append(author, body.slice(0, 2000));
      const log = dialog.querySelector(".ar-messages");
      log.append(line);
      log.scrollTop = log.scrollHeight;
    }
    $("message").onsubmit = (e) => {
      e.preventDefault();
      const field = e.target.elements[0],
        value = field.value.trim();
      if (!friendReady || !conn?.open) {
        status("Your friend must enter before you can send a message.");
        return;
      }
      if (value) {
        send({ kind: "chat", text: value });
        message("You", value);
        field.value = "";
      }
    };
    function broadcastMusic() {
      if (host && entered && friendReady)
        send({
          kind: "music",
          queue,
          playing,
          time: playerReady ? player.getCurrentTime() || 0 : offset,
        });
    }
    function next() {
      queue.shift();
      current = "";
      offset = 0;
      playing = !!queue.length;
      renderMusic();
      broadcastMusic();
    }
    async function renderMusic() {
      const list = $("queue");
      list.replaceChildren(
        ...queue.map((id, i) => {
          const li = document.createElement("li");
          li.textContent = (i ? "Queued" : "On deck") + " · " + id;
          return li;
        }),
      );
      $("play").hidden = !queue.length;
      $("skip").hidden = !host || !queue.length;
      $("volume").hidden = !queue.length;
      $("play").textContent = host && playing ? "Pause" : "Play music";
      if (!queue.length) {
        if (playerReady) player.stopVideo();
        current = "";
        return;
      }
      if (!playerReady) {
        if (loading) return;
        loading = true;
        try {
          await youtube();
          if (ended) return;
          player = new YT.Player($("player"), {
            width: "100%",
            height: 200,
            playerVars: { playsinline: 1, controls: 1 },
            events: {
              onReady: () => {
                playerReady = true;
                player.setVolume(50);
                renderMusic();
              },
              onStateChange: (e) => {
                if (!host || !queue.length) return;
                if (e.data === 0) next();
                else if (e.data === 1 || e.data === 2) {
                  playing = e.data === 1;
                  $("play").textContent = playing ? "Pause" : "Play music";
                  broadcastMusic();
                }
              },
              onAutoplayBlocked: () => {
                $("musicstatus").textContent =
                  "Press Play music to listen on this device.";
              },
              onError: () => {
                $("musicstatus").textContent =
                  "This video cannot play here. The host can skip it.";
              },
            },
          });
        } catch {
          loading = false;
          $("musicstatus").textContent =
            "YouTube could not load. Press Play music to retry.";
        }
        return;
      }
      if (current !== queue[0]) {
        current = queue[0];
        if (playing) player.loadVideoById(current, offset);
        else player.cueVideoById(current, offset);
      } else if (!host) {
        if (Math.abs(player.getCurrentTime() - offset) > 2)
          player.seekTo(offset, true);
        if (playing) player.playVideo();
        else player.pauseVideo();
      }
    }
    function appendTrack(id) {
      if (queue.length >= 50) {
        $("musicstatus").textContent = "The queue holds 50 tracks.";
        return;
      }
      queue.push(id);
      if (queue.length === 1) {
        playing = true;
        offset = 0;
      }
      renderMusic();
      broadcastMusic();
    }
    $("add").onsubmit = (e) => {
      e.preventDefault();
      const field = e.target.elements[0],
        id = trackId(field.value.trim());
      if (!id) {
        $("musicstatus").textContent = "Use a YouTube video link or video ID.";
        return;
      }
      if (host) appendTrack(id);
      else if (conn?.open && friendReady) send({ kind: "track", id });
      else {
        status("Wait for your host to enter.");
        return;
      }
      field.value = "";
      $("musicstatus").textContent = "";
    };
    $("skip").onclick = next;
    $("volume").oninput = (e) => player?.setVolume?.(Number(e.target.value));
    $("play").onclick = () => {
      if (!playerReady) {
        renderMusic();
        return;
      }
      if (host && player.getPlayerState() === 1) player.pauseVideo();
      else player.playVideo();
    };
    function retryMessage(message) {
      status(message);
      $("retry").hidden = false;
      if (!entered && (!host || !peer?.open)) $("enter").disabled = true;
    }

    function directJoinMessage() {
      return relayAvailable
        ? "The room was found, but the call connection failed. Retry the connection."
        : "The room was found, but the direct connection failed. Retry or try another network.";
    }

    function bind(channel) {
      if (!channel) {
        retryMessage("Could not start joining the room. Retry the connection.");
        return;
      }
      conn = channel;
      function failJoin() {
        if (ended || conn !== channel || channel.open) return;
        conn = null;
        admitted = false;
        channel.close();
        if (host) {
          roomStatus();
          status(
            "Your friend could not connect. They can retry with the same key.",
          );
        } else retryMessage(directJoinMessage());
      }
      const timeout = setTimeout(failJoin, 25000);
      channel.on("open", () => {
        clearTimeout(timeout);
        if (host) {
          send({ kind: "welcome" });
          if (entered) send({ kind: "ready" });
        }
      });
      channel.on("data", (p) => {
        if (!p || typeof p !== "object") return;
        if (!host && p.kind === "full") {
          retryMessage(
            "This room already has two friends. Retry once a spot opens.",
          );
          return;
        }
        if (!host && p.kind === "welcome") {
          admitted = true;
          $("enter").disabled = false;
          $("copy").disabled = false;
          roomStatus();
          if (entered) send({ kind: "ready" });
        }
        if (p.kind === "ready" && (host || admitted)) {
          friendReady = true;
          roomStatus();
          refreshMedia();
          if (host) broadcastMusic();
        }
        if (!entered || !friendReady) return;
        if (p.kind === "chat" && typeof p.text === "string")
          message("Friend", p.text);
        if (host && p.kind === "track" && validTrack(p.id)) appendTrack(p.id);
        if (
          !host &&
          p.kind === "music" &&
          Array.isArray(p.queue) &&
          p.queue.length <= 50 &&
          p.queue.every(validTrack)
        ) {
          queue = p.queue;
          playing = !!p.playing;
          offset = Number.isFinite(p.time) ? Math.max(0, p.time) : 0;
          renderMusic();
        }
        if (p.kind === "visual") {
          if (Number.isSafeInteger(p.revision)) {
            if (p.revision < remoteRevision) return;
            remoteRevision = p.revision;
          }
          remoteEnabled = Boolean(p.on);
          if (p.source === "camera" || p.source === "screen")
            remoteSource = p.source;
          else if (!p.on) remoteSource = null;
          renderStage();
        }
      });
      channel.on("close", () => {
        clearTimeout(timeout);
        if (ended || conn !== channel) return;
        conn = null;
        friendReady = false;
        incoming?.close();
        outgoing?.close();
        outgoing = null;
        outgoingTracks = [];
        remoteRevision = 0;
        remoteEnabled = false;
        remoteSource = null;
        $("resume-media").hidden = true;
        showStream(remoteVideo, null);
        dialog.querySelector(".ar-messages").replaceChildren();
        if (host) {
          roomStatus();
          status("Your friend left. This room key is still open.");
        } else if (admitted) {
          cleanup();
        } else if (!$("status").textContent.includes("already"))
          retryMessage(
            "The room connection closed. Keep the host tab open and retry.",
          );
      });
      channel.on("error", () => {
        clearTimeout(timeout);
        if (!channel.open) failJoin();
        else status("The room connection was interrupted.");
      });
    }

    async function registerInvite(instance) {
      try {
        const response = await fetch("/api/atlas/invite", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ peerId }),
        });
        if (!response.ok) throw new Error("Invite unavailable");
        const invite = await response.json();
        if (!/^[A-Z]{4}$/.test(invite.code)) throw new Error("Invalid key");
        if (ended || peer !== instance || !instance.open) return;
        code = invite.code;
        dialog.querySelector(".ar-key code").textContent = code;
        $("enter").disabled = false;
        $("copy").disabled = false;
        roomStatus();
      } catch {
        if (!ended && peer === instance)
          retryMessage("Could not get a room key. Retry the connection.");
      }
    }
    const dialHost = () => bind(peer.connect(peerId, { reliable: true }));
    async function loadIceConfig() {
      try {
        const response = await fetch("/api/atlas/ice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ peerId }),
          signal: AbortSignal.timeout(7000),
        });
        if (response.status !== 200) return;
        const { iceServers } = await response.json();
        if (Array.isArray(iceServers) && iceServers.length)
          return { iceServers };
      } catch {
        // If the relay is unavailable, let PeerJS try its default ICE servers.
      }
    }

    $("retry").onclick = () => {
      $("retry").hidden = true;
      status("Reconnecting…");
      if (peer?.open && !peer.disconnected) {
        if (host) registerInvite(peer);
        else if (conn?.open) roomStatus();
        else {
          const previous = conn;
          conn = null;
          previous?.close();
          dialHost();
        }
        return;
      }
      if (peer?.disconnected && !peer.destroyed) {
        peer.reconnect();
        return;
      }
      startPeer();
    };

    async function startPeer() {
      if (ended || connecting) return;
      connecting = true;
      try {
        if (!window.Peer)
          await (peerLibrary ||= loadScript("peerjs.min.js").catch((e) => {
            peerLibrary = null;
            throw e;
          }));
        if (ended) return;
        const config = await loadIceConfig();
        relayAvailable = Boolean(config);
        if (ended) return;
        const options = {
          host: location.hostname,
          path: "/signal",
          secure: location.protocol === "https:",
          port: Number(
            location.port || (location.protocol === "https:" ? 443 : 80),
          ),
          ...(config && { config }),
        };
        const previous = peer;
        peer = null;
        previous?.destroy();
        const instance = host ? new Peer(peerId, options) : new Peer(options);
        peer = instance;
        setTimeout(() => {
          if (
            !ended &&
            peer === instance &&
            !instance.open &&
            $("retry").hidden
          ) {
            retryMessage(
              "The room server hasn’t responded. Retry the connection.",
            );
          }
        }, 15000);
        instance.on("open", () => {
          if (peer !== instance || ended) return;
          if (host) {
            registerInvite(instance);
          } else if (!conn) dialHost();
        });
        instance.on("connection", (channel) => {
          if (ended || peer !== instance) {
            channel.close();
            return;
          }
          if (host && conn && !conn.open && conn.peer === channel.peer) {
            const previous = conn;
            conn = null;
            previous.close();
          }
          if (!host || conn) {
            channel.on("open", () => {
              channel.send({ kind: "full" });
              setTimeout(() => channel.close(), 400);
            });
            return;
          }
          bind(channel);
        });
        instance.on("call", (call) => {
          if (
            ended ||
            peer !== instance ||
            !entered ||
            !conn?.open ||
            call.peer !== conn.peer
          ) {
            call.close();
            return;
          }
          const { source, revision } = call.metadata || {};
          if (Number.isSafeInteger(revision)) {
            if (revision < remoteRevision) {
              call.close();
              return;
            }
            remoteRevision = revision;
          }
          incoming?.close();
          incoming = call;
          call.on("stream", (stream) => {
            if (
              ended ||
              incoming !== call ||
              (revision && revision < remoteRevision)
            )
              return;
            remoteSource =
              source === "camera" || source === "screen" ? source : null;
            remoteEnabled = stream.getVideoTracks().length > 0;
            $("resume-media").hidden = true;
            showStream(remoteVideo, stream, remoteSource);
            playIncomingMedia();
          });
          call.on("close", () => {
            if (incoming !== call) return;
            $("resume-media").hidden = true;
            showStream(remoteVideo, null);
          });
          call.answer();
        });
        instance.on("error", (error) => {
          if (ended || peer !== instance) return;
          if (error.type === "peer-unavailable") {
            const channel = conn;
            if (!channel?.open) {
              conn = null;
              channel?.close();
            }
            retryMessage(
              "Room unavailable. Check the key and keep the host tab open.",
            );
          } else if (error.type === "webrtc") {
            if (!conn?.open) retryMessage(directJoinMessage());
            else status("The call media connection was interrupted.");
          } else {
            if (!instance.open) $("copy").disabled = true;
            retryMessage(
              "Lost contact with the room server. Retry the connection.",
            );
          }
        });
        instance.on("disconnected", () => {
          if (ended || peer !== instance) return;
          if (host) {
            $("copy").disabled = true;
            $("enter").disabled = true;
            dialog.querySelector(".ar-key code").textContent = "…";
          }
          retryMessage(
            "Lost contact with the room server. Retry the connection.",
          );
        });
      } catch {
        retryMessage(
          "The room service could not load. Check your connection and retry.",
        );
      } finally {
        connecting = false;
      }
    }
    await startPeer();
  };
})();
