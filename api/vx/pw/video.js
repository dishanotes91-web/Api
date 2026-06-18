// ─── /api/vx/pw/video ───────────────────────────────────────────────────────
// GET ?batchId=...&childId=...&subjectId=...
//
// Fetches from api-lite.studyratna.org and decrypts using AES-256-CBC.
// ────────────────────────────────────────────────────────────────────────────

const crypto = require("crypto");
const { setCors } = require("../../../lib/pw");

module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Sirf GET request allowed hai",
    });
  }

  // Support both case variations
  const batchId = req.query.batchId || req.query.BatchId;
  const childId = req.query.childId || req.query.ChildId || req.query.contentId || req.query.ContentId;
  const subjectId = req.query.subjectId || req.query.SubjectId;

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
    const upstreamUrl = `https://api-lite.studyratna.org/V1/web/pw/playback-manifest/${childId}/${batchId}/${subjectId}`;

    const response = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: `StudyRatna API failed with status ${response.status}`,
      });
    }

    const jsonRes = await response.json();
    const encryptedText = jsonRes.encrypted;

    if (!encryptedText) {
      return res.status(502).json({
        success: false,
        error: "StudyRatna API response structure is invalid (missing encrypted field)",
        upstream: jsonRes,
      });
    }

    // Decryption process
    let decryptedText;
    try {
      const parts = encryptedText.split(":");
      if (parts.length !== 2) {
        throw new Error("Invalid encrypted format (missing ':' split)");
      }
      const [ivHex, cipherHex] = parts;
      const iv = Buffer.from(ivHex, "hex");
      const ciphertext = Buffer.from(cipherHex, "hex");

      const secret = "df7243b0dbaf5cc0ae97c7ae26415a4735c79b60879bc1da2588a76239488aa6";
      const key = crypto.createHash("sha256").update(secret).digest();

      const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
      let decrypted = decipher.update(ciphertext);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      decryptedText = decrypted.toString("utf8");
    } catch (decryptErr) {
      return res.status(502).json({
        success: false,
        error: "Decryption failed",
        message: decryptErr.message,
      });
    }

    // Parse decrypted JSON
    let decryptedData;
    try {
      decryptedData = JSON.parse(decryptedText);
    } catch (jsonErr) {
      return res.status(502).json({
        success: false,
        error: "Failed to parse decrypted JSON",
        message: jsonErr.message,
        rawDecrypted: decryptedText.substring(0, 200),
      });
    }

    if (!decryptedData.success || !decryptedData.data) {
      return res.status(502).json({
        success: false,
        error: "StudyRatna API returned unsuccessful response inside decrypted payload",
        upstream: decryptedData,
      });
    }

    const { videoUrl, signedUrl, clearkeys } = decryptedData.data;

    let fullUrl = videoUrl || "";
    const hasClearKeys = clearkeys && clearkeys.length > 0;

    if (hasClearKeys) {
      fullUrl = fullUrl.replace(".m3u8", ".mpd");
    }

    if (signedUrl) {
      if (signedUrl.startsWith("?") && fullUrl.includes("?")) {
        fullUrl = `${fullUrl}&${signedUrl.substring(1)}`;
      } else {
        fullUrl = `${fullUrl}${signedUrl}`;
      }
    }

    if (hasClearKeys) {
      return res.status(200).json({
        success: true,
        video: {
          mpdUrl: fullUrl,
          drm: true,
          source: "1"
        },
        drm: {
          kid: clearkeys[0].kid,
          key: clearkeys[0].k
        }
      });
    } else {
      return res.status(200).json({
        success: true,
        video: {
          hlsUrl: fullUrl,
          drm: false,
          source: "2"
        }
      });
    }

  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "Server error aa gaya",
      message: err.message,
    });
  }
};

