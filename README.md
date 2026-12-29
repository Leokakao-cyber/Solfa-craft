# SolfaCraft

Full-stack Tonic Sol-fa, SATB, and Staff Notation songwriting studio built with React, Vite, Express, and `@google/genai`.

## Project Structure

All app code, configuration, and declared packages live in this single folder:

- `package.json` — all runtime & dev dependencies (`abcjs`, `jspdf`, `docx`, `tesseract.js`, `@google/genai`, `express`, `react`, `vite`, etc.)
- `server.ts` — Express API server (voice transcription, PDF/image/script scanning & balancing, playback arrangement, and Vite dev middleware)
- `src/` — React frontend (Studio, Voice Scan, Scan & PDF, Songbook, offline pitch scan, offline OCR, and Web Audio ensemble engine)
- `public/` — static public assets
- `.env.example` — environment variable template

## Run Locally or in Antigravity

1. Install dependencies (this restores all packages inside `node_modules/`):
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and add your key:
   ```env
   GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
   ```
3. Start the app (port 3000):
   ```bash
   npm run dev
   ```
4. Build for production:
   ```bash
   npm run build
   ```
