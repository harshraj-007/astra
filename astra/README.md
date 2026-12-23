# Astra

Run `npm ci` and `npm start` in this directory. Open [the local atlas](http://localhost:4174). The Node server serves the atlas and the PeerJS signaling endpoint. Set `PORT` to change the listening port.

## Private hosting

Set a fixed code of 12–128 characters in the server environment as `ASTRA_HOST_CODE` or in a private `.astra-host-code` file in this directory. Use a random code distinct from atlas terms and guest keys. The local workspace already has its own generated code. Run `cat .astra-host-code` in this directory to read it. Keep the file outside the public `dist` folder.

Enter the fixed code in **Search the atlas**. The server verifies it and reveals **Host a room** for the current browser. **Lock controls** ends that session. Host access expires after eight hours. Share the four-letter guest key with your friend. They can type it in the atlas search in either uppercase or lowercase. Keep the fixed host code for yourself.

For separate devices, serve the Node app over HTTPS. Preserve the original Host header and support WebSocket upgrades at `/signal`.

## How a call stays up

`dist/call.js` holds one WebRTC connection per call. Media slots are negotiated once, so switching a camera, microphone or screen on only swaps a track. When the network changes, the same connection is repaired with an ICE restart. The signaling socket reconnects by itself, and a running call does not depend on it.

Rooms are held in memory, and each person holds a signed seat. After a server restart, the seats rebuild the room with the same key. Signatures derive from `ASTRA_HOST_CODE`, so changing the code ends open rooms. A dropped guest keeps their place for 45 seconds. A reloaded tab offers **Return to room**.

Chat, reactions and music state travel on a WebRTC data channel. Astra keeps message content in the open room and clears it on leaving. The server exchanges signaling information.

## Listening together

Search for a song or paste a YouTube link in the Music panel. Both people share one playlist and can play, pause, seek, skip and remove. Each browser plays the video through the YouTube player and follows a shared clock.

Search reads YouTube's public results page. That page can change or refuse a hosting provider. For dependable search, set `ASTRA_YOUTUBE_API_KEY` to a YouTube Data API v3 key as a secret environment variable.

## Atlas sources

The archive includes images from the NASA Image and Video Library. Each photo links to its source and credits. Constellation names, star patterns, boundaries, and star positions are bundled from [D3-Celestial](https://github.com/ofrohn/d3-celestial) under its [BSD license](dist/data/d3-celestial-LICENSE.txt). The sky map uses these catalog coordinates.

The immersive sky uses the [4K celestial map from NASA Goddard’s Scientific Visualization Studio](https://svs.gsfc.nasa.gov/3895/). It falls back to catalog stars when WebGL is unavailable. The archive and sky transitions use the bundled Anime.js 4.5.0 build. The fonts are served locally under their accompanying Open Font Licenses.

### Relay for restricted networks

If two browsers can reach Astra but cannot connect directly to each other, enable a TURN relay. For [Cloudflare Realtime TURN](https://developers.cloudflare.com/realtime/turn/generate-credentials/), set `ASTRA_TURN_KEY_ID` and `ASTRA_TURN_API_TOKEN` as secret environment variables on the Render web service. Astra issues four-hour browser credentials to people holding a seat in a room. Without these variables Astra can only connect people directly, which fails on many mobile, campus and office networks. Chat and media still use WebRTC, with TURN relaying encrypted traffic when a direct route fails.
