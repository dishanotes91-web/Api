// ─── /api/vx/pw/notes-att ───────────────────────────────────────────────────
// GET ?BatchId=...&SubjectId=...&ContentId=... → returns notes/attachment URLs

const { BASE_URL, PW_HEADERS, setCors } = require("../../../lib/pw");

module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Sirf GET request allowed hai",
    });
  }

  const { BatchId, SubjectId, ContentId } = req.query;

  // Validation
  const missing = [];
  if (!BatchId) missing.push("BatchId");
  if (!SubjectId) missing.push("SubjectId");
  if (!ContentId) missing.push("ContentId");

  if (missing.length > 0) {
    return res.status(400).json({
      success: false,
      error: `Ye query params missing hain: ${missing.join(", ")}`,
      example:
        "/api/vx/pw/notes-att?BatchId=6779345c20fa0756e4a7fd08&SubjectId=688dd9660fb5f084935d611f&ContentId=6a1bad071422f1290d94baea",
    });
  }

  try {
    const upstreamUrl = new URL(`${BASE_URL}/api/pw/attachments-url`);
    upstreamUrl.searchParams.set("BatchId", BatchId);
    upstreamUrl.searchParams.set("SubjectId", SubjectId);
    upstreamUrl.searchParams.set("ContentId", ContentId);

    const response = await fetch(upstreamUrl.toString(), {
      method: "GET",
      headers: PW_HEADERS,
    });

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: `Upstream server error: ${response.status}`,
      });
    }

    const data = await response.json();
    return res.status(200).json(data);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "Server error aa gaya",
      message: err.message,
    });
  }
};
