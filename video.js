// ─── /api/vx/pw/video ───────────────────────────────────────────────────────
// GET ?batchId=...&childId=...&subjectId=...
//
// Ye 3 upstream APIs ko chain karta hai:
//   1. video-url-details  → mpdUrl milta hai
//   2. /kid               → kid milta hai mpdUrl se
//   3. /otp               → decryption key milta hai kid se
//
// Sab combine karke ek clean response deta hai

const { BASE_URL, PW_HEADERS, setCors } = require("../../../lib/pw");

// ─── Helper: upstream GET call ───────────────────────────────────────────────
async function pwGet(path) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "GET",
    headers: PW_HEADERS,
  });

  if (!response.ok) {
    throw new Error(`Upstream ${path} → HTTP ${response.status}`);
  }

  return response.json();
}

// ─── Main handler ─────────────────────────────────────────────────────────────
module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Sirf GET request allowed hai",
    });
  }

  const { batchId, childId, subjectId } = req.query;

  // Validation
  const missing = [];
  if (!batchId) missing.push("batchId");
  if (!childId) missing.push("childId");
  if (!subjectId) missing.push("subjectId");

  if (missing.length > 0) {
    return res.status(400).json({
      success: false,
      error: `Ye query params missing hain: ${missing.join(", ")}`,
      example:
        "/api/vx/pw/video?batchId=6779345c20fa0756e4a7fd08&childId=6a1bad071422f1290d94baea&subjectId=688dd9660fb5f084935d611f",
    });
  }

  try {
    // ── Step 1: Video URL details ───────────────────────────────────────────
    const videoDetails = await pwGet(
      `/api/pw/video-url-details?batchId=${batchId}&childId=${childId}&subjectId=${subjectId}`
    );

    if (!videoDetails.success || !videoDetails.data?.length) {
      return res.status(502).json({
        success: false,
        step: "video-url-details",
        error: "Video details nahi mili upstream se",
        upstream: videoDetails,
      });
    }

    const mpdUrl = videoDetails.data[0].url;

    // ── Step 2: KID fetch ───────────────────────────────────────────────────
    const kidData = await pwGet(
      `/api/pw/kid?mpdUrl=${encodeURIComponent(mpdUrl)}`
    );

    if (!kidData.success || !kidData.kid) {
      return res.status(502).json({
        success: false,
        step: "kid",
        error: "KID fetch fail ho gaya",
        upstream: kidData,
      });
    }

    const kid = kidData.kid;

    // ── Step 3: OTP/Decryption key fetch ────────────────────────────────────
    const otpData = await pwGet(`/api/pw/otp?kid=${kid}`);

    if (!otpData.success) {
      return res.status(502).json({
        success: false,
        step: "otp",
        error: "Decryption key nahi mili",
        upstream: otpData,
      });
    }

    // ── Combined response ────────────────────────────────────────────────────
    return res.status(200).json({
      success: true,
      video: {
        mpdUrl,
        source: videoDetails.source ?? null,
      },
      drm: {
        kid: otpData.keyid,
        key: otpData.key,
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "Server error aa gaya",
      message: err.message,
    });
  }
};
