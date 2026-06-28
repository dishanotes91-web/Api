// ─── /api/vx/pw/notes-att ───────────────────────────────────────────────────
// GET ?BatchId=...&SubjectId=...&ContentId=...&ChapterId=... → returns notes/attachment URLs
//
// Fetches encrypted response from StudyRatna document-resource API and decrypts using AES-256-CBC.
// ────────────────────────────────────────────────────────────────────────────

const crypto = require("crypto");
const { setCors } = require("../../../lib/pw");

const INIT_DATA = "query_id=AAFLWuV_AwAAAEta5X_3qb_2&user=%7B%22id%22%3A8588188235%2C%22first_name%22%3A%22Zyrox%20Official%22%2C%22last_name%22%3A%22%22%2C%22username%22%3A%22Official_zyrox%22%2C%22language_code%22%3A%22en%22%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%5C%2F%5C%2Ft.me%5C%2Fi%5C%2Fuserpic%5C%2F320%5C%2FpQ059bLbhG3leut6tQI7cDC5-9zSRI-4Jytk8yFL1BiL3B48veJOVfXTI0aYsW5E.svg%22%7D&auth_date=1782475421&signature=tISDYdxuAYpJY1PnXn2faQrRPrMvGTbIOlbFEW0f8JbCgfu0QOuNXMvLbZKtX8qBFyRMMxH_XEae2dLWu00PCg&hash=fcc32d42fdf01da280c3f16add7d7e25a92bf36f09440b67257423dbfa9b74bd";

module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Sirf GET request allowed hai",
    });
  }

  const batchId = req.query.BatchId || req.query.batchId;
  const subjectId = req.query.SubjectId || req.query.subjectId;
  const contentId = req.query.ContentId || req.query.contentId;
  const chapterId = req.query.ChapterId || req.query.chapterId || "000000000000000000000000";

  // Validation
  const missing = [];
  if (!batchId) missing.push("BatchId");
  if (!subjectId) missing.push("SubjectId");
  if (!contentId) missing.push("ContentId");

  if (missing.length > 0) {
    return res.status(400).json({
      success: false,
      error: `Ye query params missing hain: ${missing.join(", ")}`,
      example:
        "/api/vx/pw/notes-att?BatchId=6779345c20fa0756e4a7fd08&SubjectId=688dd9660fb5f084935d611f&ContentId=6a1bad071422f1290d94baea",
    });
  }

  try {
    const upstreamUrl = `https://api-lite.studyratna.org/v1/pw/document-resource/${batchId}/${subjectId}/${chapterId}/${contentId}`;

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
        error: "StudyRatna API returned unsuccessful response inside decrypted payload",
        upstream: decryptedData,
      });
    }

    // Wrap the single document resource in an array to match the legacy notes-att structure expected by the Flutter app
    return res.status(200).json({
      success: true,
      data: [decryptedData.data]
    });

  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "Server error aa gaya",
      message: err.message,
    });
  }
};
