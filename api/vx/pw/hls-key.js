// ─── /api/vx/pw/hls-key ─────────────────────────────────────────────────────
// GET ?videoKey=... or ?keyUrl=...
// Fetches AES-128 HLS decryption key and returns raw 16-byte key
// ─────────────────────────────────────────────────────────────────────────────

const { setCors } = require("../../../lib/pw");

const INIT_DATA =
  "query_id=AAFLWuV_AwAAAEta5X_3qb_2&user=%7B%22id%22%3A8588188235%2C%22first_name%22%3A%22Zyrox%20Official%22%2C%22last_name%22%3A%22%22%2C%22username%22%3A%22Official_zyrox%22%2C%22language_code%22%3A%22en%22%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%5C%2F%5C%2Ft.me%5C%2Fi%5C%2Fuserpic%5C%2F320%5C%2FpQ059bLbhG3leut6tQI7cDC5-9zSRI-4Jytk8yFL1BiL3B48veJOVfXTI0aYsW5E.svg%22%7D&auth_date=1782475421&signature=tISDYdxuAYpJY1PnXn2faQrRPrMvGTbIOlbFEW0f8JbCgfu0QOuNXMvLbZKtX8qBFyRMMxH_XEae2dLWu00PCg&hash=fcc32d42fdf01da280c3f16add7d7e25a92bf36f09440b67257423dbfa9b74bd";

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") return res.status(200).end();

  const { videoKey, keyUrl, token } = req.query;
  if (!videoKey && !keyUrl) {
    return res.status(400).json({ success: false, error: "Missing videoKey or keyUrl" });
  }

  // Pimaxer / Generic HLS Key Proxying (GET with Referer/Origin headers)
  if (keyUrl) {
    let targetKeyUrl = keyUrl;
    if (targetKeyUrl && !targetKeyUrl.startsWith("http://") && !targetKeyUrl.startsWith("https://")) {
      try {
        targetKeyUrl = Buffer.from(targetKeyUrl, "base64").toString("utf-8");
      } catch (e) {
        return res.status(400).json({ success: false, error: "Invalid encoded keyUrl" });
      }
    }
    try {
      const isPenpencil = targetKeyUrl.includes("penpencil") || targetKeyUrl.includes("pw.live");
      
      const fetchHeaders = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Referer": isPenpencil ? "https://www.pw.live/" : "https://deltastudy.site/",
        "Origin": isPenpencil ? "https://www.pw.live" : "https://deltastudy.site",
      };

      const clientIp = req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || req.socket.remoteAddress;
      if (clientIp) {
        fetchHeaders["X-Forwarded-For"] = clientIp;
        fetchHeaders["True-Client-IP"] = clientIp.split(",")[0].trim();
      }

      if (isPenpencil) {
        fetchHeaders["client-id"] = "5eb393ee95fab7468a79d189";
        fetchHeaders["client-type"] = "WEB";
        fetchHeaders["client-version"] = "4.6.5";
        fetchHeaders["x-sdk-version"] = "0.0.20";

        const authToken = token || "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJtb2JpbGUiOiI4MTA5OTQ0NzExIiwibmFtZSI6IkJoYXZpc2h5IiwiaWF0IjoxNzgzMjMxMjkwLCJleHAiOjE3OTEwMDcyOTB9.rO0xDMRjO-dAOMzwGEq0eY12qNiKpWUEvqB-KU5Ry7Q";
        fetchHeaders["authorization"] = authToken;
      }

      const keyRes = await fetch(targetKeyUrl, {
        method: "GET",
        headers: fetchHeaders,
      });

      if (!keyRes.ok) {
        return res
          .status(keyRes.status)
          .json({ success: false, error: `Key fetch from proxy failed: ${keyRes.status}` });
      }

      const buffer = await keyRes.arrayBuffer();
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Length", buffer.byteLength);
      res.setHeader("Access-Control-Allow-Origin", "*");
      return res.status(200).send(Buffer.from(buffer));
    } catch (err) {
      return res
        .status(500)
        .json({ success: false, error: `Key proxy request failed: ${err.message}` });
    }
  }

  // StudyRatna HLS Key Decryption (POST using credentials)
  try {
    const keyEndpoint = `https://api-lite.studyratna.org/V1/pw/keys/hls/${videoKey}`;
    const keyRes = await fetch(keyEndpoint, {
      method: "POST",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "x-init-data": INIT_DATA,
        Authorization: `tma ${INIT_DATA}`,
      },
    });

    if (!keyRes.ok) {
      return res
        .status(keyRes.status)
        .json({ success: false, error: `Key fetch failed: ${keyRes.status}` });
    }

    const buffer = await keyRes.arrayBuffer();
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", buffer.byteLength);
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, error: `Key proxy error: ${err.message}` });
  }
};
