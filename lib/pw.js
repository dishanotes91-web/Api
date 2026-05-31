// ─── Shared config for all PW proxy calls ───────────────────────────────────

const BASE_URL = "https://apiserver.deltastudy.site";

const PW_HEADERS = {
  accept: "*/*",
  "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
  origin: "https://deltastudy.site",
  referer: "https://deltastudy.site/",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
};

// CORS headers — har response mein lagenge
function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

module.exports = { BASE_URL, PW_HEADERS, setCors };
