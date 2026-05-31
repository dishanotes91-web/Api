# PW Proxy API 🚀

Teen proxy API endpoints jo deltastudy.site ke backend ko wrap karti hain.

---

## 📁 Project Structure

```
pw-proxy-api/
├── api/
│   └── vx/
│       └── pw/
│           ├── live.js        → POST  /api/vx/pw/live
│           ├── notes-att.js   → GET   /api/vx/pw/notes-att
│           └── video.js       → GET   /api/vx/pw/video
├── lib/
│   └── pw.js                  → Shared headers & CORS utility
├── package.json
├── vercel.json
└── README.md
```

---

## 🔌 API Endpoints

### 1️⃣ `/api/vx/pw/live` — Batch Schedule
**Method:** `POST`  
**Body:** `{ "batchId": "6779345c20fa0756e4a7fd08" }`

```bash
curl -X POST https://YOUR-DOMAIN.vercel.app/api/vx/pw/live \
  -H "Content-Type: application/json" \
  -d '{"batchId":"6779345c20fa0756e4a7fd08"}'
```

---

### 2️⃣ `/api/vx/pw/notes-att` — Notes Attachment URL
**Method:** `GET`  
**Query Params:** `BatchId`, `SubjectId`, `ContentId`

```bash
curl "https://YOUR-DOMAIN.vercel.app/api/vx/pw/notes-att\
?BatchId=6779345c20fa0756e4a7fd08\
&SubjectId=688dd9660fb5f084935d611f\
&ContentId=6a1bad071422f1290d94baea"
```

---

### 3️⃣ `/api/vx/pw/video` — Video + DRM Key (Main API)
**Method:** `GET`  
**Query Params:** `batchId`, `childId`, `subjectId`

Ye 3 upstream calls chain karta hai:
- `video-url-details` → mpdUrl
- `kid` → KID from mpdUrl
- `otp` → Decryption key from KID

```bash
curl "https://YOUR-DOMAIN.vercel.app/api/vx/pw/video\
?batchId=6779345c20fa0756e4a7fd08\
&childId=6a1bad071422f1290d94baea\
&subjectId=688dd9660fb5f084935d611f"
```

**Response:**
```json
{
  "success": true,
  "video": {
    "mpdUrl": "https://sec-prod-mediacdn.pw.live/...",
    "source": "1"
  },
  "drm": {
    "kid": "13509f79c0bc2c9b8da1b1dd7e05168a",
    "key": "ace261ac19a571f27c0420ca29493e4c"
  }
}
```

---

## 🚀 Vercel Pe Deploy Kaise Karein

### Option A — GitHub se (Recommended)
1. GitHub pe repo banao aur ye code push karo
2. [vercel.com](https://vercel.com) pe jao → **Add New Project**
3. Apna GitHub repo select karo
4. **Deploy** dabao — bas! ✅

### Option B — Vercel CLI se
```bash
npm i -g vercel
vercel login
vercel --prod
```

---

## ⚙️ vercel.json Notes
- `"regions": ["bom1"]` → Mumbai region (India ke liye fastest)
- `"maxDuration": 30` → Video API ke liye 30s timeout (3 chained calls hain)
