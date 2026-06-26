const { setCors } = require("../../../lib/pw");

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") return res.status(200).end();

  const { url, videoKey } = req.query;
  if (!url) {
    return res.status(400).send("Missing url parameter");
  }

  try {
    const response = await fetch(url);
    if (!response.ok) {
      return res.status(response.status).send(`Failed to fetch upstream playlist: ${response.status}`);
    }

    const playlistText = await response.text();
    const lines = playlistText.split(/\r?\n/);
    const rewrittenLines = [];

    const urlObj = new URL(url);
    const baseDirUrl = url.substring(0, url.lastIndexOf("/") + 1);

    function appendQueryParams(targetUrl) {
      const targetObj = new URL(targetUrl);
      for (const [key, value] of urlObj.searchParams.entries()) {
        if (!targetObj.searchParams.has(key)) {
          targetObj.searchParams.set(key, value);
        }
      }
      return targetObj.toString();
    }

    let isMaster = false;
    for (const line of lines) {
      if (line.startsWith("#EXT-X-STREAM-INF")) {
        isMaster = true;
        break;
      }
    }

    if (isMaster) {
      // MASTER PLAYLIST: Rewrite sub-playlist paths to pass through this proxy
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith("#") || line.trim() === "") {
          rewrittenLines.push(line);
        } else {
          const resolvedUrl = new URL(line, baseDirUrl).toString();
          const resolvedWithParams = appendQueryParams(resolvedUrl);
          
          const host = req.headers.host || "vxproxy.vercel.app";
          const proto = req.headers["x-forwarded-proto"] || "https";
          const proxyUrl = `${proto}://${host}/api/vx/pw/hls-proxy?url=${encodeURIComponent(resolvedWithParams)}&videoKey=${encodeURIComponent(videoKey || "")}`;
          rewrittenLines.push(proxyUrl);
        }
      }
    } else {
      // MEDIA PLAYLIST: Replace key URI with our proxy + resolve absolute TS paths
      const host = req.headers.host || "vxproxy.vercel.app";
      const proto = req.headers["x-forwarded-proto"] || "https";

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith("#EXT-X-KEY") && videoKey) {
          // Replace original key URI with our hls-key proxy endpoint
          const keyProxyUrl = `${proto}://${host}/api/vx/pw/hls-key?videoKey=${encodeURIComponent(videoKey)}`;
          const ivMatch = line.match(/IV=(0x[0-9a-fA-F]+)/);
          const ivPart = ivMatch ? `,IV=${ivMatch[1]}` : "";
          const rewrittenKeyLine = `#EXT-X-KEY:METHOD=AES-128,URI="${keyProxyUrl}"${ivPart}`;
          rewrittenLines.push(rewrittenKeyLine);
        } else if (line.startsWith("#") || line.trim() === "") {
          rewrittenLines.push(line);
        } else {
          const resolvedUrl = new URL(line, baseDirUrl).toString();
          const resolvedWithParams = appendQueryParams(resolvedUrl);
          rewrittenLines.push(resolvedWithParams);
        }
      }
    }

    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    return res.status(200).send(rewrittenLines.join("\n"));

  } catch (error) {
    return res.status(500).send(`Proxy Error: ${error.message}`);
  }
};
