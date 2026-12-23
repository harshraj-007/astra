// Listening together. Both people hold the same small piece of state: a list,
// which track is on, and where it was at a given moment on a shared clock.
// Either person can change it. The newest change wins, and a tie goes to the host.
import { icon } from "./icons.js";

let library;
function loadPlayer() {
  if (window.YT?.Player) return Promise.resolve();
  return (library ||= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      library = null;
      script.remove();
      reject(new Error("YouTube is unreachable"));
    };
    document.head.append(script);
  }));
}

const clockText = (seconds) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  const minutes = Math.floor(whole / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return minutes > 59
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
};
const line = (value, length) => String(value ?? "").slice(0, length);
function cleanTrack(track) {
  if (!/^[\w-]{11}$/.test(track?.id)) return null;
  return {
    key: line(track.key, 24),
    id: track.id,
    title: line(track.title, 200) || "YouTube track",
    by: line(track.by, 100),
    from: line(track.from, 24),
  };
}

export function createJam({ root, host, seat, myName, share, now, notify }) {
  const me = host ? "host" : "guest";
  let state = { rev: 0, by: me, list: [], at: 0, playing: false, pos: 0, since: 0 };
  let player;
  let ready = false;
  let loading = false;
  let loadedKey = "";
  let commanded = 0;
  let lastSeek = 0;
  let level = 60;
  let ducked = false;
  let dragging = false;
  let ended = false;

  root.innerHTML = `
    <div class="jam-now" data-now hidden>
      <div class="jam-screen"><div data-player></div></div>
      <div class="jam-title"><strong data-title></strong><span data-by></span></div>
      <div class="jam-seek">
        <time data-time>0:00</time>
        <input type="range" min="0" max="1000" value="0" aria-label="Position" data-seek>
        <time data-length>0:00</time>
      </div>
      <div class="jam-keys">
        <button type="button" data-prev aria-label="Previous track" title="Previous">${icon("prev")}</button>
        <button type="button" class="jam-play" data-play aria-label="Play">${icon("play")}</button>
        <button type="button" data-next aria-label="Next track" title="Next">${icon("next")}</button>
        <label class="jam-volume" title="Volume, only for you">${icon("volume")}<input type="range" min="0" max="100" value="60" aria-label="Music volume, only for you" data-volume></label>
      </div>
      <button type="button" class="jam-unblock" data-unblock hidden>Tap to hear the music</button>
    </div>
    <div class="jam-more">
      <form data-find>
        ${icon("search")}
        <input data-query aria-label="Search for a song or paste a YouTube link" placeholder="Song, artist or YouTube link" maxlength="500" autocomplete="off">
        <button aria-label="Search">Find</button>
      </form>
      <p class="jam-note" role="status" data-note>Whatever you play here, you both hear.</p>
      <ul class="jam-list" data-results aria-label="Search results"></ul>
      <h3 data-upnext hidden>Playlist</h3>
      <ol class="jam-list" data-list aria-label="Playlist"></ol>
    </div>`;
  const $ = (key) => root.querySelector(`[data-${key}]`);
  const track = () => state.list[state.at];
  const position = () =>
    Math.max(0, state.playing ? state.pos + (now() - state.since) / 1000 : state.pos);

  function change(edit) {
    const pos = position();
    state = { ...state, list: [...state.list], pos, since: now() };
    edit(state);
    state.rev++;
    state.by = me;
    announce();
    render();
  }
  const announce = () => share({ ...state });
  function receive(next) {
    if (!Number.isSafeInteger(next?.rev) || !Array.isArray(next.list)) return;
    const newer =
      next.rev > state.rev ||
      (next.rev === state.rev && next.by === "host" && state.by !== "host");
    if (!newer) return;
    const before = track()?.key;
    const list = next.list.slice(0, 100).map(cleanTrack).filter(Boolean);
    state = {
      rev: next.rev,
      by: next.by === "host" ? "host" : "guest",
      list,
      at: Math.min(Math.max(0, Math.trunc(next.at) || 0), list.length),
      playing: Boolean(next.playing),
      pos: Math.max(0, Number(next.pos) || 0),
      since: Number(next.since) || now(),
    };
    lastSeek = 0;
    render();
    const on = track();
    if (on && on.key !== before && state.playing) notify(`Now playing: ${on.title}`);
  }

  const start = (draft, index) => {
    draft.at = Math.min(Math.max(0, index), draft.list.length);
    draft.pos = 0;
    draft.playing = draft.at < draft.list.length;
  };
  // Both players report the end of a song. Only move on from the one that ended.
  const finish = (key) => {
    if (track()?.key === key) change((draft) => start(draft, draft.at + 1));
  };
  function add(found) {
    if (state.list.length >= 100) return say("The playlist holds 100 songs.");
    const item = {
      ...found,
      key: Math.random().toString(36).slice(2, 12),
      from: myName(),
    };
    change((draft) => {
      const idle = draft.at >= draft.list.length;
      draft.list.push(item);
      if (idle) start(draft, draft.list.length - 1);
    });
    say(`Added ${item.title}`);
  }
  const say = (text) => ($("note").textContent = text);

  // Player ------------------------------------------------------------------
  function command(action) {
    commanded = Date.now();
    action();
  }
  async function wake() {
    if (loading || ready || ended) return;
    loading = true;
    try {
      await loadPlayer();
    } catch {
      loading = false;
      return say("YouTube didn’t load. Press play to try again.");
    }
    if (ended) return;
    player = new YT.Player($("player"), {
      width: "100%",
      height: "100%",
      playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0, origin: location.origin },
      events: {
        onReady() {
          ready = true;
          applyVolume();
          follow();
        },
        onStateChange({ data }) {
          if (ended) return;
          if (data === 1) $("unblock").hidden = true;
          if (data === 0) return finish(loadedKey);
          // A click on the video itself should reach the other person as well.
          const deliberate =
            Date.now() - commanded > 1800 && !document.hidden && track()?.key === loadedKey;
          if (deliberate && data === 2 && state.playing) {
            if (player.getCurrentTime() < player.getDuration() - 1.5)
              change((draft) => (draft.playing = false));
          } else if (deliberate && data === 1 && !state.playing)
            change((draft) => (draft.playing = true));
          if (data === 1) setTimeout(follow, 400);
        },
        onAutoplayBlocked() {
          $("unblock").hidden = false;
        },
        onError() {
          const key = loadedKey;
          say(`${track()?.title || "That video"} can’t be played outside YouTube. Skipping it.`);
          setTimeout(() => finish(key), 1500);
        },
      },
    });
  }
  // Brings this device's player in line with the shared state.
  function follow() {
    if (!ready || ended) return;
    const on = track();
    if (!on) {
      if (loadedKey) command(() => player.stopVideo());
      loadedKey = "";
      return;
    }
    if (loadedKey !== on.key) {
      loadedKey = on.key;
      lastSeek = Date.now();
      const from = position() < 4 && state.playing ? 0 : position();
      command(() =>
        state.playing
          ? player.loadVideoById(on.id, from)
          : player.cueVideoById(on.id, from),
      );
      return;
    }
    const phase = player.getPlayerState();
    if (phase === 3) return;
    const target = position();
    const gap = Math.abs(player.getCurrentTime() - target);
    const length = player.getDuration();
    if (length && target > length + 3 && host) return finish(on.key);
    if (gap > (state.playing ? 1.2 : 0.4) && Date.now() - lastSeek > 4000 && phase !== 5) {
      lastSeek = Date.now();
      command(() => player.seekTo(Math.min(target, length || target), true));
    }
    if (state.playing && phase !== 1) command(() => player.playVideo());
    else if (!state.playing && phase === 1) command(() => player.pauseVideo());
  }
  function applyVolume() {
    if (ready) player.setVolume(Math.round(level * (ducked ? 0.35 : 1)));
  }

  // Interface ---------------------------------------------------------------
  function row(item, action, extra) {
    const li = document.createElement("li");
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "jam-row";
    const art = new Image();
    art.src = `https://i.ytimg.com/vi/${item.id}/default.jpg`;
    art.alt = "";
    art.loading = "lazy";
    const words = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = item.title;
    const by = document.createElement("small");
    by.textContent = extra;
    words.append(title, by);
    pick.append(art, words);
    pick.onclick = action;
    li.append(pick);
    return li;
  }
  function render() {
    const on = track();
    root.toggleAttribute("data-active", Boolean(on));
    $("now").hidden = !on;
    $("upnext").hidden = !state.list.length;
    $("title").textContent = on?.title || "";
    $("by").textContent = on
      ? [on.by, on.from && `added by ${on.from}`].filter(Boolean).join(", ")
      : "";
    $("play").innerHTML = icon(state.playing ? "pause" : "play");
    $("play").setAttribute("aria-label", state.playing ? "Pause for both" : "Play for both");
    $("prev").disabled = state.at === 0 && position() < 4;
    $("list").replaceChildren(
      ...state.list.map((item, index) => {
        const li = row(
          item,
          () => change((draft) => start(draft, index)),
          item.from ? `Added by ${item.from}` : item.by,
        );
        if (index === state.at) li.setAttribute("aria-current", "true");
        const drop = document.createElement("button");
        drop.type = "button";
        drop.className = "jam-drop";
        drop.innerHTML = icon("close");
        drop.setAttribute("aria-label", `Remove ${item.title}`);
        drop.onclick = () =>
          change((draft) => {
            const spot = draft.list.findIndex(({ key }) => key === item.key);
            if (spot < 0) return;
            draft.list.splice(spot, 1);
            if (spot < draft.at) draft.at--;
            else if (spot === draft.at) start(draft, spot);
          });
        li.append(drop);
        return li;
      }),
    );
    if (on && !player) wake();
    follow();
    tick();
  }
  function tick() {
    if (!track()) return;
    const length = (ready && loadedKey && player.getDuration?.()) || 0;
    const at = length ? Math.min(position(), length) : position();
    $("length").textContent = clockText(length);
    if (dragging) return;
    $("time").textContent = clockText(at);
    const share = length ? at / length : 0;
    $("seek").value = String(share * 1000);
    $("seek").style.setProperty("--fill", share * 100 + "%");
  }

  $("play").onclick = () => {
    if (!player) wake();
    if (ready && state.playing && player.getPlayerState() !== 1) return follow();
    change((draft) => (draft.playing = !draft.playing));
  };
  $("unblock").onclick = () => {
    $("unblock").hidden = true;
    if (ready) command(() => player.playVideo());
  };
  $("next").onclick = () => change((draft) => start(draft, draft.at + 1));
  $("prev").onclick = () =>
    change((draft) => start(draft, position() > 4 ? draft.at : draft.at - 1));
  $("seek").oninput = ({ target }) => {
    dragging = true;
    const length = (ready && player.getDuration()) || 0;
    $("time").textContent = clockText((target.value / 1000) * length);
    target.style.setProperty("--fill", target.value / 10 + "%");
  };
  $("seek").onchange = ({ target }) => {
    dragging = false;
    const length = (ready && player.getDuration()) || 0;
    if (!length) return;
    lastSeek = 0;
    change((draft) => (draft.pos = (target.value / 1000) * length));
  };
  const showVolume = () => $("volume").style.setProperty("--fill", level + "%");
  $("volume").oninput = ({ target }) => {
    level = Number(target.value);
    showVolume();
    applyVolume();
  };
  showVolume();
  let search = 0;
  $("find").onsubmit = async (event) => {
    event.preventDefault();
    const query = $("query").value.trim();
    if (!query) return;
    const turn = ++search;
    say("Searching…");
    try {
      const response = await fetch("/api/atlas/music", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seat, query }),
      });
      if (turn !== search || ended) return;
      if (response.status === 429)
        return say("That’s a lot of searches. Give it a few minutes.");
      if (!response.ok) throw new Error("Search unavailable");
      const tracks = (await response.json()).tracks.map(cleanTrack).filter(Boolean);
      const linked = /^https?:\/\//i.test(query);
      if (!tracks.length)
        return say(
          linked
            ? "That video is private or can’t be played outside YouTube."
            : "Nothing found. Try the artist and the song name.",
        );
      $("query").value = "";
      if (linked) {
        $("results").replaceChildren();
        return add(tracks[0]);
      }
      say("Pick one to add it for both of you.");
      $("results").replaceChildren(
        ...tracks.map((found) =>
          row(
            found,
            () => {
              $("results").replaceChildren();
              add(found);
            },
            found.by,
          ),
        ),
      );
    } catch {
      if (turn === search)
        say("Search is unavailable right now. Pasting a YouTube link may still work.");
    }
  };
  const timers = [setInterval(follow, 2000), setInterval(tick, 500)];

  return {
    receive,
    announce,
    toggle: () => track() && $("play").click(),
    focus: () => $("query").focus({ preventScroll: true }),
    get active() {
      return Boolean(track());
    },
    duck(value) {
      if (ducked === value) return;
      ducked = value;
      applyVolume();
    },
    destroy() {
      ended = true;
      timers.forEach(clearInterval);
      try {
        player?.destroy?.();
      } catch {
        // The frame is already gone.
      }
    },
  };
}
