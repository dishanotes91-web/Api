// ─── /api/vx/pw/video ───────────────────────────────────────────────────────
// GET ?batchId=...&childId=...&subjectId=...
//
// Fetches from api-lite.studyratna.org and decrypts using AES-256-CBC.
// ────────────────────────────────────────────────────────────────────────────

const crypto = require("crypto");
const { setCors } = require("../../../lib/pw");

// ─── Constant initData — replace with your actual secret ────────────────────
const INIT_DATA = "query_id=AAFAKE_RANDOM_QUERY_ID_9x8Y7z6W5v4U3t2S1r0Q9p8O7n6M5l4K3j2H1&user=%7B%22id%22%3A9999999999%2C%22first_name%22%3A%22Fake%20User%22%2C%22last_name%22%3A%22Testing%22%2C%22username%22%3A%22fake_testing_user_12345%22%2C%22language_code%22%3A%22en%22%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%2F%2Ft.me%2Fi%2Fuserpic%2F320%2Ffake_photo.svg%22%7D&auth_date=1782479999&signature=FAKE_SIGNATURE_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ&hash=FAKE_HASH_0987654321abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
// ────────────────────────────────────────────────────────────────────────────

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
    const upstreamUrl = `https://api-lite.studyratna.org/v1/pw/playback-manifest/${childId}/${batchId}/${subjectId}`;

    const response = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
        Accept: "application/json",
        "x-init-data": INIT_DATA,
      },
    });

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: `VidyaX API failed with status ${response.status}`,
      });
    }

    console.log("UPSTREAM URL:", upstreamUrl);
    console.log("STATUS:", response.status);
    console.log("HEADERS:", Object.fromEntries(response.headers));

    const txt = await response.text();
    console.log("BODY:", txt);

    const jsonRes = await response.json();
    const encryptedText = jsonRes.encrypted;

    if (!encryptedText) {
      return res.status(502).json({
        success: false,
        error: "VidyaX API response structure is invalid (missing encrypted field)",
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

      const key = crypto
        .createHash("sha256")
        .update(
          "939567f60cc4728ee81fc28fae7458af" +
          INIT_DATA.substring(0, 50)
        )
        .digest();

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
        error: "VidyaX API returned unsuccessful response inside decrypted payload",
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
