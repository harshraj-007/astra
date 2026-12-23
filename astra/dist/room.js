import { createLink } from "./call.js";
import { icon } from "./icons.js";
import { createJam } from "./jam.js";
import { scenes, sky } from "./nebula.js";

const sheet = document.createElement("link");
sheet.rel = "stylesheet";
sheet.href = "room.css";
const styled = new Promise((resolve) => {
  sheet.onload = sheet.onerror = resolve;
});
document.head.append(sheet);

const reactions = ["❤️", "😂", "😮", "🔥", "👏", "✨"];
const remember = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    return null;
  }
};
const keep = (value) => {
  try {
    if (value) sessionStorage.setItem("astra-seat", JSON.stringify(value));
    else sessionStorage.removeItem("astra-seat");
  } catch {
    // Returning after a reload is a convenience.
  }
};

let open = false;

// Resolves when the person leaves. "locked" means host access has expired.
export async function openRoom(seat) {
  if (open) return;
  open = true;
  try {
    const host = !seat || Boolean(seat.host);
    if (!seat) {
      const response = await fetch("/api/atlas/room", { method: "POST" });
      if (response.status === 404) return "locked";
      if (!response.ok) throw new Error("Room unavailable");
      seat = { ...(await response.json()), host: true };
    }
    await styled;
    await new Promise((resolve) => runRoom(seat, host, resolve));
  } finally {
    open = false;
  }
}

function runRoom({ seat, code }, host, done) {
  const dialog = document.createElement("dialog");
  dialog.className = "room";
  dialog.dataset.phase = "lobby";
  dialog.setAttribute("aria-label", "Astra room");
  const control = (key, glyph, label, extra = "") =>
    `<button type="button" class="key" data-${key} aria-label="${label}" title="${label}" ${extra}>${icon(glyph)}</button>`;
  const tile = (who, label) => `
    <figure class="tile" data-tile="${who}">
      <div class="star" aria-hidden="true"><i></i><i></i></div>
      <video data-video="${who}" muted autoplay playsinline aria-label="${label}"></video>
      <figcaption><span data-name="${who}"></span><span class="tile-muted" data-muted="${who}" title="Microphone off" hidden>${icon("micOff")}</span></figcaption>
      <span class="tile-hand" data-hand="${who}" hidden>✋</span>
    </figure>`;
  dialog.innerHTML = `
    <header class="bar">
      <div class="bar-side">
        <span class="room-mark">${document.querySelector(".brand-mark").outerHTML.replaceAll("beam", "room-beam").replaceAll('class="room-beam', 'class="beam')}</span>
        <div class="pulse" data-pulse hidden>
          <span class="bars" data-bars="3" aria-hidden="true"><i></i><i></i><i></i></span>
          <span data-clock>0:00</span>
          <span data-link role="status"></span>
        </div>
      </div>
      <div class="bar-side">
        <button type="button" class="room-key" data-copy title="Copy the room key">${icon("copy")}<span data-code></span></button>
        ${control("scene", "sky", "Change the sky", 'aria-expanded="false"')}
        ${control("layout", "layout", "Change layout")}
        ${control("pip", "pip", "Picture in picture", "hidden")}
        ${control("full", "full", "Full screen")}
      </div>
    </header>
    <main class="stage" data-stage>
      ${tile("screen", "Shared screen")}
      ${tile("friend", "Your friend")}
      ${tile("you", "You")}
      <section class="invite" data-invite hidden>
        <p data-invite-text role="status"></p>
        ${host ? '<button type="button" class="invite-key" data-copy-big aria-label="Copy the room key"></button><small data-copy-hint>They type it into the atlas search.</small>' : ""}
      </section>
      <section class="lobby" data-lobby>
        <h1>${host ? "Your sky is ready" : "You found the room"}</h1>
        <label class="field">Your name<input data-myname maxlength="24" autocomplete="nickname" placeholder="What should they call you?"></label>
        <div class="field-row">
          <label class="field">Microphone<select data-pick="mic"></select></label>
          <label class="field">Camera<select data-pick="cam"></select></label>
        </div>
        <div class="lobby-go">
          <button type="button" class="go" data-enter>Enter the room</button>
          <button type="button" class="quiet" data-back>Not now</button>
        </div>
      </section>
    </main>
    <aside class="panel panel-music" data-panel="music" aria-label="Music" hidden></aside>
    <aside class="panel panel-chat" data-panel="chat" aria-label="Chat" hidden>
      <div class="chat-log" role="log" aria-live="polite" data-log>
        <p class="chat-empty">Messages go straight to your friend and vanish when you leave.</p>
      </div>
      <p class="typing" data-typing></p>
      <form class="chat-form" data-chatform>
        <input data-chatinput aria-label="Message" placeholder="Say something" maxlength="2000" autocomplete="off">
        <button aria-label="Send">${icon("send")}</button>
      </form>
    </aside>
    <div class="popover" data-popover="react" hidden>
      ${reactions.map((face, i) => `<button type="button" data-face="${face}" title="Press ${i + 1}">${face}</button>`).join("")}
      <button type="button" class="popover-hand" data-raise aria-pressed="false" title="Raise hand (H)" aria-label="Raise hand">✋</button>
    </div>
    <div class="popover popover-scene" data-popover="scene" hidden>
      <p>You both see the sky you pick.</p>
      <button type="button" data-sky="drift" style="--a:#ff96ac;--b:#8048ee;--c:#2470c4">Drift</button>
      ${Object.entries(scenes)
        .map(
          ([key, { name, ui }]) =>
            `<button type="button" data-sky="${key}" style="${["a", "b", "c"].map((v, i) => `--${v}:rgb(${ui[i].join(" ")})`).join(";")}">${name}</button>`,
        )
        .join("")}
    </div>
    <div class="popover popover-tune" data-popover="tune" hidden>
      <label class="field">Microphone<select data-pick="mic"></select></label>
      <label class="field">Camera<select data-pick="cam"></select></label>
      <label class="field" data-speakers hidden>Speaker<select data-pick="speaker"></select></label>
      <label class="field">Friend’s volume<input type="range" min="0" max="100" value="100" data-voicevolume></label>
      <label class="switch"><input type="checkbox" data-noise checked> Reduce background noise</label>
      <label class="switch"><input type="checkbox" data-mirror checked> Mirror my camera</label>
      <label class="switch"><input type="checkbox" data-duck checked> Lower music while someone talks</label>
      <p class="shortcuts"><kbd>M</kbd> mic <kbd>V</kbd> camera <kbd>S</kbd> screen <kbd>H</kbd> hand <kbd>J</kbd> music <kbd>C</kbd> chat <kbd>F</kbd> full screen. Hold <kbd>space</kbd> to talk while muted.</p>
    </div>
    <nav class="dock" aria-label="Call controls">
      ${control("mic", "micOff", "Turn microphone on", 'aria-pressed="false"')}
      ${control("cam", "camOff", "Turn camera on", 'aria-pressed="false"')}
      ${control("screen", "screen", "Share your screen", 'aria-pressed="false" data-incall')}
      <span class="dock-gap" data-incall></span>
      ${control("react", "react", "React", 'aria-expanded="false" data-incall')}
      ${control("music", "music", "Music", 'aria-expanded="false" data-incall')}
      ${control("chat", "chat", "Chat", 'aria-expanded="false" data-incall')}
      ${control("tune", "tune", "Settings", 'aria-expanded="false" data-incall')}
      <span class="dock-gap" data-incall></span>
      <button type="button" class="key key-leave" data-leave aria-label="Leave the room" title="Leave" data-incall>${icon("leave")}</button>
    </nav>
    <div class="toasts" data-toasts role="status"></div>
    <section class="ending" data-ending hidden><h2 data-endtitle></h2><button type="button" class="go" data-back>Back to the atlas</button></section>
    <button type="button" class="go unblock" data-unblock hidden>Tap to hear your friend</button>
    <audio data-voice autoplay></audio>`;
  document.body.append(dialog);
  sky.mount(dialog);
  dialog.showModal();

  const $ = (key) => dialog.querySelector(`[data-${key}]`);
  const all = (selector) => dialog.querySelectorAll(selector);
  const stage = $("stage");
  const voice = $("voice");
  const videos = Object.fromEntries(
    ["you", "friend", "screen"].map((who) => [who, dialog.querySelector(`[data-video="${who}"]`)]),
  );
  const tiles = Object.fromEntries(
    ["you", "friend", "screen"].map((who) => [who, dialog.querySelector(`[data-tile="${who}"]`)]),
  );

  let link;
  let jam;
  let finished = false;
  let entered = false;
  let liveSince = 0;
  let layout = remember("astra-layout") === "focus" ? "focus" : "together";
  let swapped = false;
  let name = remember("astra-name") || "";
  let unread = 0;
  let clockOffset = 0;
  let bestTrip = Infinity;
  let wakeLock;
  const local = { mic: null, cam: null, screen: null, sound: null };
  const mine = { mic: false, cam: false, screen: false, hand: false };
  let friend = null;
  let remote = {};
  let link_state = "waiting";
  const choice = {
    mic: remember("astra-mic") || "",
    cam: remember("astra-cam") || "",
    speaker: remember("astra-speaker") || "",
  };
  const now = () => Date.now() + clockOffset;
  const friendName = () => friend?.name || "Friend";

  // Notices -------------------------------------------------------------
  function toast(text, action) {
    const note = document.createElement(action ? "button" : "p");
    note.className = "toast";
    note.textContent = text;
    if (action) note.onclick = () => (note.remove(), action());
    $("toasts").append(note);
    while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
    setTimeout(() => note.remove(), 4800);
  }

  // Stage -----------------------------------------------------------------
  function show(video, track) {
    const current = video.srcObject?.getVideoTracks()[0];
    if (current === (track || undefined)) return;
    video.srcObject = track ? new MediaStream([track]) : null;
    if (track) video.play().catch(() => {});
  }
  function render() {
    const present = Boolean(friend);
    const sharing = mine.screen || (present && friend.screen);
    show(videos.you, mine.cam ? local.cam : null);
    show(videos.friend, present && friend.cam ? remote.cam : null);
    show(videos.screen, mine.screen ? local.screen : present && friend.screen ? remote.screen : null);
    tiles.you.toggleAttribute("data-video", mine.cam);
    tiles.friend.toggleAttribute("data-video", Boolean(present && friend.cam));
    tiles.screen.toggleAttribute("data-video", sharing);
    tiles.friend.hidden = !entered || !present;
    tiles.screen.hidden = !sharing;
    stage.dataset.layout = sharing ? "screen" : present ? layout : "solo";
    stage.toggleAttribute("data-swapped", swapped);
    stage.toggleAttribute("data-binary", present && !mine.cam && !friend.cam && !sharing);
    $("invite").hidden = !entered || present;
    const label = (who, text, muted, hand) => {
      dialog.querySelector(`[data-name="${who}"]`).textContent = text;
      dialog.querySelector(`[data-muted="${who}"]`).hidden = !muted;
      dialog.querySelector(`[data-hand="${who}"]`).hidden = !hand;
    };
    label("you", entered && name ? `${name} (you)` : "You", !mine.mic, mine.hand);
    label("friend", friendName(), present && !friend.mic, present && friend.hand);
    label("screen", mine.screen ? "Your screen" : `${friendName()}’s screen`, false, false);
    for (const [key, on, off, glyphOn, glyphOff] of [
      ["mic", "Mute", "Unmute", "mic", "micOff"],
      ["cam", "Turn camera off", "Turn camera on", "cam", "camOff"],
      ["screen", "Stop sharing", "Share your screen", "screen", "screen"],
    ]) {
      const button = $(key);
      if (button.getAttribute("aria-pressed") !== String(mine[key]) || !button.dataset.drawn) {
        button.innerHTML = icon(mine[key] ? glyphOn : glyphOff);
        button.dataset.drawn = "yes";
      }
      button.setAttribute("aria-pressed", String(mine[key]));
      const words = `${mine[key] ? on : off} (${{ mic: "M", cam: "V", screen: "S" }[key]})`;
      button.setAttribute("aria-label", words);
      button.title = words;
    }
    $("raise").setAttribute("aria-pressed", String(mine.hand));
    $("pip").hidden = !(document.pictureInPictureEnabled && (sharing || (present && friend.cam)));
    $("layout").hidden = !present || sharing;
    dialog.toggleAttribute("data-mirror", $("mirror").checked);
  }
  const tellFriend = () => link?.send({ k: "me", name, ...mine }, false);
  function update() {
    render();
    tellFriend();
  }

  // Devices -----------------------------------------------------------------
  const constraints = {
    mic: () => ({
      audio: {
        deviceId: choice.mic ? { ideal: choice.mic } : undefined,
        echoCancellation: true,
        autoGainControl: true,
        noiseSuppression: $("noise").checked,
      },
    }),
    cam: () => ({
      video: {
        deviceId: choice.cam ? { ideal: choice.cam } : undefined,
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    }),
  };
  function useTrack(slot, track) {
    const old = local[slot];
    local[slot] = track;
    if (old && old !== track) {
      old.onended = null;
      old.stop();
    }
    link?.setTrack(slot, track);
    if (track)
      track.onended = () => {
        if (local[slot] !== track) return;
        useTrack(slot, null);
        if (slot === "screen") useTrack("sound", null);
        if (slot in mine) mine[slot] = false;
        if (slot !== "screen" && slot !== "sound")
          toast(slot === "mic" ? "Your microphone disconnected." : "Your camera disconnected.");
        update();
      };
    if (slot === "mic") listen("you", track);
  }
  const problem = (error, what) =>
    toast(
      error.name === "NotAllowedError"
        ? `Allow ${what} access in your browser’s address bar, then try again.`
        : error.name === "NotFoundError"
          ? `No ${what} found on this device.`
          : `Your ${what} is unavailable. Another app may be using it.`,
    );
  async function capture(slot) {
    const stream = await navigator.mediaDevices.getUserMedia(constraints[slot]());
    const track = stream.getTracks()[0];
    if (finished) return track.stop();
    useTrack(slot, track);
    listDevices();
  }
  const busy = new Set();
  async function guard(key, action) {
    if (busy.has(key)) return;
    busy.add(key);
    try {
      await action();
    } finally {
      busy.delete(key);
      if (!finished) update();
    }
  }
  // Muting keeps the microphone open so unmuting is instant.
  const setMic = (on) =>
    guard("mic", async () => {
      try {
        if (on && !local.mic) await capture("mic");
        if (local.mic) local.mic.enabled = on;
        mine.mic = on && Boolean(local.mic);
      } catch (error) {
        problem(error, "microphone");
      }
    });
  const setCam = (on) =>
    guard("cam", async () => {
      try {
        if (on) await capture("cam");
        else useTrack("cam", null);
        mine.cam = on && Boolean(local.cam);
      } catch (error) {
        problem(error, "camera");
      }
    });
  const setScreen = (on) =>
    guard("screen", async () => {
      if (!on) {
        useTrack("screen", null);
        useTrack("sound", null);
        mine.screen = false;
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: true,
        });
        const [video] = stream.getVideoTracks();
        if (finished) return stream.getTracks().forEach((track) => track.stop());
        video.contentHint = "detail";
        useTrack("screen", video);
        useTrack("sound", stream.getAudioTracks()[0] || null);
        mine.screen = true;
      } catch (error) {
        if (error.name !== "NotAllowedError") problem(error, "screen");
      }
    });
  async function listDevices() {
    const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []);
    for (const select of all("[data-pick]")) {
      const slot = select.dataset.pick;
      const kind = { mic: "audioinput", cam: "videoinput", speaker: "audiooutput" }[slot];
      const options = (devices || [])
        .filter((device) => device.kind === kind && device.deviceId)
        .map((device, i) => new Option(device.label || `Device ${i + 1}`, device.deviceId));
      if (!options.length) options.push(new Option("Default", ""));
      select.replaceChildren(...options);
      const current = local[slot]?.getSettings?.().deviceId || choice[slot];
      if (options.some((option) => option.value === current)) select.value = current;
      if (slot === "speaker")
        $("speakers").hidden = !voice.setSinkId || options[0].value === "";
    }
  }
  for (const select of all("[data-pick]"))
    select.onchange = async () => {
      const slot = select.dataset.pick;
      choice[slot] = select.value;
      remember("astra-" + slot, select.value);
      if (slot === "speaker") voice.setSinkId(select.value).catch(() => toast("That speaker is unavailable."));
      else if (local[slot])
        await guard(slot, async () => {
          try {
            await capture(slot);
            if (slot === "mic") local.mic.enabled = mine.mic;
          } catch (error) {
            problem(error, slot === "mic" ? "microphone" : "camera");
          }
        });
      else await listDevices();
    };
  navigator.mediaDevices?.addEventListener("devicechange", listDevices);

  // Voices --------------------------------------------------------------------
  // Each person's voice lights their star, and the two together stir the sky.
  let audio;
  const ears = {};
  function listen(who, track) {
    ears[who]?.source.disconnect();
    delete ears[who];
    if (!track) return;
    audio ||= new AudioContext();
    audio.resume().catch(() => {});
    const source = audio.createMediaStreamSource(new MediaStream([track]));
    const meter = audio.createAnalyser();
    meter.fftSize = 512;
    source.connect(meter);
    ears[who] = { source, meter, data: new Uint8Array(512), level: 0, heard: 0 };
  }
  const hearing = setInterval(() => {
    let loudest = 0;
    for (const who of ["you", "friend"]) {
      const ear = ears[who];
      let level = 0;
      if (ear && (who === "you" ? mine.mic : friend?.mic)) {
        ear.meter.getByteTimeDomainData(ear.data);
        let sum = 0;
        for (const value of ear.data) sum += (value - 128) ** 2;
        level = Math.min(1, Math.max(0, Math.sqrt(sum / ear.data.length) / 26 - 0.05));
        ear.level = level > ear.level ? level : ear.level * 0.86;
        if (ear.level > 0.1) ear.heard = Date.now();
        level = ear.level;
      }
      tiles[who].style.setProperty("--level", level.toFixed(2));
      tiles[who].toggleAttribute("data-speaking", level > 0.1);
      loudest = Math.max(loudest, level);
    }
    sky.setEnergy(loudest * 0.7);
    const talking = Object.values(ears).some((ear) => Date.now() - ear.heard < 900);
    jam?.duck($("duck").checked && talking && Boolean(friend));
  }, 70);
  function hearFriend() {
    const tracks = [remote.mic, remote.sound].filter(Boolean);
    voice.srcObject = tracks.length ? new MediaStream(tracks) : null;
    if (!tracks.length) return;
    voice.play().then(
      () => ($("unblock").hidden = true),
      (error) => {
        if (error.name === "NotAllowedError") $("unblock").hidden = false;
      },
    );
    if (choice.speaker) voice.setSinkId?.(choice.speaker).catch(() => {});
    listen("friend", remote.mic);
  }
  $("unblock").onclick = () => {
    $("unblock").hidden = true;
    audio?.resume();
    voice.play().catch(() => {});
  };
  $("voicevolume").oninput = ({ target }) => {
    voice.volume = target.value / 100;
    target.style.setProperty("--fill", target.value + "%");
  };

  // Panels and popovers ---------------------------------------------------------
  const compact = matchMedia("(max-width: 860px)");
  const panels = { music: dialog.querySelector('[data-panel="music"]'), chat: dialog.querySelector('[data-panel="chat"]') };
  function setPanel(key, shown = !panels[key].hasAttribute("data-open")) {
    if (shown && compact.matches)
      for (const other in panels) if (other !== key) setPanel(other, false);
    panels[key].toggleAttribute("data-open", shown);
    // Music keeps its player on screen while something is on.
    panels[key].hidden = !shown && !(key === "music" && jam?.active);
    dialog.toggleAttribute("data-" + key + "-open", shown);
    $(key).setAttribute("aria-expanded", String(shown));
    if (key === "chat" && shown) {
      unread = 0;
      $("chat").removeAttribute("data-count");
      $("log").scrollTop = $("log").scrollHeight;
    }
    if (shown && !compact.matches) {
      if (key === "chat") $("chatinput").focus({ preventScroll: true });
      else jam?.focus();
    }
  }
  function setPopover(key) {
    for (const popover of all("[data-popover]")) {
      const shown = popover.dataset.popover === key && popover.hidden;
      popover.hidden = !shown;
      $(popover.dataset.popover).setAttribute("aria-expanded", String(shown));
    }
  }
  for (const key of ["react", "scene", "tune"]) $(key).onclick = () => setPopover(key);
  $("music").onclick = () => setPanel("music");
  $("chat").onclick = () => setPanel("chat");
  dialog.addEventListener("pointerdown", ({ target }) => {
    if (!target.closest("[data-popover], [aria-expanded]")) setPopover();
  });

  // Chat ----------------------------------------------------------------------
  function linkify(target, text) {
    for (const part of text.split(/(https?:\/\/[^\s<>"]+)/g)) {
      if (/^https?:\/\//.test(part)) {
        const anchor = document.createElement("a");
        anchor.href = part;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.textContent = part;
        target.append(anchor);
      } else target.append(part);
    }
  }
  function message(who, text) {
    dialog.querySelector(".chat-empty")?.remove();
    const log = $("log");
    const line = document.createElement("p");
    line.className = "line";
    line.dataset.from = who;
    if (log.lastElementChild?.dataset.from === who) line.dataset.again = "";
    linkify(line, text);
    const time = document.createElement("time");
    time.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    line.append(time);
    log.append(line);
    log.scrollTop = log.scrollHeight;
  }
  let typedAt = 0;
  $("chatinput").oninput = () => {
    if (Date.now() - typedAt < 1500) return;
    typedAt = Date.now();
    link?.send({ k: "typing" }, false);
  };
  $("chatform").onsubmit = (event) => {
    event.preventDefault();
    const text = $("chatinput").value.trim();
    if (!text) return;
    if (!friend) return toast("Your friend isn’t here yet.");
    link.send({ k: "chat", text });
    message("you", text);
    $("chatinput").value = "";
    typedAt = 0;
  };
  let typingTimer;
  function typing(on) {
    clearTimeout(typingTimer);
    $("typing").textContent = on ? `${friendName()} is typing…` : "";
    if (on) typingTimer = setTimeout(() => typing(false), 2600);
  }

  // Reactions -------------------------------------------------------------------
  function burst(face, who) {
    const box = tiles[who].getBoundingClientRect();
    for (let i = 0; i < 6; i++) {
      const spark = document.createElement("span");
      spark.className = "spark";
      spark.textContent = face;
      spark.style.cssText = `left:${box.left + box.width * (0.3 + Math.random() * 0.4)}px;top:${box.top + box.height * 0.72}px;--sway:${(Math.random() * 130 - 65).toFixed()}px;--size:${(1.3 + Math.random() * 1.7).toFixed(2)}rem;animation-delay:${i * 90}ms`;
      spark.onanimationend = () => spark.remove();
      dialog.append(spark);
    }
  }
  function react(face) {
    burst(face, "you");
    link?.send({ k: "react", face }, false);
  }
  for (const button of all("[data-face]")) button.onclick = () => react(button.dataset.face);
  function raise() {
    mine.hand = !mine.hand;
    update();
  }
  $("raise").onclick = raise;

  // Sky ---------------------------------------------------------------------------
  let skyChoice = "drift";
  function setSky(key) {
    skyChoice = key;
    sky.setScene(key);
    for (const button of all("[data-sky]"))
      button.setAttribute("aria-pressed", String(button.dataset.sky === key));
  }
  setSky("drift");
  for (const button of all("[data-sky]"))
    button.onclick = () => {
      setSky(button.dataset.sky);
      link?.send({ k: "sky", key: skyChoice });
    };

  // Top bar -------------------------------------------------------------------------
  $("code").textContent = code;
  if (host) $("copy-big").innerHTML = [...code].map((letter) => `<span>${letter}</span>`).join("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast("Key copied");
    } catch {
      toast(`Your key is ${code}`);
    }
  };
  $("copy").onclick = copy;
  if (host) $("copy-big").onclick = copy;
  $("layout").onclick = () => {
    layout = layout === "focus" ? "together" : "focus";
    remember("astra-layout", layout);
    render();
  };
  tiles.you.onclick = () => {
    if (stage.dataset.layout === "focus") swapped = !swapped;
    render();
  };
  tiles.friend.onclick = () => {
    if (stage.dataset.layout === "focus" && swapped) swapped = false;
    render();
  };
  $("pip").onclick = async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await (mine.screen || friend?.screen ? videos.screen : videos.friend).requestPictureInPicture();
    } catch {
      toast("Picture in picture is unavailable right now.");
    }
  };
  const fullscreen = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen?.().catch(() => {});
  if (!document.documentElement.requestFullscreen) $("full").hidden = true;
  $("full").onclick = fullscreen;
  $("mirror").onchange = render;
  $("noise").onchange = () => {
    local.mic?.applyConstraints(constraints.mic().audio).catch(() => {});
  };
  if (!navigator.mediaDevices?.getDisplayMedia) $("screen").hidden = true;

  const ticker = setInterval(async () => {
    if (!liveSince) return;
    const seconds = Math.floor((Date.now() - liveSince) / 1000);
    const pad = (value) => String(value).padStart(2, "0");
    $("clock").textContent =
      (seconds >= 3600 ? Math.floor(seconds / 3600) + ":" + pad(Math.floor(seconds / 60) % 60) : Math.floor(seconds / 60)) + ":" + pad(seconds % 60);
    if (seconds % 3) return;
    const quality = await link?.quality().catch(() => null);
    if (finished) return;
    dialog.querySelector(".bars").dataset.bars = quality?.bars || 0;
    $("pulse").title = quality
      ? `${quality.rtt} ms round trip${quality.relayed ? ", through a relay" : ", direct"}`
      : "Reconnecting";
    if (link_state === "live") $("link").textContent = quality?.bars === 1 ? "Weak connection" : "";
  }, 1000);

  // Connection ------------------------------------------------------------------------
  function connected(state) {
    const before = link_state;
    link_state = state;
    const words = {
      waiting: "",
      connecting: "Connecting…",
      blocked: "Blocked",
      live: "",
      reconnecting: "Reconnecting…",
      away: `Holding ${friendName()}’s spot…`,
    };
    $("link").textContent = words[state];
    const met = state === "connecting" || state === "blocked";
    $("invite-text").textContent =
      state === "blocked"
        ? link?.relay
          ? "You found each other, but the call can’t get through. Still trying."
          : "You found each other, but these networks block a direct call. Try the same Wi-Fi. Still trying."
        : state === "connecting"
          ? `Found ${host ? "your friend" : "your host"}. Connecting the call…`
          : host
            ? "Your sky is open. Send your friend this key."
            : "Your host isn’t here yet. You’ll connect as soon as they are.";
    if (host) $("copy-big").hidden = $("copy-hint").hidden = met;
    $("pulse").hidden = state === "waiting";
    dialog.dataset.link = state;
    const liveBefore = liveSince;
    if (state === "live") liveSince ||= Date.now();
    // No timer or signal bars until a call has really started.
    $("clock").hidden = dialog.querySelector(".bars").hidden = !liveSince;
    if (state === "live") {
      if (liveBefore && ["reconnecting", "away", "blocked"].includes(before)) toast("Reconnected");
    }
  }
  function friendLeft() {
    if (friend) toast(`${friendName()} left. The key still works.`);
    friend = null;
    remote = {};
    liveSince = 0;
    bestTrip = Infinity;
    typing(false);
    listen("friend", null);
    voice.srcObject = null;
    render();
  }
  function syncClock() {
    if (!host && link) link.send({ k: "tick", at: Date.now() }, false);
  }
  const clockSync = setInterval(syncClock, 20000);
  function receive(packet) {
    if (packet.k === "me") {
      const arrived = !friend;
      friend = {
        name: String(packet.name || "").slice(0, 24),
        mic: Boolean(packet.mic),
        cam: Boolean(packet.cam),
        screen: Boolean(packet.screen),
        hand: Boolean(packet.hand),
      };
      if (arrived) toast(`${friendName()} is here`);
      render();
    } else if (packet.k === "chat" && typeof packet.text === "string") {
      const text = packet.text.slice(0, 2000);
      typing(false);
      message("friend", text);
      if (!panels.chat.hasAttribute("data-open")) {
        $("chat").dataset.count = String(++unread);
        toast(`${friendName()}: ${text.slice(0, 90)}`, () => setPanel("chat", true));
      }
    } else if (packet.k === "typing") typing(true);
    else if (packet.k === "react" && reactions.includes(packet.face)) burst(packet.face, "friend");
    else if (packet.k === "sky") {
      if (packet.key === "drift" || Object.hasOwn(scenes, packet.key)) setSky(packet.key);
    } else if (packet.k === "jam") jam.receive(packet.state);
    else if (packet.k === "tick" && host) link.send({ k: "tock", at: packet.at, host: Date.now() }, false);
    else if (packet.k === "tock" && !host) {
      const trip = Date.now() - packet.at;
      if (trip < 0 || !Number.isFinite(packet.host) || trip > bestTrip * 1.5 + 20) return;
      bestTrip = Math.min(bestTrip, trip);
      clockOffset = packet.host - (packet.at + trip / 2);
    }
  }
  function begin() {
    if (entered) return;
    name = $("myname").value.trim().slice(0, 24);
    remember("astra-name", name);
    entered = true;
    dialog.dataset.phase = "room";
    $("lobby").hidden = true;
    keep({ seat, code, host });
    audio?.resume();
    jam = createJam({
      root: panels.music,
      host,
      seat,
      now,
      myName: () => name || (host ? "Host" : "Guest"),
      notify: toast,
      share: (state) => {
        link?.send({ k: "jam", state }, false);
        panels.music.hidden = !panels.music.hasAttribute("data-open") && !state.list[state.at];
      },
    });
    const { receive: receiveJam } = jam;
    jam.receive = (state) => {
      receiveJam(state);
      panels.music.hidden = !panels.music.hasAttribute("data-open") && !jam.active;
    };
    connected("waiting");
    link = createLink({
      seat,
      host,
      on: {
        state: connected,
        tracks(next) {
          remote = next;
          for (const who of ["friend", "screen"]) videos[who].srcObject = null;
          hearFriend();
          render();
        },
        open() {
          tellFriend();
          syncClock();
          setTimeout(syncClock, 700);
          setTimeout(syncClock, 1800);
          jam.announce();
          if (host || skyChoice !== "drift") link.send({ k: "sky", key: skyChoice });
        },
        data: receive,
        left() {
          if (host) friendLeft();
          else finish("The host closed the room");
        },
        closed: (reason) =>
          finish(
            {
              full: "Two people are already in this room",
              gone: "This room has ended",
              replaced: "You opened this room in another tab",
            }[reason],
          ),
      },
    });
    for (const slot in local) link.setTrack(slot, local[slot]);
    keepAwake();
    render();
  }
  async function keepAwake() {
    if (finished || !entered || document.hidden) return;
    wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
  }
  document.addEventListener("visibilitychange", keepAwake);

  // Keyboard ------------------------------------------------------------------------------
  let talking = false;
  function keydown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.target.closest?.("input, select, textarea")) return;
    const key = event.key.toLowerCase();
    if (key === " ") {
      if (event.target.closest?.("button")) return;
      event.preventDefault();
      if (!mine.mic && local.mic) {
        talking = true;
        setMic(true);
      }
      return;
    }
    const actions = {
      m: () => setMic(!mine.mic),
      v: () => setCam(!mine.cam),
      f: fullscreen,
      ...(entered && {
        s: () => !$("screen").hidden && setScreen(!mine.screen),
        c: () => setPanel("chat"),
        j: () => setPanel("music"),
        h: raise,
        ...Object.fromEntries(reactions.map((face, i) => [String(i + 1), () => react(face)])),
      }),
    };
    if (!actions[key]) return;
    event.preventDefault();
    actions[key]();
  }
  function keyup(event) {
    if (event.key !== " " || !talking) return;
    talking = false;
    setMic(false);
  }
  dialog.addEventListener("keydown", keydown);
  dialog.addEventListener("keyup", keyup);
  // Escape closes what is open. It never drops the call.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (dialog.querySelector("[data-popover]:not([hidden])")) setPopover();
    else for (const key in panels) if (panels[key].hasAttribute("data-open")) setPanel(key, false);
  });

  // Leaving --------------------------------------------------------------------------------
  const confirmClose = (event) => {
    if (friend) event.preventDefault();
  };
  addEventListener("beforeunload", confirmClose);
  function stop(goodbye) {
    if (finished) return;
    finished = true;
    link?.close(goodbye);
    jam?.destroy();
    for (const slot in local) {
      if (local[slot]) local[slot].onended = null;
      local[slot]?.stop();
    }
    [hearing, ticker, clockSync].forEach(clearInterval);
    audio?.close();
    wakeLock?.release().catch(() => {});
    document.removeEventListener("visibilitychange", keepAwake);
    navigator.mediaDevices?.removeEventListener("devicechange", listDevices);
    removeEventListener("beforeunload", confirmClose);
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    voice.srcObject = null;
    sky.setEnergy(0);
    keep(null);
  }
  function finish(title) {
    stop(false);
    dialog.dataset.phase = "ended";
    $("endtitle").textContent = title;
    $("ending").hidden = false;
    $("ending").querySelector("button").focus();
  }
  function goBack() {
    stop(true);
    sky.setScene("drift");
    sky.mount(document.body);
    dialog.close();
    dialog.remove();
    done();
  }
  $("leave").onclick = goBack;
  for (const button of all("[data-back]")) button.onclick = goBack;
  $("enter").onclick = begin;
  $("myname").value = name;
  $("myname").onkeydown = ({ key }) => key === "Enter" && begin();
  $("mic").onclick = () => setMic(!mine.mic);
  $("cam").onclick = () => setCam(!mine.cam);
  $("screen").onclick = () => setScreen(!mine.screen);
  render();
  listDevices();
  $("myname").focus();
}
