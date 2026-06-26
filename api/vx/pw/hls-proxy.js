const { setCors } = require("../../../lib/pw");

// Constant initData identical to the one in video.js
const INIT_DATA = "query_id=AAFLWuV_AwAAAEta5X_3qb_2&user=%7B%22id%22%3A8588188235%2C%22first_name%22%3A%22Zyrox%20Official%22%2C%22last_name%22%3A%22%22%2C%22username%22%3A%22Official_zyrox%22%2C%22language_code%22%3A%22en%22%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%5C%2F%5C%2Ft.me%5C%2Fi%5C%2Fuserpic%5C%2F320%5C%2FpQ059bLbhG3leut6tQI7cDC5-9zSRI-4Jytk8yFL1BiL3B48veJOVfXTI0aYsW5E.svg%22%7D&auth_date=1782475421&signature=tISDYdxuAYpJY1PnXn2faQrRPrMvGTbIOlbFEW0f8JbCgfu0QOuNXMvLbZKtX8qBFyRMMxH_XEae2dLWu00PCg&hash=fcc32d42fdf01da280c3f16add7d7e25a92bf36f09440b67257423dbfa9b74bd";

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
      // MEDIA PLAYLIST: Embed base64 key and resolve absolute TS paths
      let keyFetched = false;
      let base64Key = "";

      for (const line of lines) {
        if (line.startsWith("#EXT-X-KEY")) {
          if (videoKey) {
            try {
              const keyEndpoint = `https://api-lite.studyratna.org/V1/pw/keys/hls/${videoKey}`;
              const keyRes = await fetch(keyEndpoint, {
                method: "POST",
                headers: {
                  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                  "x-init-data": INIT_DATA,
                  "Authorization": `tma ${INIT_DATA}`,
                }
              });
              if (keyRes.ok) {
                const buffer = await keyRes.arrayBuffer();
                base64Key = Buffer.from(buffer).toString("base64");
                keyFetched = true;
              }
            } catch (err) {
              console.error("Error pre-fetching key:", err);
            }
          }
          break;
        }
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith("#EXT-X-KEY") && keyFetched) {
          const ivMatch = line.match(/IV=([0-9a-fA-F|xX]+)/);
          const ivPart = ivMatch ? `,IV=${ivMatch[1]}` : "";
          const inlineKeyLine = `#EXT-X-KEY:METHOD=AES-128,URI="data:application/octet-stream;base64,${base64Key}"${ivPart}`;
          rewrittenLines.push(inlineKeyLine);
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
