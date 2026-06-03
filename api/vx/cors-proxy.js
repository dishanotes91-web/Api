// ─── /api/vx/cors-proxy ─────────────────────────────────────────────────────
//
//  Browser → [hamaari proxy] → CDN (deltastudy.site ke naam se) → response
//
//  Usage:
//    GET /api/vx/cors-proxy?url=ENCODED_CDN_URL
//
//  Example:
//    /api/vx/cors-proxy?url=https%3A%2F%2Fsec-prod-mediacdn.pw.live%2F...
// ────────────────────────────────────────────────────────────────────────────

const { setCors } = require("../../lib/pw");

// Sirf inhi domains ko proxy karenge (security ke liye)
const ALLOWED_HOSTS = [
  "sec-prod-mediacdn.pw.live",
  "static.pw.live",
  "apiserver.deltastudy.site",
];

// CDN ko lagega ki request deltastudy.site se aa rahi hai
const SPOOF_HEADERS = {
  accept: "*/*",
  "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
  origin: "https://deltastudy.site",
  referer: "https://deltastudy.site/",
  "sec-ch-ua": '"Chromium";v="148", "Google Chrome";v="148", "Not/A)Brand";v="99"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "cross-site",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
};

// Jo headers CDN se milte hain unhe client ko forward karenge
const FORWARD_RESPONSE_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "last-modified",
  "etag",
];

module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET")
    return res.status(405).json({ success: false, error: "Sirf GET allowed hai" });

  // ── URL validate karo ──────────────────────────────────────────────────────
  const rawUrl = req.query.url;
  if (!rawUrl) {
    return res.status(400).json({
      success: false,
      error: "url query param required hai",
      example: "/api/vx/cors-proxy?url=https%3A%2F%2Fsec-prod-mediacdn.pw.live%2F...",
    });
  }

  let targetUrl;
  try {
    targetUrl = decodeURIComponent(rawUrl);
    const parsed = new URL(targetUrl);

    if (!ALLOWED_HOSTS.includes(parsed.hostname)) {
      return res.status(403).json({
        success: false,
        error: `Domain allowed nahi hai: ${parsed.hostname}`,
        allowed: ALLOWED_HOSTS,
      });
    }
  } catch {
    return res.status(400).json({ success: false, error: "Invalid URL format" });
  }

  // ── Upstream se fetch karo ─────────────────────────────────────────────────
  try {
    const fetchHeaders = { ...SPOOF_HEADERS };

    // Range requests forward karo (video seeking ke liye zaroori)
    if (req.headers.range) {
      fetchHeaders.range = req.headers.range;
    }

    // If-None-Match / If-Modified-Since forward karo (caching)
    if (req.headers["if-none-match"]) fetchHeaders["if-none-match"] = req.headers["if-none-match"];
    if (req.headers["if-modified-since"]) fetchHeaders["if-modified-since"] = req.headers["if-modified-since"];

    const upstream = await fetch(targetUrl, {
      method: "GET",
      headers: fetchHeaders,
    });

    // ── Response headers client ko bhejo ──────────────────────────────────────
    FORWARD_RESPONSE_HEADERS.forEach((h) => {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    });

    // Cache: 1 ghanta (segments change nahi hote)
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Proxy-By", "VidyaX-CORS-Proxy");

    // ── Status code forward karo ───────────────────────────────────────────────
    // 206 Partial Content (range requests ke liye) bhi sahi se forward hoga
    res.status(upstream.status);

    // ── Binary data stream karo ────────────────────────────────────────────────
    const buffer = await upstream.arrayBuffer();
    return res.send(Buffer.from(buffer));

  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "Proxy fetch fail ho gaya",
      message: err.message,
      target: targetUrl,
    });
  }
};
