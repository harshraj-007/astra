# Astra

Run `npm ci` and `npm start` in this directory. Open [the local atlas](http://localhost:4174). The Node server serves the atlas and the PeerJS signaling endpoint. Set `PORT` to change the listening port.

## Private hosting

Set a fixed code of 12–128 characters in the server environment as `ASTRA_HOST_CODE` or in a private `.astra-host-code` file in this directory. Use a random code distinct from atlas terms and guest keys. The local workspace already has its own generated code. Run `cat .astra-host-code` in this directory to read it. Keep the file outside the public `dist` folder.

Enter the fixed code in **Search the atlas**. The server verifies it and reveals **Host a room** for the current browser. **Lock controls** ends that session. Host access expires after eight hours or a server restart. Share the four-letter guest key with your friend. They can type it in the atlas search in either uppercase or lowercase. Keep the host room open while they join. Keep the fixed host code for yourself.

For separate devices, serve the Node app over HTTPS. Preserve the original Host header and support WebSocket upgrades at `/signal`. Restricted networks may need a separately configured TURN relay.

Chat messages travel on a WebRTC data channel. Astra keeps message content in the open room and clears it on disconnect. The server exchanges signaling information. YouTube processes player requests when participants add a video.

The Chill Area reuses credited NASA photos from the archive. Its optional Nebula flight scene uses a short, silent loop cut from the supplied *Flight through 100 nebulae* video. Scene selection applies to the current browser. Audiowide is bundled under its [Open Font License](dist/fonts/audiowide-OFL.txt).

## Atlas sources

The archive includes images from the NASA Image and Video Library. Each photo links to its source and credits. Constellation names, star patterns, boundaries, and star positions are bundled from [D3-Celestial](https://github.com/ofrohn/d3-celestial) under its [BSD license](dist/data/d3-celestial-LICENSE.txt). The sky map uses these catalog coordinates.

The immersive sky uses the [4K celestial map from NASA Goddard’s Scientific Visualization Studio](https://svs.gsfc.nasa.gov/3895/). It falls back to catalog stars when WebGL is unavailable. The archive and sky transitions use the bundled Anime.js 4.5.0 build. The fonts are served locally under their accompanying Open Font Licenses.

### Relay for restricted networks

If two browsers can reach Astra but cannot connect directly to each other, enable a TURN relay. For [Cloudflare Realtime TURN](https://developers.cloudflare.com/realtime/turn/generate-credentials/), set `ASTRA_TURN_KEY_ID` and `ASTRA_TURN_API_TOKEN` as secret environment variables on the Render web service. Astra issues four-hour browser credentials to an authenticated host or a guest with an active room key. Chat and media still use WebRTC, with TURN relaying encrypted traffic when a direct route fails.
