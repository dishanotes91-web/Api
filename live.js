// ─── /api/vx/pw/live ────────────────────────────────────────────────────────
// POST { batchId } → returns batch schedule/lecture list

const { BASE_URL, PW_HEADERS, setCors } = require("../../../lib/pw");

module.exports = async function handler(req, res) {
  setCors(res);

  // Preflight request handle karo
  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Sirf POST request allowed hai",
    });
  }

  const { batchId } = req.body || {};

  if (!batchId) {
    return res.status(400).json({
      success: false,
      error: "batchId required hai body mein",
      example: { batchId: "6779345c20fa0756e4a7fd08" },
    });
  }

  try {
    const response = await fetch(`${BASE_URL}/api/pw/live`, {
      method: "POST",
      headers: { ...PW_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ batchId }),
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
