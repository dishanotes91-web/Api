// ─── /api/vx/mpd-proxy ──────────────────────────────────────────────────────
//
//  MPD manifest fetch karke saare internal URLs ko cors-proxy ke through
//  route karta hai — player ko pata hi nahi chalta ki segments CDN se aa rahe hain
//
//  Usage:
//    GET /api/vx/mpd-proxy?url=ENCODED_MPD_URL
// ────────────────────────────────────────────────────────────────────────────

const { setCors, SPOOF_HEADERS } = require("../../lib/pw");

const PW_SPOOF = {
  accept: "*/*",
  "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
  origin: "https://deltastudy.site",
  referer: "https://deltastudy.site/",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
};

// MPD ke andar saare CDN URLs ko proxy URL se replace karo
function rewriteMpd(mpdText, proxyBase, mpdUrl) {
  // Base URL nikalo MPD URL se (folder path)
  const mpdBase = mpdUrl.substring(0, mpdUrl.lastIndexOf("/") + 1);

  // Helper: kisi bhi CDN URL ko proxy URL mein wrap karo
  function wrapUrl(url) {
    // Relative URL ko absolute banao
    let absolute = url;
    if (!url.startsWith("http")) {
      absolute = url.startsWith("/")
        ? new URL(url, "https://sec-prod-mediacdn.pw.live").href
        : mpdBase + url;
    }
    // Sirf CDN URLs ko wrap karo
    if (absolute.includes("sec-prod-mediacdn.pw.live") || absolute.includes("static.pw.live")) {
      return `${proxyBase}?url=${encodeURIComponent(absolute)}`;
    }
    return absolute;
  }

  let rewritten = mpdText;

  // 1. <BaseURL>https://...</BaseURL> replace karo
  rewritten = rewritten.replace(
    /<BaseURL>(https?:\/\/[^<]+)<\/BaseURL>/gi,
    (match, url) => `<BaseURL>${wrapUrl(url)}</BaseURL>`
  );

  // 2. initialization="..." attributes replace karo
  rewritten = rewritten.replace(
    /initialization="([^"]+)"/gi,
    (match, url) => `initialization="${wrapUrl(url)}"`
  );

  // 3. media="..." SegmentTemplate attributes
  //    (template mein $Number$ etc hote hain — unhe preserve karo)
  rewritten = rewritten.replace(
    /\bmedia="(https?:\/\/[^"]+)"/gi,
    (match, url) => {
      // Template variables nikalo ($Number$, $Time$, etc.)
      const vars = [];
      const cleaned = url.replace(/(\$[^$]+\$)/g, (v) => {
        vars.push(v);
        return `__VAR${vars.length - 1}__`;
      });
      let wrapped = wrapUrl(cleaned);
      // Vars wapas lagao
      vars.forEach((v, i) => {
        wrapped = wrapped.replace(`__VAR${i}__`, v);
      });
      return `media="${wrapped}"`;
    }
  );

  return rewritten;
}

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
      example: "/api/vx/mpd-proxy?url=https%3A%2F%2Fsec-prod-mediacdn.pw.live%2F.../master.mpd%3F...",
    });
  }

  let mpdUrl;
  try {
    mpdUrl = decodeURIComponent(rawUrl);
    const parsed = new URL(mpdUrl);
    if (!parsed.hostname.includes("pw.live")) {
      return res.status(403).json({ success: false, error: "Sirf pw.live domains allowed hain" });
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
      });
    }

    const mpdText = await upstream.text();

    // Proxy base URL construct karo (same domain + path)
    const host = req.headers.host || "your-api.vercel.app";
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const proxyBase = `${protocol}://${host}/api/vx/cors-proxy`;

    // MPD mein saare URLs rewrite karo
    const rewrittenMpd = rewriteMpd(mpdText, proxyBase, mpdUrl);

    res.setHeader("Content-Type", "application/dash+xml");
    res.setHeader("Cache-Control", "no-cache"); // MPD fresh rehna chahiye
    res.setHeader("X-Proxy-By", "VidyaX-MPD-Proxy");

    return res.status(200).send(rewrittenMpd);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "MPD proxy fail ho gaya",
      message: err.message,
    });
  }
};
