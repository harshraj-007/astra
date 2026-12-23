// Finds playable YouTube tracks. Uses the official Data API when a key is
// configured and otherwise reads YouTube's public search results page.
const apiKey = process.env.ASTRA_YOUTUBE_API_KEY;
const validId = (id) => typeof id === "string" && /^[\w-]{11}$/.test(id);

function linkedVideo(input) {
  try {
    const url = new URL(input);
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    const id =
      host === "youtu.be"
        ? url.pathname.slice(1)
        : host === "youtube.com"
          ? url.searchParams.get("v") ||
            url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1]
          : "";
    return validId(id) ? id : "";
  } catch {
    return "";
  }
}

const get = (url, headers, patience = 12000) =>
  fetch(url, { headers, signal: AbortSignal.timeout(patience) });

// oEmbed supplies the title and refuses videos that cannot be embedded.
async function describe(id, patience = 6000) {
  const response = await get(
    "https://www.youtube.com/oembed?format=json&url=" +
      encodeURIComponent("https://www.youtube.com/watch?v=" + id),
    undefined,
    patience,
  );
  if ([400, 401, 403, 404].includes(response.status)) return null;
  if (!response.ok) return { id, title: "YouTube track", by: "" };
  const { title, author_name: by } = await response.json();
  return { id, title: String(title).slice(0, 200), by: String(by).slice(0, 100) };
}

const seconds = (text) =>
  typeof text === "string" && /^[\d:]+$/.test(text)
    ? text.split(":").reduce((total, part) => total * 60 + Number(part), 0)
    : 0;
const plain = (text) =>
  text?.simpleText || text?.runs?.map((run) => run.text).join("") || "";

async function searchApi(query) {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: "8",
    q: query,
    key: apiKey,
  });
  const response = await get(url);
  if (!response.ok) throw new Error("YouTube API returned " + response.status);
  return ((await response.json()).items || []).map(({ id, snippet }) => ({
    id: id.videoId,
    title: snippet.title.replace(/&(amp|quot|#39);/g, (_, name) =>
      ({ amp: "&", quot: '"', "#39": "'" })[name],
    ),
    by: snippet.channelTitle,
  }));
}

function collectVideos(node, found) {
  if (!node || typeof node !== "object" || found.length >= 10) return found;
  const video = node.videoRenderer;
  if (video && validId(video.videoId)) {
    // Live streams have no length and no shared position to keep in sync.
    const duration = seconds(plain(video.lengthText));
    if (duration)
      found.push({
        id: video.videoId,
        title: plain(video.title).slice(0, 200),
        by: plain(video.ownerText).slice(0, 100),
        duration,
      });
    return found;
  }
  for (const child of Object.values(node)) collectVideos(child, found);
  return found;
}

async function searchPage(query) {
  const response = await get(
    "https://www.youtube.com/results?" +
      new URLSearchParams({ search_query: query, hl: "en" }),
    { "Accept-Language": "en", Cookie: "SOCS=CAI" },
  );
  if (!response.ok) throw new Error("YouTube returned " + response.status);
  const page = await response.text();
  const start = page.indexOf("{", page.indexOf("var ytInitialData = "));
  const end = page.indexOf("</script>", start);
  if (!page.includes("var ytInitialData = ") || end < 0)
    throw new Error("YouTube search results were unreadable");
  const data = JSON.parse(page.slice(start, page.lastIndexOf("}", end) + 1));
  const videos = collectVideos(data.contents, []);
  const playable = await Promise.all(
    videos.map((video) => describe(video.id, 1500).catch(() => video)),
  );
  return videos.filter((_, index) => playable[index]).slice(0, 8);
}

exports.findTracks = async (query) => {
  const id = linkedVideo(query);
  if (id) {
    const track = await describe(id).catch(() => ({
      id,
      title: "YouTube track",
      by: "",
    }));
    return track ? [track] : [];
  }
  const search = apiKey ? searchApi : searchPage;
  // YouTube occasionally drops a request. A second try usually lands.
  return search(query).catch(() => search(query));
};
