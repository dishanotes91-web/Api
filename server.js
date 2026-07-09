const express = require("express");
const app = express();

// Parse JSON and urlencoded request bodies
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Helper to wrap Vercel style handlers for Express
const vercelHandler = (handlerPath) => {
  const handler = require(handlerPath);
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`Error in handler ${handlerPath}:`, err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: `Internal Server Error: ${err.message}` });
      }
    }
  };
};

// Route mapping
app.all("/api/vx/cors-proxy", vercelHandler("./api/vx/cors-proxy.js"));
app.all("/api/vx/mpd-proxy", vercelHandler("./api/vx/mpd-proxy.js"));
app.all("/api/vx/pw/hls-key", vercelHandler("./api/vx/pw/hls-key.js"));
app.all("/api/vx/pw/hls-proxy", vercelHandler("./api/vx/pw/hls-proxy.js"));
app.all("/api/vx/pw/live", vercelHandler("./api/vx/pw/live.js"));
app.all("/api/vx/pw/notes-att", vercelHandler("./api/vx/pw/notes-att.js"));
app.all("/api/vx/pw/video", vercelHandler("./api/vx/pw/video.js"));
app.all("/api/vx/nt/content-details", vercelHandler("./api/vx/nt/content-details.js"));

// Health check endpoint
app.get("/health", (req, res) => {
  res.status(200).send("OK");
});

// Root route
app.get("/", (req, res) => {
  res.status(200).send("VX Proxy Express Server is running!");
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
