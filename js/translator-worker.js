// Offline ONNX Machine Translation Web Worker (Transformers.js v4.4.0 + Local Self-Hosted ONNX Runtime WASM)
// Zero external CDN dependencies: loads transformers.js and ort-wasm-simd-threaded.asyncify.{mjs,wasm} locally.

import { pipeline, env, LogLevel } from "../vendor/transformers/transformers.js";

env.logLevel = LogLevel.WARNING;
env.useBrowserCache = true;
env.cacheKey = "transformers-cache";

// CRITICAL: Disable blob-URL WASM factory wrapping (`useWasmCache = false`).
// Our Service Worker (`sw.js`) already caches `./vendor/transformers/*` for 100% offline use,
// and wrapping `ort-wasm-simd-threaded.asyncify.mjs` in a `blob:` URL breaks under `COEP: require-corp`
// when crossOriginIsolated is enabled. Also force `numThreads = 1` inside this dedicated Web Worker
// so Emscripten never spawns nested `em-pthread` workers.
env.useWasmCache = false;
env.useFS = false;

const vendorDir = new URL("../vendor/transformers/", import.meta.url).href;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `${vendorDir}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${vendorDir}ort-wasm-simd-threaded.asyncify.wasm`
  };
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

// CRITICAL: Transformers.js v4 requires `localModelPath` to be a URL pathname (not a full `http://...` href),
// because `isValidUrl(localPath, ['http:', 'https:'])` skips local model loading when an http(s) scheme is present.
const localModelsPathname = new URL("../models/translation/", import.meta.url).pathname;
let localTranslationRepos = new Set();

// Keep up to 2 loaded translation pipelines in memory so 2-step Opus pivots don't thrash RAM
const loadedPipelines = new Map();
const MAX_ACTIVE_PIPELINES = 2;

async function getTranslatorPipeline(repo, onProgress) {
  if (loadedPipelines.has(repo)) {
    const existing = loadedPipelines.get(repo);
    loadedPipelines.delete(repo);
    loadedPipelines.set(repo, existing);
    return existing;
  }

  while (loadedPipelines.size >= MAX_ACTIVE_PIPELINES) {
    const [oldestRepo, oldestPipe] = loadedPipelines.entries().next().value;
    loadedPipelines.delete(oldestRepo);
    try {
      await oldestPipe.dispose?.();
    } catch {}
  }

  const hasLocalCopy = localTranslationRepos.has(repo);

  const fileProgress = new Map();
  const pipe = await pipeline("translation", repo, {
    device: "wasm",
    dtype: "q8",
    env: {
      allowLocalModels: hasLocalCopy,
      localModelPath: localModelsPathname,
      allowRemoteModels: true
    },
    progress_callback: (info) => {
      if (info.status === "progress") {
        fileProgress.set(info.file, { loaded: info.loaded || 0, total: info.total || 0 });
        let loadedSum = 0;
        let totalSum = 0;
        for (const v of fileProgress.values()) {
          loadedSum += v.loaded;
          totalSum += v.total;
        }
        onProgress?.({
          repo,
          file: info.file,
          loaded: loadedSum,
          total: totalSum,
          percent: totalSum > 0 ? Math.min(100, Math.round((loadedSum / totalSum) * 100)) : 0
        });
      } else if (info.status === "initiate" || info.status === "download") {
        onProgress?.({ repo, file: info.file, status: info.status, loaded: 0, total: 0 });
      }
    }
  });

  loadedPipelines.set(repo, pipe);
  return pipe;
}

/**
 * Splits multi-paragraph / multi-sentence text into safe chunks (~350 chars max per sentence batch)
 * while preserving paragraph breaks ("\n\n") so MarianMT / M2M100 / NLLB never truncate long transcripts.
 */
function splitIntoParagraphChunks(text, maxChars = 360) {
  const paragraphs = text.split(/\n{2,}/);
  return paragraphs.map((para) => {
    const trimmed = para.trim();
    if (!trimmed) return [];
    if (trimmed.length <= maxChars) return [trimmed];
    const sentences = trimmed.match(/[^.!?।。！？۔؟\n]+[.!?।。！？۔؟\n]*/g) || [trimmed];
    const chunks = [];
    let current = "";
    for (const s of sentences) {
      const piece = s.trim();
      if (!piece) continue;
      if (current && current.length + 1 + piece.length > maxChars) {
        chunks.push(current);
        current = piece;
      } else {
        current = current ? `${current} ${piece}` : piece;
      }
    }
    if (current) chunks.push(current);
    return chunks;
  });
}

async function runPlanOnText(text, plan, reqId) {
  if (!text || !text.trim()) return "";
  if (plan.kind === "same" || !plan.steps?.length) return text;

  const paraChunks = splitIntoParagraphChunks(text);

  const pipes = [];
  for (const step of plan.steps) {
    const pipe = await getTranslatorPipeline(step.repo, (prog) => {
      self.postMessage({ type: "progress", reqId, ...prog });
    });
    pipes.push({ pipe, step });
  }

  self.postMessage({ type: "translating", reqId, label: plan.label });

  const translatedParagraphs = [];
  for (let pi = 0; pi < paraChunks.length; pi++) {
    const chunks = paraChunks[pi];
    if (!chunks.length) {
      translatedParagraphs.push("");
      continue;
    }
    const outChunks = [];
    for (const chunk of chunks) {
      let cur = chunk;
      for (const { pipe, step } of pipes) {
        const inputStr = step.prefix ? `${step.prefix}${cur}` : cur;
        const genOpts = { max_new_tokens: 256 };
        if (step.src_lang) genOpts.src_lang = step.src_lang;
        if (step.tgt_lang) genOpts.tgt_lang = step.tgt_lang;
        const res = await pipe(inputStr, genOpts);
        cur = Array.isArray(res) ? res[0]?.translation_text || "" : res?.translation_text || "";
      }
      outChunks.push(cur.trim());
    }
    translatedParagraphs.push(outChunks.join(" "));

    if (paraChunks.length > 1) {
      self.postMessage({
        type: "partial_translation",
        reqId,
        text: translatedParagraphs.join("\n\n")
      });
    }
  }

  return translatedParagraphs.join("\n\n");
}

self.onmessage = async (event) => {
  const msg = event.data;
  try {
    if (msg.type === "configure") {
      if (Array.isArray(msg.localRepos)) {
        localTranslationRepos = new Set(msg.localRepos);
      }
      self.postMessage({
        type: "configured",
        threads: 1
      });
      return;
    }

    if (msg.type === "preload") {
      const { repos, reqId } = msg;
      for (const repo of repos) {
        await getTranslatorPipeline(repo, (prog) => {
          self.postMessage({ type: "progress", reqId, ...prog });
        });
      }
      self.postMessage({ type: "preloaded", reqId, repos });
      return;
    }

    if (msg.type === "translate") {
      const { reqId, text, plan } = msg;
      const t0 = performance.now();
      const translated = await runPlanOnText(text, plan, reqId);
      self.postMessage({
        type: "translated",
        reqId,
        text: translated,
        ms: Math.round(performance.now() - t0),
        label: plan.label
      });
    }
  } catch (err) {
    console.error("[Translator Worker Error]", err);
    self.postMessage({
      type: "error",
      reqId: msg?.reqId,
      message: err?.message || String(err)
    });
  }
};
