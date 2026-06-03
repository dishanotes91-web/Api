// ─── /api/vx/mpd-proxy ──────────────────────────────────────────────────────
//
//  MPD manifest fetch karke:
//  1. Signing params (URLPrefix, Expires, KeyName, Signature) MPD URL se nikalta hai
//  2. Har segment URL pe ye params append karta hai
//  3. Sab URLs cors-proxy ke through route karta hai
//
//  Usage: GET /api/vx/mpd-proxy?url=ENCODED_MPD_URL
// ────────────────────────────────────────────────────────────────────────────

const { setCors } = require("../../lib/pw");

const PW_SPOOF = {
  accept: "*/*",
  "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
  origin: "https://deltastudy.site",
  referer: "https://deltastudy.site/",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
};

// ─── Signing params MPD URL se extract karo ──────────────────────────────────
function extractSigningParams(mpdUrl) {
  try {
    const parsed = new URL(mpdUrl);
    const keys = ["URLPrefix", "Expires", "KeyName", "Signature"];
    const params = new URLSearchParams();
    keys.forEach((k) => {
      if (parsed.searchParams.has(k)) params.set(k, parsed.searchParams.get(k));
    });
    return params.toString(); // "URLPrefix=...&Expires=...&KeyName=...&Signature=..."
  } catch {
    return "";
  }
}

// ─── Kisi bhi URL pe signing params append karo ──────────────────────────────
function appendSigning(url, signingStr) {
  if (!signingStr) return url;
  // Agar pehle se Signature hai toh mat lagao
  if (url.includes("Signature=")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return url + sep + signingStr;
}

// ─── MPD ke andar saare URLs rewrite karo ────────────────────────────────────
function rewriteMpd(mpdText, proxyBase, mpdUrl, signingStr) {
  const mpdBase = mpdUrl.substring(0, mpdUrl.lastIndexOf("/") + 1)
                        .split("?")[0]; // query string hata do base se

  function wrapUrl(url) {
    // Relative → Absolute
    let absolute = url;
    if (!url.startsWith("http")) {
      if (url.startsWith("/")) {
        absolute = new URL(url, "https://sec-prod-mediacdn.pw.live").href;
      } else {
        // Relative path — query string alag rakho taaki signing sahi lage
        const [path, existingQuery] = url.split("?");
        absolute = mpdBase + path;
        if (existingQuery) absolute += "?" + existingQuery;
      }
    } else {
      // Absolute URL — sirf path rakhna hai, query string already hogi
      absolute = url;
    }

    // ── MAIN FIX: Signing params append karo ──────────────────────────────
    absolute = appendSigning(absolute, signingStr);

    // Sirf CDN URLs ko proxy karo
    if (
      absolute.includes("sec-prod-mediacdn.pw.live") ||
      absolute.includes("static.pw.live")
    ) {
      return proxyBase + "?url=" + encodeURIComponent(absolute);
    }
    return absolute;
  }

  let out = mpdText;

  // 1. <BaseURL>https://...</BaseURL>
  out = out.replace(
    /<BaseURL>(https?:\/\/[^<]+)<\/BaseURL>/gi,
    (_, u) => `<BaseURL>${wrapUrl(u)}</BaseURL>`
  );

  // 2. initialization="..."
  out = out.replace(
    /initialization="([^"]+)"/gi,
    (_, u) => `initialization="${wrapUrl(u)}"`
  );

  // 3. media="..." — template variables ($Number$, $Time$ etc.) preserve karo
  out = out.replace(/\bmedia="([^"]+)"/gi, (_, u) => {
    // Template vars temporarily replace karo
    const vars = [];
    const cleaned = u.replace(/(\$[^$]+\$)/g, (v) => {
      vars.push(v);
      return `__V${vars.length - 1}__`;
    });
    let wrapped = wrapUrl(cleaned);
    // Vars wapas lagao
    vars.forEach((v, i) => {
      wrapped = wrapped.replace(`__V${i}__`, v);
    });
    return `media="${wrapped}"`;
  });

  // 4. src="..." (some MPDs use this)
  out = out.replace(
    /\bsrc="(https?:\/\/[^"]+)"/gi,
    (_, u) => `src="${wrapUrl(u)}"`
  );

  return out;
}

// ─── Handler ─────────────────────────────────────────────────────────────────
module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET")
    return res.status(405).json({ success: false, error: "Sirf GET allowed hai" });

  const rawUrl = req.query.url;
  if (!rawUrl) {
    return res.status(400).json({
      success: false,
      error: "url query param required hai",
      example:
        "/api/vx/mpd-proxy?url=https%3A%2F%2Fsec-prod-mediacdn.pw.live%2F.../master.mpd%3FURLPrefix%3D...%26Signature%3D...",
    });
  }

  let mpdUrl;
  try {
    mpdUrl = decodeURIComponent(rawUrl);
    const parsed = new URL(mpdUrl);
    if (!parsed.hostname.includes("pw.live")) {
      return res.status(403).json({ success: false, error: "Sirf pw.live allowed hai" });
    }
  } catch {
    return res.status(400).json({ success: false, error: "Invalid URL" });
  }

  try {
    // MPD fetch karo
    const upstream = await fetch(mpdUrl, { headers: PW_SPOOF });

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        success: false,
        error: `MPD fetch failed: HTTP ${upstream.status}`,
        hint: "MPD URL expire toh nahi ho gayi?",
      });
    }

    const mpdText = await upstream.text();

    // Proxy base URL
    const host = req.headers.host || "vidyaxproxy.vercel.app";
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const proxyBase = `${protocol}://${host}/api/vx/cors-proxy`;

    // ── MPD URL se signing params nikalo ──────────────────────────────────
    const signingStr = extractSigningParams(mpdUrl);

    // ── MPD rewrite karo (signing params + cors proxy) ────────────────────
    const rewrittenMpd = rewriteMpd(mpdText, proxyBase, mpdUrl, signingStr);

    res.setHeader("Content-Type", "application/dash+xml");
    res.setHeader("Cache-Control", "no-cache, no-store");
    res.setHeader("X-Proxy-By", "VidyaX-MPD-Proxy");
    res.setHeader("X-Signing-Params-Found", signingStr ? "yes" : "no");

    return res.status(200).send(rewrittenMpd);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "MPD proxy fail ho gaya",
      message: err.message,
    });
  }
};
