const { setCors } = require("../../../lib/pw");

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") return res.status(200).end();

  const { url, videoKey, token } = req.query;
  if (!url) {
    return res.status(400).send("Missing url parameter");
  }

  let decodedUrl = url;
  if (!decodedUrl.startsWith("http://") && !decodedUrl.startsWith("https://")) {
    try {
      decodedUrl = Buffer.from(url, "base64").toString("utf-8");
    } catch (err) {
      return res.status(400).send("Invalid encoded url parameter");
    }
  }
  try {
    const fetchHeaders = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Referer": "https://deltastudy.site/",
      "Origin": "https://deltastudy.site",
    };

    const clientIp = req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || req.socket.remoteAddress;
    if (clientIp) {
      fetchHeaders["X-Forwarded-For"] = clientIp;
      fetchHeaders["True-Client-IP"] = clientIp.split(",")[0].trim();
    }

    if (decodedUrl.includes("subodhpgcollege.site") || decodedUrl.includes("pwthor.live")) {
      fetchHeaders["Referer"] = "https://pwthor.live/";
      fetchHeaders["Origin"] = "https://pwthor.live";
    } else if (decodedUrl.includes("cloudfront.net")) {
      fetchHeaders["Referer"] = "https://www.pw.live/";
      fetchHeaders["Origin"] = "https://www.pw.live";
    }

    const response = await fetch(decodedUrl, {
      headers: fetchHeaders
    });

    if (!response.ok) {
      return res.status(response.status).send(`Failed to fetch upstream playlist: ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";
    const isPlaylist = contentType.includes("mpegurl") || contentType.includes("x-mpegurl") || contentType.includes("text") || decodedUrl.includes(".m3u8");

    if (!isPlaylist) {
      // Serve raw binary content (e.g. .ts segment)
      const buffer = await response.arrayBuffer();
      res.setHeader("Content-Type", contentType || "video/MP2T");
      res.setHeader("Content-Length", buffer.byteLength);
      res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
      return res.status(200).send(Buffer.from(buffer));
    }

    const playlistText = await response.text();
    const lines = playlistText.split(/\r?\n/);
    const rewrittenLines = [];

    const urlObj = new URL(decodedUrl);
    const baseDirUrl = decodedUrl.substring(0, decodedUrl.lastIndexOf("/") + 1);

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
          const base64SubUrl = Buffer.from(resolvedWithParams).toString("base64");
          const proxyUrl = `${proto}://${host}/api/vx/pw/hls-proxy?url=${encodeURIComponent(base64SubUrl)}&videoKey=${encodeURIComponent(videoKey || "")}&token=${encodeURIComponent(token || "")}`;
          rewrittenLines.push(proxyUrl);
        }
      }
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      return res.status(200).send(rewrittenLines.join("\n"));
    } else {
      // MEDIA PLAYLIST: Check if it's a live playlist (no #EXT-X-ENDLIST)
      const isLive = !playlistText.includes("#EXT-X-ENDLIST");

      const host = req.headers.host || "vxproxy.vercel.app";
      const proto = req.headers["x-forwarded-proto"] || "https";

      if (!isLive) {
        // VOD playlist: just do the standard line-by-line rewrite as before
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line.startsWith("#EXT-X-KEY")) {
            const uriMatch = line.match(/URI=["']([^"']+)["']/);
            if (uriMatch) {
              const absoluteKeyUrl = new URL(uriMatch[1], baseDirUrl).toString();
              const keyProxyUrl = videoKey
                ? `${proto}://${host}/api/vx/pw/hls-key?videoKey=${encodeURIComponent(videoKey)}&token=${encodeURIComponent(token || "")}`
                : `${proto}://${host}/api/vx/pw/hls-key?keyUrl=${encodeURIComponent(Buffer.from(absoluteKeyUrl).toString("base64"))}&token=${encodeURIComponent(token || "")}`;
              const methodMatch = line.match(/METHOD=([^,]+)/);
              const methodPart = methodMatch ? `METHOD=${methodMatch[1]}` : "METHOD=AES-128";
              const ivMatch = line.match(/IV=(0x[0-9a-fA-F]+)/);
              const ivPart = ivMatch ? `,IV=${ivMatch[1]}` : "";
              const rewrittenKeyLine = `#EXT-X-KEY:${methodPart},URI="${keyProxyUrl}"${ivPart}`;
              rewrittenLines.push(rewrittenKeyLine);
            } else {
              rewrittenLines.push(line);
            }
          } else if (line.startsWith("#") || line.trim() === "") {
            rewrittenLines.push(line);
          } else {
            const resolvedUrl = new URL(line, baseDirUrl).toString();
            const resolvedWithParams = appendQueryParams(resolvedUrl);
            const base64SegUrl = Buffer.from(resolvedWithParams).toString("base64");
            const proxySegUrl = `${proto}://${host}/api/vx/pw/hls-proxy?url=${encodeURIComponent(base64SegUrl)}&videoKey=${encodeURIComponent(videoKey || "")}&token=${encodeURIComponent(token || "")}`;
            rewrittenLines.push(proxySegUrl);
          }
        }
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        return res.status(200).send(rewrittenLines.join("\n"));
      }

      // LIVE PLAYLIST with DVR: Parse, fetch cached segments, merge, and save
      const cacheKey = decodedUrl.split("?")[0];

      if (!global.dvrCache) {
        global.dvrCache = {};
      }

      const now = Date.now();
      const CLEANUP_LIMIT_MS = 2.5 * 60 * 60 * 1000; // 2.5 hours

      // Clean up expired items from memory cache
      for (const k in global.dvrCache) {
        if (global.dvrCache[k].lastUpdated && (now - global.dvrCache[k].lastUpdated > CLEANUP_LIMIT_MS)) {
          delete global.dvrCache[k];
        }
      }

      const hasDbCredentials = SUPABASE_URL && SUPABASE_KEY;

      // Clean up expired items from DB asynchronously
      if (hasDbCredentials) {
        const expireTime = new Date(now - CLEANUP_LIMIT_MS).toISOString();
        fetch(`${SUPABASE_URL}/rest/v1/maintenance?section=like.https%3A%2F%2F*&updatedAt=lt.${encodeURIComponent(expireTime)}`, {
          method: "DELETE",
          headers: {
            "apikey": SUPABASE_KEY,
            "Authorization": `Bearer ${SUPABASE_KEY}`
          }
        }).catch(err => {
          console.error("Failed to run DB DVR cleanup:", err.message);
        });
      }

      let cached = global.dvrCache[cacheKey];

      // Step 1: Read cached DVR state from DB if not in memory
      if (!cached && hasDbCredentials) {
        try {
          const dbRes = await fetch(`${SUPABASE_URL}/rest/v1/maintenance?section=eq.${encodeURIComponent(cacheKey)}`, {
            headers: {
              "apikey": SUPABASE_KEY,
              "Authorization": `Bearer ${SUPABASE_KEY}`
            }
          });
          if (dbRes.ok) {
            const data = await dbRes.json();
            if (data && data.length > 0) {
              cached = JSON.parse(data[0].message);
              global.dvrCache[cacheKey] = cached;
            }
          }
        } catch (err) {
          console.error("Failed to fetch DVR cache:", err.message);
        }
      }

      // Step 2: Parse current manifest
      const currentSegments = [];
      const currentHeaderLines = [];
      let currentInfo = null;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === "") continue;

        if (line.startsWith("#EXT-X-MEDIA-SEQUENCE")) {
          // Ignore, we will override sequence to 0
          continue;
        }

        if (line.startsWith("#EXTINF")) {
          currentInfo = line;
        } else if (line.startsWith("#EXT-X-KEY")) {
          const uriMatch = line.match(/URI=["']([^"']+)["']/);
          if (uriMatch) {
            const absoluteKeyUrl = new URL(uriMatch[1], baseDirUrl).toString();
            const keyProxyUrl = videoKey
              ? `${proto}://${host}/api/vx/pw/hls-key?videoKey=${encodeURIComponent(videoKey)}`
              : `${proto}://${host}/api/vx/pw/hls-key?keyUrl=${encodeURIComponent(Buffer.from(absoluteKeyUrl).toString("base64"))}`;
            const methodMatch = line.match(/METHOD=([^,]+)/);
            const methodPart = methodMatch ? `METHOD=${methodMatch[1]}` : "METHOD=AES-128";
            const ivMatch = line.match(/IV=(0x[0-9a-fA-F]+)/);
            const ivPart = ivMatch ? `,IV=${ivMatch[1]}` : "";
            const rewrittenKeyLine = `#EXT-X-KEY:${methodPart},URI="${keyProxyUrl}"${ivPart}`;
            currentHeaderLines.push(rewrittenKeyLine);
          } else {
            currentHeaderLines.push(line);
          }
        } else if (line.startsWith("#")) {
          if (line.startsWith("#EXTM3U") || 
              line.startsWith("#EXT-X-VERSION") || 
              line.startsWith("#EXT-X-TARGETDURATION") ||
              line.startsWith("#EXT-X-ALLOW-CACHE")) {
            currentHeaderLines.push(line);
          }
        } else {
          if (currentInfo) {
            const resolvedUrl = new URL(line, baseDirUrl).toString();
            const resolvedWithParams = appendQueryParams(resolvedUrl);
            currentSegments.push({
              info: currentInfo,
              url: resolvedWithParams
            });
            currentInfo = null;
          }
        }
      }

      // Step 3: Merge with cached segments
      let mergedSegments = [];
      if (!cached) {
        mergedSegments = currentSegments;
      } else {
        mergedSegments = cached.segments || [];
        const cachedUrls = new Set(mergedSegments.map(s => s.url.split("?")[0]));

        for (const seg of currentSegments) {
          const segStableUrl = seg.url.split("?")[0];
          if (cachedUrls.has(segStableUrl)) {
            // Already in cache, but update query parameters to refresh signatures/tokens
            const idx = mergedSegments.findIndex(s => s.url.split("?")[0] === segStableUrl);
            if (idx !== -1) {
              mergedSegments[idx].url = seg.url;
            }
          } else {
            // New segment! Add it
            mergedSegments.push(seg);
            cachedUrls.add(segStableUrl);
          }
        }
      }

      const dvrState = {
        headerLines: currentHeaderLines.length > 0 ? currentHeaderLines : (cached ? cached.headerLines : []),
        segments: mergedSegments,
        lastUpdated: now
      };

      // Save to memory cache
      global.dvrCache[cacheKey] = dvrState;

      // Step 4: Save updated state to Supabase asynchronously (non-blocking)
      if (hasDbCredentials) {
        fetch(`${SUPABASE_URL}/rest/v1/maintenance?on_conflict=section`, {
          method: "POST",
          headers: {
            "apikey": SUPABASE_KEY,
            "Authorization": `Bearer ${SUPABASE_KEY}`,
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
          },
          body: JSON.stringify({
            section: cacheKey,
            message: JSON.stringify(dvrState),
            enabled: false
          })
        }).catch(err => {
          console.error("Failed to save DVR state:", err.message);
        });
      }

      // Step 5: Construct and return the custom growing manifest
      const outputLines = [];
      outputLines.push("#EXTM3U");

      let versionAdded = false;
      let targetDurationAdded = false;
      const headersToUse = currentHeaderLines.length > 0 ? currentHeaderLines : (cached ? cached.headerLines : []);

      for (const h of headersToUse) {
        if (h.startsWith("#EXT-X-VERSION")) versionAdded = true;
        if (h.startsWith("#EXT-X-TARGETDURATION")) targetDurationAdded = true;
        outputLines.push(h);
      }

      if (!versionAdded) outputLines.push("#EXT-X-VERSION:3");
      outputLines.push("#EXT-X-MEDIA-SEQUENCE:0");

      for (const seg of mergedSegments) {
        outputLines.push(seg.info);
        const base64SegUrl = Buffer.from(seg.url).toString("base64");
        const proxySegUrl = `${proto}://${host}/api/vx/pw/hls-proxy?url=${encodeURIComponent(base64SegUrl)}&videoKey=${encodeURIComponent(videoKey || "")}&token=${encodeURIComponent(token || "")}`;
        outputLines.push(proxySegUrl);
      }

      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      return res.status(200).send(outputLines.join("\n"));
    }

  } catch (error) {
    return res.status(500).send(`Proxy Error: ${error.message}`);
  }
};
