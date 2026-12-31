# TinyASR Offline Voice & Text Translator

100% client-side, privacy-first **Offline Speech-to-Text & Neural Machine Translator** built on **[TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)** (INT4 quantized Zipformer in multi-threaded WebAssembly SIMD) and **Transformers.js / ONNX Runtime Web** (self-hosted locally, zero external CDNs).

Designed to run **both**:
1. **Hosted directly on GitHub Pages**: `https://sumir47.github.io/Offline_Translator-/` (installable as an Offline PWA — once opened and a language pair is cached, works with Wi-Fi completely turned off!).
2. **Locally on any PC (100% Offline / Air-Gapped)**: Run `start-offline-pc.bat` (or `node server.mjs`) — all WebAssembly binaries (`tinyasr*.wasm`, `ort-wasm-simd-threaded.asyncify.wasm`), `Silero VAD`, `TinyLID` (60-language spoken language auto-detection), and `TinyPar` paragraph segmentation are bundled right inside this repo!

---

## ✨ Key Features

- **75+ Spoken Languages via `TelegramMessenger/TinyASR`**:
  - Live streaming microphone speech recognition (`16 kHz AudioWorklet` + `Silero VAD` + two-pass full-context Zipformer decoding).
  - Automatic spoken language detection (`TinyLID`) across 60+ languages, or manual selection from all 37 official `.tzf.gz` INT4 packs (~30–38 MB each).
  - Local Audio & Video file drag-and-drop transcription (`10×–30×` faster than real-time) with clickable word-level timestamp playback and `.SRT` subtitle export.
- **100% Offline Neural Machine Translation (70+ Target Languages)**:
  - **Smart Auto / Compact Opus-MT (`~85–95 MB` INT8 ONNX)**: Fast, low-RAM quantized pairs + multilingual-to-English (`Xenova/opus-mt-mul-en`) + 2-step offline pivot.
  - **Universal M2M-100 (`~470 MB` INT8 ONNX)**: Direct many-to-many offline translation across 100 languages without an English pivot.
  - **Universal NLLB-200 (`~1.1 GB` INT8 ONNX)**: Covers all 200 FLORES-200 languages & regional scripts matching TinyASR.
  - **Browser Built-in AI (`self.Translator`)**: Optional 0 MB hardware-accelerated path in Chrome/Edge with automatic ONNX fallback.
- **True Offline Architecture (GitHub.io + Local PC)**:
  - **Zero External CDN Scripts**: `vendor/tinyasr/` and `vendor/transformers/` self-host every `.js`, `.mjs`, and `.wasm` binary inside the repository (all files under 28 MB, GitHub-safe!).
  - **Service Worker (`sw.js`)**: Precaches the entire app shell + WASM runtimes for offline startup AND injects `COOP` / `COEP` headers so multi-threaded `SharedArrayBuffer` WebAssembly works on static GitHub Pages.
  - **3-Tier Offline Model Storage**: Checks **IndexedDB / Browser Cache** → **Local PC `./models/` folder** → **Hugging Face Hub** (with 1-click **`⚡ Cache Pair Offline`**, manual **`.tzf.gz` PC file import/export**, and storage manager).
  - **Offline Text-to-Speech (`🔊 Speak`)**: Reads translations aloud offline using OS `speechSynthesis` voices.

---

## 🚀 1. Host on GitHub Pages (`sumir47/Offline_Translator-`)

Every file in this repository is under 28 MB (total ~38 MB), so it pushes cleanly to standard GitHub without Git LFS:

```bash
git init
git add .
git commit -m "Initial commit: TinyASR Offline Voice & Text Translator"
git branch -M main
git remote add origin https://github.com/sumir47/Offline_Translator-.git
git push -u origin main
```

Then on GitHub:
1. Open **`https://github.com/sumir47/Offline_Translator-/settings/pages`**.
2. Under **Build and deployment → Source**, choose **GitHub Actions** (uses the included `.github/workflows/deploy-pages.yml`) *or* **Deploy from a branch** (`main` / `/ (root)`).
3. Your live app will be available at:
   **`https://sumir47.github.io/Offline_Translator-/`**
4. Open the URL once, click **`⚡ Cache Pair Offline`** (and optionally **`⬇ Install Offline App`** in the header) — from then on it works **100% offline** even with no internet!

---

## 💻 2. Run Locally on PC (100% Offline)

### Option A: One-Click Local Start (Downloads & Caches Models Once in Browser)
Double-click **`start-offline-pc.bat`** (or run `node server.mjs --open`) and it will automatically start the local server and open:
```text
http://localhost:8765
```
Click **`⚡ Cache Pair Offline`** once while online (or import `.tzf.gz` files via **`📦 Offline Models → Import Local .tzf / .tzf.gz from PC`**). Disconnect Wi-Fi anytime — everything runs locally on your PC CPU!

### Option B: Air-Gapped / Portable USB Bundle (Pre-Download Models to `./models/` on Disk)
To pre-download TinyASR `.tzf.gz` speech packs and quantized ONNX translation models directly into `./models/` on your PC disk (so even a brand-new browser with empty cache works offline immediately):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\download-offline-models.ps1
```
*(Note: `.gitignore` automatically ignores `./models/*.tzf.gz` and `./models/translation/` so local multi-hundred-MB weight caches won't interfere with pushing to GitHub Pages.)*

---

## 🙏 Credits & Licenses

- Speech Recognition Engine & Models: **[TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)** / **[dkaraush/tinyasr](https://github.com/dkaraush/tinyasr)**
- On-Device ONNX Translation Runtime: **[@huggingface/transformers](https://github.com/huggingface/transformers.js)** + **OPUS-MT / M2M-100 / NLLB-200**
