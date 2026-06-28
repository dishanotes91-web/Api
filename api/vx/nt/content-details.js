// ─── /api/vx/nt/content-details ─────────────────────────────────────────────
// GET ?content_id=...&course_id=...&auth_token=...
// Proxies Next Toppers content-details API to fetch PDF/notes URL.
// Response normalises to { success, data: { file_url, title, ... } }
//
// SECURITY: auth_token comes from the client's stored NT session.
// The app_id and platform headers are static constants for this app.

const NT_APP_ID = "1770981347";
const NT_BASE_URL = "https://course.nexttoppers.com";

// CORS helper
function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

module.exports = async function handler(req, res) {
  setCors(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Only GET allowed" });
  }

  const { content_id, course_id, auth_token } = req.query;

  // Validation
  if (!content_id || !course_id) {
    return res.status(400).json({
      success: false,
      error: "Missing required params: content_id, course_id",
      example:
        "/api/vx/nt/content-details?content_id=19809&course_id=178&auth_token=Bearer ...",
    });
  }

  try {
    const url = new URL(`${NT_BASE_URL}/course/content-details`);
    url.searchParams.set("content_id", content_id);
    url.searchParams.set("course_id", course_id);

    const headers = {
      accept: "application/json, text/plain, */*",
      "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
      "app_id": NT_APP_ID,
      "content-type": "application/json",
      "platform": "3",
      "origin": "https://deltastudy.site",
      "referer": "https://deltastudy.site/",
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",
    };

    // Pass the user's NT auth token if provided
    if (auth_token) {
      const token = auth_token.startsWith("Bearer ")
        ? auth_token
        : `Bearer ${auth_token}`;
      headers["authorization"] = token;
    }

    const upstream = await fetch(url.toString(), {
      method: "GET",
      headers,
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({
        success: false,
        error: `NT API returned ${upstream.status}`,
        detail: errText.substring(0, 200),
      });
    }

    const json = await upstream.json();

    // NT responds with { success: true, data: { id, title, file_url, ... } }
    if (json.success && json.data) {
      const data = json.data;
      return res.status(200).json({
        success: true,
        data: {
          // Normalised fields that content_viewer_screen.dart expects:
          file_url: data.file_url ?? null,
          url: data.file_url ?? null,
          title: data.title ?? "",
          id: data.id,
          is_download: data.is_download,
          file_type: data.file_type,
          // Pass raw data too
          _raw: data,
        },
      });
    }

    // NT returned unexpected shape — pass through
    return res.status(200).json(json);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "NT content-details proxy error",
      message: err.message,
    });
  }
};
