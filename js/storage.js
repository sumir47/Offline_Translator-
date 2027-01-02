// Offline Model Storage Manager (IndexedDB for TinyASR .tzf.gz packs + Cache Storage inspection for Transformers.js)

import { HF_TINYASR_BASE } from "./languages.js";

const DB_NAME = "tinyasr-offline-translator-db";
const DB_VERSION = 1;
const STORE_ASR = "asr_packs";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ASR)) {
        db.createObjectStore(STORE_ASR, { keyPath: "file" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function gunzipBuffer(buf) {
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  return new Response(
    new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))
  ).arrayBuffer();
}

export async function gzipBufferIfPlain(buf) {
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b) return buf;
  if (typeof CompressionStream === "function") {
    return new Response(
      new Blob([buf]).stream().pipeThrough(new CompressionStream("gzip"))
    ).arrayBuffer();
  }
  return buf;
}

export async function getCachedAsrRecord(file) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ASR, "readonly");
      const req = tx.objectStore(STORE_ASR).get(file);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("[Storage] IndexedDB read failed:", err);
    return null;
  }
}

export async function saveAsrRecord(file, gzBytes, source = "huggingface") {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ASR, "readwrite");
      tx.objectStore(STORE_ASR).put({
        file,
        gzBytes,
        sizeBytes: gzBytes.byteLength,
        savedAt: Date.now(),
        source
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("[Storage] IndexedDB write failed:", err);
  }
}

export async function deleteCachedAsrPack(file) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ASR, "readwrite");
    tx.objectStore(STORE_ASR).delete(file);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listCachedAsrPacks() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ASR, "readonly");
      const req = tx.objectStore(STORE_ASR).openCursor();
      const items = [];
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const { file, sizeBytes, savedAt, source } = cursor.value;
          items.push({ file, sizeBytes, savedAt, source });
          cursor.continue();
        } else {
          resolve(items);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function fetchLocalManifest() {
  try {
    const res = await fetch("./models/local-manifest.json", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if ((data.asr?.length || data.translation?.length) || !["localhost", "127.0.0.1"].includes(location.hostname)) {
        return data;
      }
    }
  } catch {}
  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    try {
      const localRes = await fetch("./models/local-manifest.local.json", { cache: "no-store" });
      if (localRes.ok) return await localRes.json();
    } catch {}
  }
  return { asr: [], translation: [] };
}

async function streamFetchWithProgress(url, expectedBytes, onProgress) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${res.statusText}) for ${url}`);
  }
  const total = Number(res.headers.get("content-length")) || expectedBytes || 0;
  if (!res.body) {
    const buf = await res.arrayBuffer();
    onProgress?.(buf.byteLength, total || buf.byteLength);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  onProgress?.(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.(loaded, total);
  }
  return new Blob(chunks).arrayBuffer();
}

/**
 * 3-Tier Offline Loader for TinyASR .tzf Packs:
 * 1. Browser IndexedDB ('asr_packs') -> works 100% offline on GitHub Pages & PC
 * 2. Local './models/<file>.gz' or './models/<file>' -> works 100% offline on air-gapped PC
 * 3. Hugging Face 'TelegramMessenger/TinyASR' -> streams & saves into IndexedDB for permanent offline reuse
 */
export async function loadOrDownloadAsrPack(modelObj, { localManifest, onStage, onProgress } = {}) {
  const { file, mb } = modelObj;
  const expectedBytes = Math.round((mb || 34) * 1e6);

  // Tier 1: IndexedDB
  const cached = await getCachedAsrRecord(file);
  if (cached?.gzBytes) {
    onStage?.("Unpacking offline cached speech model…");
    return await gunzipBuffer(cached.gzBytes);
  }

  // Tier 2: Local ./models/ directory (when listed in local-manifest.json or running on localhost PC)
  const isLocalHost = ["localhost", "127.0.0.1"].includes(location.hostname);
  const inLocalManifest = localManifest?.asr?.includes(file) || localManifest?.asr?.includes(file + ".gz");
  if (inLocalManifest || isLocalHost) {
    for (const candidate of [`./models/${file}.gz`, `./models/${file}`]) {
      try {
        onStage?.(`Checking local PC disk (${candidate})…`);
        const raw = await streamFetchWithProgress(candidate, expectedBytes, onProgress);
        // Verify it's not an HTML fallback 404 page
        const head = new Uint8Array(raw, 0, Math.min(5, raw.byteLength));
        const looksHtml = head[0] === 0x3c; // '<'
        if (!looksHtml && raw.byteLength > 1024 * 100) {
          const gz = await gzipBufferIfPlain(raw);
          await saveAsrRecord(file, gz, "local-disk");
          onStage?.("Unpacking local speech model…");
          return await gunzipBuffer(raw);
        }
      } catch {
        // Proceed to next candidate / Tier 3
      }
    }
  }

  // Tier 3: Hugging Face TelegramMessenger/TinyASR
  if (!navigator.onLine) {
    throw new Error(
      `Offline: "${file}" is not cached yet. Connect to the internet once to download it, or import "${file}.gz" from disk in Offline Models.`
    );
  }
  const remoteUrl = `${HF_TINYASR_BASE}${file}.gz`;
  onStage?.(`Downloading ${modelObj.name} from TelegramMessenger/TinyASR…`);
  const gzBytes = await streamFetchWithProgress(remoteUrl, expectedBytes, onProgress);
  await saveAsrRecord(file, gzBytes, "huggingface");
  onStage?.("Unpacking speech model…");
  return await gunzipBuffer(gzBytes);
}

/**
 * Allows PC users to manually import a downloaded `.tzf.gz` or `.tzf` file from disk into IndexedDB
 */
export async function importLocalAsrFile(fileInputFile) {
  const name = fileInputFile.name.replace(/\.gz$/i, "");
  if (!name.endsWith(".tzf")) {
    throw new Error("Please select a valid TinyASR .tzf or .tzf.gz model file.");
  }
  const raw = await fileInputFile.arrayBuffer();
  const gz = await gzipBufferIfPlain(raw);
  await saveAsrRecord(name, gz, "manual-import");
  return name;
}

export async function exportCachedAsrFile(file) {
  const rec = await getCachedAsrRecord(file);
  if (!rec?.gzBytes) throw new Error(`Model ${file} is not in IndexedDB cache.`);
  const blob = new Blob([rec.gzBytes], { type: "application/gzip" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${file}.gz`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/**
 * Inspects Browser Cache Storage ('transformers-cache') to list offline-cached ONNX translation models
 */
export async function listCachedTranslationModels() {
  if (!("caches" in window)) return [];
  try {
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    const byRepo = new Map();
    for (const req of keys) {
      const u = req.url;
      // Matches huggingface.co/<org>/<repo>/resolve/... or local /models/translation/<org>/<repo>/...
      const hfMatch = u.match(/huggingface\.co\/([^/]+\/[^/]+)\/resolve\//);
      const localMatch = u.match(/\/models\/translation\/([^/]+\/[^/]+)\//);
      const repo = hfMatch?.[1] || localMatch?.[1];
      if (!repo) continue;
      const entry = byRepo.get(repo) || { repo, files: 0, hasOnnx: false };
      entry.files += 1;
      if (u.endsWith(".onnx")) entry.hasOnnx = true;
      byRepo.set(repo, entry);
    }
    return [...byRepo.values()].filter((e) => e.hasOnnx);
  } catch {
    return [];
  }
}

export async function deleteCachedTranslationModel(repo) {
  if (!("caches" in window)) return;
  const cache = await caches.open("transformers-cache");
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter((req) => req.url.includes(`/${repo}/`))
      .map((req) => cache.delete(req))
  );
}

export async function getStorageSummary() {
  if (!navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      usedMb: ((est.usage || 0) / 1e6).toFixed(1),
      quotaMb: ((est.quota || 0) / 1e6).toFixed(0)
    };
  } catch {
    return null;
  }
}
