// ─── /api/vx/pw/notes-att ───────────────────────────────────────────────────
// GET ?BatchId=...&SubjectId=...&ContentId=...&AttId=...&TagId=... → PDF URL
//
// Strategy:
//  1. If AttId is given → fetch document-resource directly with ContentId (scheduleId) + AttId
//  2. If TagId is given  → fetch contents list, find the schedule, get all attachment URLs
//  3. Fallback           → scan all tag pages (slow)
// ────────────────────────────────────────────────────────────────────────────

const crypto = require("crypto");
const { setCors } = require("../../../lib/pw");

const INIT_DATA = "query_id=AAFLWuV_AwAAAEta5X_3qb_2&user=%7B%22id%22%3A8588188235%2C%22first_name%22%3A%22Zyrox%20Official%22%2C%22last_name%22%3A%22%22%2C%22username%22%3A%22Official_zyrox%22%2C%22language_code%22%3A%22en%22%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%5C%2F%5C%2Ft.me%5C%2Fi%5C%2Fuserpic%5C%2F320%5C%2FpQ059bLbhG3leut6tQI7cDC5-9zSRI-4Jytk8yFL1BiL3B48veJOVfXTI0aYsW5E.svg%22%7D&auth_date=1782475421&signature=tISDYdxuAYpJY1PnXn2faQrRPrMvGTbIOlbFEW0f8JbCgfu0QOuNXMvLbZKtX8qBFyRMMxH_XEae2dLWu00PCg&hash=fcc32d42fdf01da280c3f16add7d7e25a92bf36f09440b67257423dbfa9b74bd";

const SR_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  Accept: "application/json",
  "x-init-data": INIT_DATA,
};

function decrypt(encryptedText) {
  const [ivHex, cipherHex] = encryptedText.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const ciphertext = Buffer.from(cipherHex, "hex");
  const key = crypto
    .createHash("sha256")
    .update("939567f60cc4728ee81fc28fae7458af" + INIT_DATA.substring(0, 50))
    .digest();
  const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
  let d = decipher.update(ciphertext);
  return Buffer.concat([d, decipher.final()]).toString("utf8");
}

// Fetch + decrypt a JSON response from StudyRatna
async function srFetch(url) {
  const res = await fetch(url, { headers: SR_HEADERS });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json.encrypted) return json; // already plain
  return JSON.parse(decrypt(json.encrypted));
}

// Try to fetch a direct PDF URL via document-resource API
// Format: scheduleId / batchId / subjectId / attachmentId
async function fetchDirectUrl(batchId, subjectId, scheduleId, attId) {
  const url = `https://api-lite.studyratna.org/v1/pw/document-resource/${scheduleId}/${batchId}/${subjectId}/${attId}`;
  const data = await srFetch(url);
  if (data && data.success && data.data && data.data.url) {
    return data.data.url;
  }
  return null;
}

// Scan the contents list for a specific schedule _id, collect all its attachment URLs
async function fetchUrlsFromContents(batchId, subjectId, tagId, scheduleId) {
  const url = `https://api-lite.studyratna.org/V1/pw/batches/${batchId}/subjects/${subjectId}/contents?page=1&limit=50&contentType=notes&tag=${tagId}`;
  const data = await srFetch(url);
  if (!data || !data.data) return [];

  const items = Object.values(data.data);
  const results = [];

  for (const item of items) {
    if (item._id !== scheduleId) continue;
    for (const hw of (item.homeworkIds || [])) {
      for (const att of (hw.attachmentIds || [])) {
        const attId = att._id;
        const directUrl = await fetchDirectUrl(batchId, subjectId, scheduleId, attId);
        if (directUrl) {
          results.push({ url: directUrl, name: att.name || hw.topic || "Document" });
        }
      }
    }
  }
  return results;
}

module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Only GET allowed" });
  }

  const batchId = req.query.BatchId || req.query.batchId;
  const subjectId = req.query.SubjectId || req.query.subjectId;
  const contentId = req.query.ContentId || req.query.contentId; // = schedule _id
  const attId = req.query.AttId || req.query.attId || "";        // specific attachment _id
  const tagId = req.query.TagId || req.query.tagId || "";        // chapter/topic tag _id

  const missing = [];
  if (!batchId) missing.push("BatchId");
  if (!subjectId) missing.push("SubjectId");
  if (!contentId) missing.push("ContentId");

  if (missing.length > 0) {
    return res.status(400).json({
      success: false,
      error: `Missing params: ${missing.join(", ")}`,
      example: "/api/vx/pw/notes-att?BatchId=...&SubjectId=...&ContentId=...&AttId=...&TagId=...",
    });
  }

  try {
    // ─── Strategy 1: Direct lookup (AttId given) ────────────────────────────
    if (attId) {
      const url = await fetchDirectUrl(batchId, subjectId, contentId, attId);
      if (url) {
        return res.status(200).json({ success: true, data: [{ url, pdfId: attId }] });
      }
    }

    // ─── Strategy 2: Fetch entire schedule via TagId ─────────────────────────
    if (tagId) {
      const results = await fetchUrlsFromContents(batchId, subjectId, tagId, contentId);
      if (results.length > 0) {
        return res.status(200).json({ success: true, data: results });
      }
    }

    // ─── Fallback: nothing worked ─────────────────────────────────────────────
    return res.status(404).json({
      success: false,
      error: "PDF URL not found. Provide a valid AttId or TagId.",
    });

  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "Server error",
      message: err.message,
    });
  }
};
