// Main Application Controller for TinyASR Offline Voice & Text Translator
// Integrates TelegramMessenger/TinyASR (WASM SIMD + Silero VAD + TinyLID + TinyPar) with Offline ONNX Neural Translation.

import {
  TINYASR_MODELS,
  MODEL_OF,
  TARGET_LANGUAGES,
  baseLang,
  isRtlLang,
  langDisplayName,
  tinyAsrCodeForModel,
  resolveTranslationPlan
} from "./languages.js";

import {
  gunzipBuffer,
  getCachedAsrRecord,
  listCachedAsrPacks,
  deleteCachedAsrPack,
  fetchLocalManifest,
  loadOrDownloadAsrPack,
  importLocalAsrFile,
  exportCachedAsrFile,
  listCachedTranslationModels,
  deleteCachedTranslationModel,
  getStorageSummary
} from "./storage.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

// ---- State ----
let asrWorker = null;
let lidWorker = null;
let lidLangs = null;
let lidSeq = 0;
const lidWait = {};

let mtWorker = null;
let mtReqSeq = 0;
let activeMtReqId = 0;
const mtPreloadWait = new Map();

let asrReady = false;
let localManifest = { asr: [], translation: [] };
const loadedInWorker = {}; // file -> boolean
const loadingInWorker = {}; // file -> { promise, resolve, reject }

let recording = null;
let recAudio = [];
let fileMode = false;
let editMode = false;

let paras = [[]]; // array of word-arrays per paragraph
let paraSrc = [null]; // blob URL per paragraph
let frozenWords = [];
let openWords = [];
let tailWords = [];

let activeSpokenLang = "en";
let lastTranslatedText = "";
let currentTranslatedOutput = "";
let translateDebounceTimer = null;
let deferredPwaPrompt = null;

// TinyLID confidence schedule: [secondsOfActiveSpeech, minProbability]
const LID_AT = [
  [1, 0.85],
  [2, 0.75],
  [5, 0.6],
  [10, 0.6],
  [20, 0.6]
];
const LID_MOVE = 0.4;

const threads =
  self.crossOriginIsolated && typeof SharedArrayBuffer === "function"
    ? Math.min(4, navigator.hardwareConcurrency || 1)
    : 1;

// ---- Theme & Network Badges ----
function initTheme() {
  const saved = localStorage.getItem("offline_translator.theme");
  if (saved === "light") document.documentElement.dataset.theme = "light";
  $("themeBtn").onclick = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    if (next === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    localStorage.setItem("offline_translator.theme", next);
  };
}

function updateNetworkBadge() {
  const badge = $("netBadge");
  const txt = $("netText");
  if (navigator.onLine) {
    badge.className = "badge online";
    txt.textContent = "Online · Auto-Caching Offline";
  } else {
    badge.className = "badge offline";
    txt.textContent = "Offline Mode · 100% On-Device";
  }
}
window.addEventListener("online", updateNetworkBadge);
window.addEventListener("offline", updateNetworkBadge);

// PWA Install Button
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPwaPrompt = e;
  $("installPwaBtn").hidden = false;
});
$("installPwaBtn").onclick = async () => {
  if (!deferredPwaPrompt) return;
  deferredPwaPrompt.prompt();
  await deferredPwaPrompt.userChoice;
  deferredPwaPrompt = null;
  $("installPwaBtn").hidden = true;
};

function setStatus(html) {
  $("statusText").innerHTML = html;
}

function showProgress(title, loaded, total) {
  const banner = $("progressBanner");
  banner.hidden = false;
  $("progressTitle").textContent = title;
  if (total > 0) {
    const pct = Math.min(100, Math.round((loaded / total) * 100));
    $("progressFill").style.width = `${pct}%`;
    $("progressDetail").textContent = `${(loaded / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB (${pct}%)`;
  } else {
    $("progressFill").style.width = "35%";
    $("progressDetail").textContent = loaded > 0 ? `${(loaded / 1e6).toFixed(1)} MB` : "Working…";
  }
}

function hideProgress() {
  $("progressBanner").hidden = true;
  $("progressFill").style.width = "0%";
}

// ---- Language Helpers & Selectors ----
function savedLang() {
  try {
    const l = localStorage.getItem("tinyasr.lang");
    return l && l in MODEL_OF ? l : null;
  } catch {
    return null;
  }
}

function lastLang() {
  const s = savedLang();
  if (s) return s;
  const ui = (navigator.language || "en").slice(0, 2).toLowerCase();
  return ui in MODEL_OF ? ui : "en";
}

function saveLang(l) {
  try {
    localStorage.setItem("tinyasr.lang", l);
  } catch {}
}

function isAutoLang() {
  return $("asrModelSelect").value === "auto";
}

function currentSourceLang() {
  return isAutoLang() ? activeSpokenLang || lastLang() : $("srcLangSelect").value;
}

function currentTargetLang() {
  return $("tgtLangSelect").value;
}

async function refreshPairBadges() {
  const src = currentSourceLang();
  const tgt = currentTargetLang();
  const engine = $("mtEngineSelect").value;

  $("detectedLangBadge").textContent = isAutoLang()
    ? `Auto (${langDisplayName(src)})`
    : langDisplayName(src);
  $("targetLangBadge").textContent = langDisplayName(tgt);

  $("sourceTextarea").dir = isRtlLang(src) ? "rtl" : "auto";
  $("translationView").dir = isRtlLang(tgt) ? "rtl" : "auto";

  const plan = resolveTranslationPlan(src, tgt, engine === "browser-ai" ? "auto" : engine);
  $("mtPlanLabel").textContent =
    engine === "browser-ai" ? "Browser AI + ONNX Fallback" : plan.label;

  // Check if active ASR model pack is already cached in IndexedDB
  const mi = isAutoLang() ? MODEL_OF[baseLang(src)] ?? 0 : Number($("asrModelSelect").value);
  const modelObj = TINYASR_MODELS[mi];
  if (modelObj) {
    const rec = await getCachedAsrRecord(modelObj.file);
    const localHas =
      localManifest.asr?.includes(modelObj.file) ||
      localManifest.asr?.includes(modelObj.file + ".gz");
    $("srcPackStatus").textContent =
      rec || localHas ? "✓ Cached Offline" : `~${modelObj.mb} MB on first use`;
  }
}

function populateSelectors() {
  const asrSel = $("asrModelSelect");
  asrSel.innerHTML = `<option value="auto">✨ Auto-Detect Spoken Language (TinyLID)</option>`;
  TINYASR_MODELS.forEach((m, idx) => {
    asrSel.insertAdjacentHTML(
      "beforeend",
      `<option value="${idx}">${esc(m.name)} (${m.mb} MB)</option>`
    );
  });
  asrSel.value = "auto";

  const tgtSel = $("tgtLangSelect");
  tgtSel.innerHTML = TARGET_LANGUAGES.map(
    (code) => `<option value="${code}">${esc(langDisplayName(code))}</option>`
  ).join("");

  const savedTgt = localStorage.getItem("offline_translator.tgt") || "en";
  tgtSel.value = TARGET_LANGUAGES.includes(savedTgt) ? savedTgt : "en";

  const savedEngine = localStorage.getItem("offline_translator.engine") || "auto";
  if ([...$("mtEngineSelect").options].some((o) => o.value === savedEngine)) {
    $("mtEngineSelect").value = savedEngine;
  }

  activeSpokenLang = lastLang();
  // If browser UI & spoken lang default to English, pick Hindi or Spanish as helpful default target unless saved
  if (!localStorage.getItem("offline_translator.tgt") && baseLang(activeSpokenLang) === "en") {
    tgtSel.value = "hi";
  }

  fillSourceVariants();
}

function fillSourceVariants() {
  const srcSel = $("srcLangSelect");
  if (isAutoLang()) {
    srcSel.hidden = true;
    activeSpokenLang = lastLang();
    refreshPairBadges();
    return;
  }
  srcSel.hidden = false;
  const M = TINYASR_MODELS[Number($("asrModelSelect").value)];
  const prev = srcSel.value;
  srcSel.innerHTML = M.langs
    .map((l) => `<option value="${l}">${esc(langDisplayName(l))}</option>`)
    .join("");
  srcSel.value = M.langs.includes(prev) ? prev : M.langs[0];
  activeSpokenLang = srcSel.value;
  refreshPairBadges();
}

$("asrModelSelect").addEventListener("change", () => {
  fillSourceVariants();
  if (getPlainSourceText().trim() && $("autoTranslateChk").checked) {
    scheduleTranslation(true);
  }
});

$("srcLangSelect").addEventListener("change", () => {
  const t = $("srcLangSelect").value;
  activeSpokenLang = t;
  if (t.includes("-")) {
    try {
      localStorage.setItem("tinyasr.variant." + baseLang(t), t);
    } catch {}
  }
  refreshPairBadges();
  if (getPlainSourceText().trim() && $("autoTranslateChk").checked) {
    scheduleTranslation(true);
  }
});

$("tgtLangSelect").addEventListener("change", () => {
  localStorage.setItem("offline_translator.tgt", $("tgtLangSelect").value);
  refreshPairBadges();
  if (getPlainSourceText().trim()) {
    scheduleTranslation(true);
  }
});

$("mtEngineSelect").addEventListener("change", () => {
  localStorage.setItem("offline_translator.engine", $("mtEngineSelect").value);
  refreshPairBadges();
  if (getPlainSourceText().trim()) {
    scheduleTranslation(true);
  }
});

// Swap Source <-> Target Languages
$("swapLangsBtn").onclick = () => {
  const oldSrc = currentSourceLang();
  const oldTgt = currentTargetLang();
  const newSrcBase = baseLang(oldTgt);

  // Switch ASR selector to the pack containing oldTgt if available
  if (newSrcBase in MODEL_OF && MODEL_OF[newSrcBase] >= 0) {
    $("asrModelSelect").value = String(MODEL_OF[newSrcBase]);
    fillSourceVariants();
    const M = TINYASR_MODELS[MODEL_OF[newSrcBase]];
    const matchingVariant = M.langs.find((l) => l === oldTgt || baseLang(l) === newSrcBase);
    if (matchingVariant) {
      $("srcLangSelect").value = matchingVariant;
      activeSpokenLang = matchingVariant;
    }
  }

  // Switch target language to oldSrc
  const targetMatch =
    TARGET_LANGUAGES.find((l) => l === oldSrc) ||
    TARGET_LANGUAGES.find((l) => baseLang(l) === baseLang(oldSrc));
  if (targetMatch) {
    $("tgtLangSelect").value = targetMatch;
    localStorage.setItem("offline_translator.tgt", targetMatch);
  }

  // If we already had a translation, move translated text into editable source for immediate back-translation
  if (currentTranslatedOutput.trim() && !recording) {
    setEditMode(true);
    $("sourceTextarea").value = currentTranslatedOutput.trim();
    updateSourceStats();
    scheduleTranslation(true);
  } else {
    refreshPairBadges();
  }
};

// ---- TinyASR & TinyLID WebAssembly Engine Boot ----
function createInlineWorker(scriptElemId) {
  const blob = new Blob(
    [$("threads-src").textContent, "\n", $(scriptElemId).textContent],
    { type: "text/javascript" }
  );
  const url = URL.createObjectURL(blob);
  const w = new Worker(url);
  const release = () => URL.revokeObjectURL(url);
  w.addEventListener("message", release, { once: true });
  w.addEventListener("error", release, { once: true });
  return w;
}

async function fetchArrayBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.arrayBuffer();
}

async function fetchCoreGzippedModel(basePath) {
  try {
    const gz = await fetchArrayBuffer(`${basePath}.gz`);
    return await gunzipBuffer(gz);
  } catch {
    const plain = await fetchArrayBuffer(basePath);
    return await gunzipBuffer(plain);
  }
}

async function pickTinyAsrWasm(baseName) {
  const prefix = "./vendor/tinyasr/";
  try {
    const relaxed = await fetchArrayBuffer(`${prefix}${baseName}-relaxed.wasm`);
    if (relaxed && WebAssembly.validate(relaxed)) return relaxed;
  } catch {}
  return fetchArrayBuffer(`${prefix}${baseName}.wasm`);
}

async function bootLidEngine() {
  const [wasm, model, mt] = await Promise.all([
    pickTinyAsrWasm("tinyasr"),
    fetchCoreGzippedModel("./models/tinylid.bin"),
    threads > 1 ? pickTinyAsrWasm("tinyasr-mt").catch(() => null) : Promise.resolve(null)
  ]);
  lidWorker = createInlineWorker("lid-src");
  lidWorker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === "ready") {
      lidLangs = m.langs;
    } else if (m.type === "probs") {
      lidWait[m.id]?.(m.probs);
      delete lidWait[m.id];
    }
  };
  const transfers = [wasm, model].concat(mt ? [mt] : []);
  lidWorker.postMessage(
    { type: "init", wasm, model, mt, threads, helper: $("helper-src").textContent },
    transfers
  );
}

function bootTranslationWorker() {
  mtWorker = new Worker(new URL("./translator-worker.js", import.meta.url), {
    type: "module"
  });
  mtWorker.onmessage = onTranslationWorkerMessage;
  mtWorker.onerror = (err) => {
    console.error("[MT Worker Error]", err);
    $("transStats").textContent = "Translation worker error: " + (err.message || "check console");
  };
  mtWorker.postMessage({
    type: "configure",
    localRepos: localManifest.translation || []
  });
}

async function bootAll() {
  initTheme();
  updateNetworkBadge();
  localManifest = await fetchLocalManifest();
  populateSelectors();
  bootTranslationWorker();

  bootLidEngine().catch((err) => console.warn("[TinyLID] Optional LID warning:", err));

  const [wasm, vad, para, mt] = await Promise.all([
    pickTinyAsrWasm("tinyasr"),
    fetchCoreGzippedModel("./models/silero_vad.onnx"),
    fetchCoreGzippedModel("./models/tinypar.tpar").catch(() => null),
    threads > 1 ? pickTinyAsrWasm("tinyasr-mt").catch(() => null) : Promise.resolve(null)
  ]);

  asrWorker = createInlineWorker("worker-src");
  asrWorker.onmessage = onAsrWorkerMessage;
  const transfers = [wasm, vad].concat(para ? [para] : []).concat(mt ? [mt] : []);
  asrWorker.postMessage(
    {
      type: "init",
      wasm,
      vad,
      para,
      mt,
      threads,
      helper: $("helper-src").textContent
    },
    transfers
  );
}

function setControlsBusy(isBusy) {
  ["micBtn", "asrModelSelect", "srcLangSelect", "audioFileInput"].forEach((id) => {
    $(id).disabled = isBusy;
  });
  $("fileLabel").classList.toggle("disabled", isBusy);
}

async function ensureAsrModelLoaded(modelIndex) {
  const M = TINYASR_MODELS[modelIndex];
  if (!M) throw new Error("Invalid TinyASR model selection.");
  if (loadedInWorker[M.file]) return;
  if (loadingInWorker[M.file]) return loadingInWorker[M.file].promise;

  let resolveFn, rejectFn;
  const promise = new Promise((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  loadingInWorker[M.file] = { promise, resolve: resolveFn, reject: rejectFn };

  try {
    const unpackedBuf = await loadOrDownloadAsrPack(M, {
      localManifest,
      onStage: (msg) => showProgress(msg, 0, 0),
      onProgress: (loaded, total) =>
        showProgress(`Speech Pack: ${M.name}`, loaded, total)
    });
    showProgress(`Initializing ${M.name} in TinyASR WASM…`, 1, 1);
    asrWorker.postMessage({ type: "model", file: M.file, buf: unpackedBuf }, [unpackedBuf]);
    await promise;
    refreshPairBadges();
  } catch (err) {
    delete loadingInWorker[M.file];
    hideProgress();
    throw err;
  }
}

function onAsrWorkerMessage(ev) {
  const m = ev.data;
  if (m.type === "ready") {
    asrReady = true;
    setControlsBusy(false);
    $("wasmBadge").textContent = `🚀 WASM SIMD · ${m.threads} Thread${m.threads > 1 ? "s" : ""}`;
    setStatus(
      `Ready (${m.threads} WASM thread${m.threads > 1 ? "s" : ""}). Speak, drop an audio/video file, or type text — 100% on-device.`
    );
  } else if (m.type === "loaded") {
    loadedInWorker[m.file] = true;
    hideProgress();
    loadingInWorker[m.file]?.resolve();
    delete loadingInWorker[m.file];
  } else if (m.type === "error") {
    hideProgress();
    setStatus(`TinyASR Error: ${esc(m.text)}`);
    for (const k of Object.keys(loadingInWorker)) {
      loadingInWorker[k]?.reject(new Error(m.text));
      delete loadingInWorker[k];
    }
  } else if (m.type === "events") {
    if (m.reset) {
      paras[paras.length - 1].length = 0;
      openWords = [];
      tailWords = [];
      rebuildFrozenDom();
    }
    let committedOrReplaced = false;
    for (const e of m.ev) {
      if (e.type === "commit") {
        paras[paras.length - 1].push(...e.words);
        rebuildFrozenDom();
        openWords = [];
        tailWords = [];
        committedOrReplaced = true;
      } else if (e.type === "replace") {
        const cur = paras[paras.length - 1];
        cur.splice(0, cur.length, ...e.words);
        rebuildFrozenDom();
        openWords = [];
        tailWords = [];
        committedOrReplaced = true;
      } else if (e.type === "partial") {
        openWords = e.open || [];
        tailWords = e.tail || [];
      }
    }
    renderTranscript();
    if ($("autoTranslateChk").checked) {
      if (committedOrReplaced) {
        scheduleTranslation(true);
      } else if (openWords.length) {
        scheduleTranslation(false);
      }
    }
  } else if (m.type === "stopped") {
    if ($("autoTranslateChk").checked && getPlainSourceText().trim()) {
      scheduleTranslation(true);
    }
  } else if (m.type === "progress") {
    const pct = Math.round(100 * m.done);
    setStatus(`Transcribing file… <strong>${pct}%</strong>`);
  } else if (m.type === "filedone") {
    if (m.lang) {
      activeSpokenLang = m.lang;
      refreshPairBadges();
    }
    const speed = m.rtf > 0 ? `${(1 / m.rtf).toFixed(1)}× faster than real-time` : "complete";
    setStatus(
      `Transcription done (${esc(langDisplayName(m.lang || activeSpokenLang))}, ${speed}). Click any word to seek audio.`
    );
    setControlsBusy(false);
    if ($("autoTranslateChk").checked && getPlainSourceText().trim()) {
      scheduleTranslation(true);
    }
  }
}

// ---- Transcript Rendering & Word-Level Audio Sync ----
const frozenSpan = document.createElement("span");
const openSpan = document.createElement("span");
const tailSpan = document.createElement("span");
tailSpan.className = "tail-words";

let autoScrollTranscript = true;
$("transcriptView").addEventListener("scroll", () => {
  const el = $("transcriptView");
  autoScrollTranscript = el.scrollTop + el.clientHeight >= el.scrollHeight - 40;
});

function wordsToHtml(ws, paraIdx) {
  const clickable = paraIdx !== undefined && paraSrc[paraIdx];
  return ws
    .map((w, i) => {
      if (w.text === "\n" || w.text === "\n\n") return w.text;
      const space = i && !w.join ? " " : "";
      const startSec = typeof w.start === "number" ? w.start.toFixed(2) : "0.00";
      return (
        space +
        (clickable
          ? `<span class="w click" data-t="${startSec}" data-p="${paraIdx}">${esc(w.text)}</span>`
          : esc(w.text))
      );
    })
    .join("");
}

function wordsToPlain(ws) {
  return ws
    .map((w, i) => {
      if (w.text === "\n" || w.text === "\n\n") return w.text;
      return (i && !w.join ? " " : "") + w.text;
    })
    .join("");
}

function rebuildFrozenDom() {
  frozenWords = paras.flat();
  frozenSpan.innerHTML = paras
    .map((p, i) => (p.length ? wordsToHtml(p, i) : null))
    .filter((x) => x !== null)
    .join("\n\n");
}

function renderTranscript() {
  if (editMode) return;
  const view = $("transcriptView");
  if (!frozenWords.length && !openWords.length && !tailWords.length) {
    view.innerHTML =
      '<span class="placeholder-msg">Click "● Speak &amp; Translate", drop an audio/video file anywhere on the page, or click "✏️ Type / Edit Text" to translate offline.</span>';
    updateSourceStats();
    return;
  }
  if (!view.contains(frozenSpan)) {
    view.innerHTML = "";
    view.append(frozenSpan, openSpan, tailSpan);
  }
  openSpan.innerHTML =
    (frozenWords.length && openWords.length && !openWords[0]?.join ? " " : "") +
    wordsToHtml(openWords);
  tailSpan.innerHTML = tailWords.length
    ? ((frozenWords.length || openWords.length) && !tailWords[0]?.join ? " " : "") +
      wordsToHtml(tailWords)
    : "";
  if (autoScrollTranscript) view.scrollTop = view.scrollHeight;
  updateSourceStats();
}

function getPlainSourceText() {
  if (editMode) return $("sourceTextarea").value;
  const frozenText = paras
    .map((p) => (p.length ? wordsToPlain(p) : null))
    .filter((x) => x !== null)
    .join("\n\n");
  const liveOpen = openWords.length
    ? (frozenText && !openWords[0]?.join ? " " : "") + wordsToPlain(openWords)
    : "";
  return (frozenText + liveOpen).trim();
}

function updateSourceStats() {
  const txt = getPlainSourceText();
  const count = txt ? txt.split(/\s+/).filter(Boolean).length : 0;
  $("srcStats").textContent = `${count} word${count === 1 ? "" : "s"} · 100% On-Device`;
}

function startNewParagraph() {
  if (paras[paras.length - 1].length) {
    paras.push([]);
    paraSrc.push(null);
  }
}

function clearAll() {
  if (recording?.rec) recording.rec.cleared = true;
  paraSrc.forEach((u) => {
    if (u && u.startsWith("blob:") && u !== $("mediaPlayer").src) URL.revokeObjectURL(u);
  });
  paras = [[]];
  paraSrc = [null];
  frozenWords = [];
  openWords = [];
  tailWords = [];
  lastTranslatedText = "";
  currentTranslatedOutput = "";
  $("sourceTextarea").value = "";
  $("mediaPlayer").style.display = "none";
  $("saveWavBtn").hidden = true;
  $("lidText").hidden = true;
  rebuildFrozenDom();
  renderTranscript();
  $("translationView").innerHTML =
    '<span class="placeholder-msg">Offline neural translation appears here automatically.</span>';
  $("transLatency").textContent = "";
  updateSourceStats();
}
$("clearBtn").onclick = clearAll;

// Toggle Direct Text Edit Mode
function setEditMode(on) {
  editMode = on;
  const ta = $("sourceTextarea");
  const view = $("transcriptView");
  if (on) {
    if (!ta.value.trim()) {
      ta.value = (() => {
        const frozenText = paras
          .map((p) => (p.length ? wordsToPlain(p) : null))
          .filter(Boolean)
          .join("\n\n");
        return frozenText;
      })();
    }
    view.hidden = true;
    ta.hidden = false;
    $("editModeBtn").classList.add("btn-primary");
    $("editModeBtn").textContent = "✓ Editing Text";
    ta.focus();
  } else {
    ta.hidden = true;
    view.hidden = false;
    $("editModeBtn").classList.remove("btn-primary");
    $("editModeBtn").textContent = "✏️ Type / Edit Text";
    renderTranscript();
  }
  updateSourceStats();
}

$("editModeBtn").onclick = () => {
  if (recording) stopMicrophone();
  setEditMode(!editMode);
};

$("sourceTextarea").addEventListener("input", () => {
  updateSourceStats();
  if ($("autoTranslateChk").checked) {
    scheduleTranslation(false);
  }
});

// ---- TinyLID Spoken Language Auto-Detection ----
function detectLanguage(pcm16k) {
  if (!lidWorker || !lidLangs) return Promise.resolve(null);
  const id = ++lidSeq;
  return new Promise((resolve) => {
    lidWait[id] = (probs) => {
      if (!probs) return resolve(null);
      const top = [...probs]
        .map((p, i) => ({ lang: lidLangs[i], p }))
        .sort((a, b) => b.p - a.p)
        .slice(0, 5);
      resolve({ lang: top[0].lang, p: top[0].p, top });
    };
    const copy = pcm16k.slice();
    lidWorker.postMessage({ type: "predict", id, x: copy }, [copy.buffer]);
  });
}

function extractSpeechFrames(pcm) {
  const hop = 480;
  const nf = Math.floor(pcm.length / hop);
  if (!nf) return pcm.subarray(0, 0);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += pcm[i] * pcm[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const floor = [...db].sort((a, b) => a - b)[Math.floor(nf * 0.1)];
  const thr = Math.max(floor + 12, -55);
  const pad = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) {
    if (db[f] > thr) {
      for (let g = Math.max(0, f - pad); g <= Math.min(nf - 1, f + pad); g++) keep[g] = 1;
    }
  }
  const out = new Float32Array(keep.reduce((s, k) => s + k, 0) * hop);
  let off = 0;
  for (let f = 0; f < nf; f++) {
    if (keep[f]) {
      out.set(pcm.subarray(f * hop, (f + 1) * hop), off);
      off += hop;
    }
  }
  return out;
}

async function lidVerdict(pcm, sec, minP) {
  const sp = extractSpeechFrames(pcm);
  if (sp.length < sec * 16000) return undefined;
  const res = await detectLanguage(sp.slice(0, Math.floor(sec * 16000)));
  if (res) {
    const lidEl = $("lidText");
    lidEl.hidden = false;
    lidEl.textContent =
      `TinyLID (${sec.toFixed(1)}s): ` +
      res.top
        .slice(0, 3)
        .map((t) => `${t.lang} ${Math.round(100 * t.p)}%`)
        .join(" · ");
    res.sure = res.p >= minP && res.lang !== "other";
  }
  return res;
}

const likeliestSupported = (r) =>
  r?.top?.find((t) => t.lang in MODEL_OF && MODEL_OF[t.lang] >= 0 && t.p >= 0.1) || null;

// ---- Live Microphone Recording (16 kHz AudioWorklet) ----
async function openMicStream(rawAudio, onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: rawAudio
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      : true
  });
  const ctx = new AudioContext();
  const workletCode = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("tinyasr-resampler",P)`;
  const workletUrl = URL.createObjectURL(new Blob([workletCode], { type: "text/javascript" }));
  await ctx.audioWorklet.addModule(workletUrl);
  URL.revokeObjectURL(workletUrl);

  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "tinyasr-resampler");
  node.port.onmessage = (ev) => onChunk(ev.data);
  src.connect(node);
  if (ctx.state === "suspended") await ctx.resume();
  return { stream, ctx };
}

function closeMicStream(m) {
  if (!m) return;
  try {
    m.stream?.getTracks().forEach((t) => t.stop());
    m.ctx?.close();
  } catch {}
}

$("micBtn").onclick = async () => {
  if (recording) {
    stopMicrophone();
    return;
  }
  if (editMode) setEditMode(false);
  fileMode = false;
  $("mediaPlayer").style.display = "none";
  $("saveWavBtn").hidden = true;

  const startLang = isAutoLang() ? lastLang() : $("srcLangSelect").value;
  const mi = isAutoLang() ? MODEL_OF[baseLang(startLang)] ?? 0 : Number($("asrModelSelect").value);
  activeSpokenLang = startLang;
  refreshPairBadges();
  setControlsBusy(true);

  try {
    await ensureAsrModelLoaded(mi);
    recAudio = [];
    startNewParagraph();
    const rec = {
      lang: startLang,
      file: TINYASR_MODELS[mi].file,
      step: 0,
      busy: false,
      done: false,
      confirmed: false,
      cleared: false,
      para: paras[paras.length - 1]
    };

    let peak = 0;
    let heardSamples = 0;
    let rawMode = true;

    const onAudioChunk = (pcmChunk) => {
      let chunkPeak = 0;
      for (let i = 0; i < pcmChunk.length; i++) {
        const a = Math.abs(pcmChunk[i]);
        if (a > chunkPeak) chunkPeak = a;
      }
      if (chunkPeak > peak) peak = chunkPeak;
      heardSamples += pcmChunk.length;

      // Update live mic level bar
      const pct = Math.min(100, Math.round(Math.pow(chunkPeak, 0.45) * 125));
      $("micMeterFill").style.width = `${pct}%`;

      // Fallback to browser audio processing if raw input delivers 2s of zeros
      if (heardSamples >= 2 * 16000 && peak < 0.001 && recording?.rec === rec) {
        if (rawMode) {
          rawMode = false;
          heardSamples = 0;
          closeMicStream(recording);
          openMicStream(false, onAudioChunk)
            .then((m) => {
              if (recording?.rec === rec) Object.assign(recording, m);
              else closeMicStream(m);
            })
            .catch((e) => setStatus("Microphone error: " + esc(e.message)));
        } else if (heardSamples < 2 * 16000 + pcmChunk.length) {
          setStatus("Warning: Microphone signal is silent (0 dB). Check mic mute or input device.");
        }
      }

      recAudio.push(pcmChunk.slice());
      asrWorker.postMessage({ type: "audio", x: pcmChunk }, [pcmChunk.buffer]);
      if (isAutoLang()) autoDetectStep(rec);
    };

    const { stream, ctx } = await openMicStream(true, onAudioChunk);
    asrWorker.postMessage({
      type: "start",
      file: TINYASR_MODELS[mi].file,
      lang: tinyAsrCodeForModel(TINYASR_MODELS[mi].file, startLang)
    });

    recording = { stream, ctx, rec };
    $("micBtn").disabled = false;
    $("micBtn").textContent = "■ Stop Recording";
    $("micBtn").classList.add("recording");
    $("micMeter").classList.add("active");
    setStatus(
      isAutoLang()
        ? `Listening… (${esc(langDisplayName(startLang))}, TinyLID auto-detecting)`
        : `Listening in ${esc(langDisplayName(startLang))}…`
    );
  } catch (err) {
    setControlsBusy(false);
    setStatus(`Could not start recording: ${esc(err.message)}`);
  }
};

function autoDetectStep(rec) {
  if (rec.busy || rec.done || rec.step >= LID_AT.length) return;
  const [sec, minP] = LID_AT[rec.step];
  const totalSamples = recAudio.reduce((s, c) => s + c.length, 0);
  if (totalSamples < sec * 16000) return;

  rec.busy = true;
  const joined = new Float32Array(totalSamples);
  let off = 0;
  for (const c of recAudio) {
    joined.set(c, off);
    off += c.length;
  }

  lidVerdict(joined, sec, minP).then((r) => {
    rec.busy = false;
    if (r !== undefined) rec.step++;
    if (!r || !r.sure) return;
    if (!(r.lang in MODEL_OF) || MODEL_OF[r.lang] < 0) return;
    if (r.lang === rec.lang) {
      rec.confirmed = true;
      saveLang(r.lang);
      activeSpokenLang = r.lang;
      refreshPairBadges();
      if (recording?.rec === rec) {
        setStatus(`Listening… Detected ${esc(langDisplayName(r.lang))} (${Math.round(100 * r.p)}%)`);
      }
      return;
    }
    if (rec.confirmed && r.p < 0.8) return;
    saveLang(r.lang);
    rec.confirmed = true;
    switchDetectedLanguage(rec, r, true);
  });
}

async function finalLidCheckOnStop(rec) {
  if (rec.confirmed || !recAudio.length) return;
  const totalSamples = recAudio.reduce((s, c) => s + c.length, 0);
  const joined = new Float32Array(totalSamples);
  let off = 0;
  for (const c of recAudio) {
    joined.set(c, off);
    off += c.length;
  }
  const sec = extractSpeechFrames(joined).length / 16000;
  if (sec < 0.5 || sec > 30) return;
  const r = await lidVerdict(joined, sec, 0.6);
  if (!r) return;
  if (r.sure && r.lang in MODEL_OF && MODEL_OF[r.lang] >= 0) {
    saveLang(r.lang);
    if (r.lang !== rec.lang) switchDetectedLanguage(rec, r, true);
    return;
  }
  const best = likeliestSupported(r);
  if (best && best.p >= LID_MOVE && best.lang !== rec.lang) {
    switchDetectedLanguage(rec, best, false);
  }
}

async function switchDetectedLanguage(rec, verdictObj, sure = true) {
  const mi = MODEL_OF[verdictObj.lang];
  if (mi === undefined || mi < 0) return;
  activeSpokenLang = verdictObj.lang;
  refreshPairBadges();

  if (recording?.rec === rec) {
    setStatus(
      `Switching to ${esc(langDisplayName(verdictObj.lang))} (${Math.round(100 * verdictObj.p)}%)…`
    );
  }
  await ensureAsrModelLoaded(mi);
  if (
    (recording && recording.rec !== rec) ||
    fileMode ||
    rec.cleared ||
    (rec.done && paras[paras.length - 1] !== rec.para)
  ) {
    return;
  }
  rec.lang = verdictObj.lang;
  rec.file = TINYASR_MODELS[mi].file;
  const isLive = recording?.rec === rec;
  asrWorker.postMessage({
    type: "replay",
    file: rec.file,
    lang: tinyAsrCodeForModel(rec.file, verdictObj.lang),
    chunks: recAudio.map((c) => c.slice()),
    finish: !isLive
  });
  const label = `${esc(langDisplayName(verdictObj.lang))} (${sure ? "detected" : "likeliest"} ${Math.round(100 * verdictObj.p)}%)`;
  setStatus(isLive ? `Listening… ${label}` : `Recording complete · ${label}`);
}

function stopMicrophone() {
  const r = recording;
  recording = null;
  if (r?.rec) r.rec.done = true;
  closeMicStream(r);
  if (isAutoLang() && r?.rec && !r.rec.cleared) {
    finalLidCheckOnStop(r.rec);
  }
  asrWorker.postMessage({ type: "stop" });
  $("micBtn").textContent = "● Speak & Translate";
  $("micBtn").classList.remove("recording");
  $("micMeter").classList.remove("active");
  $("micMeterFill").style.width = "0%";
  setControlsBusy(false);
  setStatus("Recording stopped.");

  $("saveWavBtn").hidden = !recAudio.length;
  const pi = r?.rec ? paras.indexOf(r.rec.para) : -1;
  if (recAudio.length && pi >= 0) {
    paraSrc[pi] = URL.createObjectURL(encodeWav16k(recAudio));
    const player = $("mediaPlayer");
    player.src = paraSrc[pi];
    player.dataset.p = String(pi);
    player.style.display = "block";
    player.style.height = "50px";
    rebuildFrozenDom();
    renderTranscript();
  }
}

function encodeWav16k(chunks) {
  const n = chunks.reduce((s, c) => s + c.length, 0);
  const view = new DataView(new ArrayBuffer(44 + 2 * n));
  const putStr = (off, s) => [...s].forEach((ch, i) => view.setUint8(off + i, ch.charCodeAt(0)));
  putStr(0, "RIFF");
  view.setUint32(4, 36 + 2 * n, true);
  putStr(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  putStr(36, "data");
  view.setUint32(40, 2 * n, true);
  let off = 44;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      view.setInt16(off, Math.max(-1, Math.min(1, c[i])) * 32767, true);
      off += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}

$("saveWavBtn").onclick = () => {
  if (!recAudio.length) return;
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
  a.href = URL.createObjectURL(encodeWav16k(recAudio));
  a.download = `tinyasr-recording-${stamp}.wav`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

// ---- Local Audio / Video File Transcription ----
async function transcribeMediaFile(fileObj) {
  if (!asrReady) return;
  if (recording) stopMicrophone();
  if (editMode) setEditMode(false);

  fileMode = true;
  clearAll();

  const player = $("mediaPlayer");
  player.src = URL.createObjectURL(fileObj);
  player.style.display = "block";
  player.dataset.p = "0";
  paraSrc[0] = player.src;
  const isVideo = fileObj.type.startsWith("video");
  player.style.height = isVideo ? "" : "50px";

  setControlsBusy(true);
  try {
    setStatus(`Decoding ${esc(fileObj.name)} locally…`);
    const decodeCtx = new AudioContext();
    const audioBuf = await decodeCtx.decodeAudioData(await fileObj.arrayBuffer());
    await decodeCtx.close();

    const offlineCtx = new OfflineAudioContext(
      1,
      Math.max(1, Math.ceil(audioBuf.duration * 16000)),
      16000
    );
    const srcNode = offlineCtx.createBufferSource();
    srcNode.buffer = audioBuf;
    srcNode.connect(offlineCtx.destination);
    srcNode.start();
    const pcm16k = (await offlineCtx.startRendering()).getChannelData(0).slice();

    let chosenLang = currentSourceLang();
    let chosenModelIdx = isAutoLang() ? 0 : Number($("asrModelSelect").value);

    if (isAutoLang()) {
      const spSec = extractSpeechFrames(pcm16k).length / 16000;
      let verdict = null;
      let firstResult = null;
      for (const [sec, minP] of [[Math.min(30, spSec), 0.6], ...[...LID_AT].reverse()]) {
        if (sec < 0.5) continue;
        verdict = await lidVerdict(pcm16k, sec, minP);
        firstResult = firstResult || verdict;
        if (verdict?.sure) break;
      }
      if (verdict?.sure && verdict.lang in MODEL_OF && MODEL_OF[verdict.lang] >= 0) {
        chosenLang = verdict.lang;
        chosenModelIdx = MODEL_OF[chosenLang];
        saveLang(chosenLang);
        setStatus(`Detected ${esc(langDisplayName(chosenLang))} (${Math.round(100 * verdict.p)}%)…`);
      } else {
        const best = firstResult && !firstResult.sure ? likeliestSupported(firstResult) : null;
        if (best && (best.p >= LID_MOVE || !savedLang())) {
          chosenLang = best.lang;
          chosenModelIdx = MODEL_OF[chosenLang];
        } else {
          chosenLang = lastLang();
          chosenModelIdx = MODEL_OF[baseLang(chosenLang)] ?? 0;
        }
      }
      activeSpokenLang = chosenLang;
      refreshPairBadges();
    }

    await ensureAsrModelLoaded(chosenModelIdx);
    const modelFile = TINYASR_MODELS[chosenModelIdx].file;
    setStatus(`Transcribing ${esc(fileObj.name)} with TinyASR…`);
    asrWorker.postMessage(
      {
        type: "file",
        file: modelFile,
        x: pcm16k,
        lang: tinyAsrCodeForModel(modelFile, chosenLang)
      },
      [pcm16k.buffer]
    );
  } catch (err) {
    setControlsBusy(false);
    setStatus(`Could not decode media file: ${esc(err.message)}`);
  }
}

$("audioFileInput").onchange = () => {
  const f = $("audioFileInput").files?.[0];
  if (f) transcribeMediaFile(f);
  $("audioFileInput").value = "";
};

document.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
document.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) document.body.classList.remove("dragging");
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const f = e.dataTransfer?.files?.[0];
  if (f) transcribeMediaFile(f);
});

// Word click -> seek audio/video player
$("transcriptView").addEventListener("click", (ev) => {
  const w = ev.target.closest(".w.click");
  if (!w) return;
  const player = $("mediaPlayer");
  const t = Number(w.dataset.t) || 0;
  if (player.dataset.p !== w.dataset.p) {
    player.src = paraSrc[Number(w.dataset.p)];
    player.dataset.p = w.dataset.p;
    player.style.display = "block";
    player.addEventListener(
      "loadedmetadata",
      () => {
        player.currentTime = t;
        player.play();
      },
      { once: true }
    );
  } else {
    player.currentTime = t;
    player.play();
  }
});

$("mediaPlayer").addEventListener("timeupdate", () => {
  const player = $("mediaPlayer");
  const t = player.currentTime;
  let activeEl = null;
  document.querySelectorAll(".w.click").forEach((w) => {
    w.classList.remove("now");
    if (w.dataset.p === player.dataset.p && Number(w.dataset.t) <= t) activeEl = w;
  });
  if (activeEl) activeEl.classList.add("now");
});

// ---- Offline Neural Machine Translation Pipeline ----
function scheduleTranslation(immediate = false) {
  clearTimeout(translateDebounceTimer);
  if (immediate) {
    runTranslation();
  } else {
    translateDebounceTimer = setTimeout(() => runTranslation(), 650);
  }
}

$("translateNowBtn").onclick = () => runTranslation(true);

async function tryBrowserBuiltInTranslator(text, srcTag, tgtTag) {
  const TranslatorApi = self.Translator || self.ai?.translator;
  if (!TranslatorApi) return null;
  const sourceLanguage = baseLang(srcTag);
  const targetLanguage = baseLang(tgtTag);
  if (sourceLanguage === targetLanguage) return text;
  try {
    if (typeof TranslatorApi.availability === "function") {
      const avail = await TranslatorApi.availability({ sourceLanguage, targetLanguage });
      if (avail === "unavailable") return null;
    }
    const instance = await TranslatorApi.create({ sourceLanguage, targetLanguage });
    const t0 = performance.now();
    const out = await instance.translate(text);
    return { text: out, ms: Math.round(performance.now() - t0), label: "Browser On-Device AI" };
  } catch {
    return null;
  }
}

async function runTranslation(force = false) {
  const srcText = getPlainSourceText();
  if (!srcText) return;

  const srcLang = currentSourceLang();
  const tgtLang = currentTargetLang();
  const engine = $("mtEngineSelect").value;
  const cacheSig = `${engine}|${srcLang}|${tgtLang}|${srcText}`;
  if (!force && cacheSig === lastTranslatedText) return;
  lastTranslatedText = cacheSig;

  if (engine === "browser-ai") {
    $("transStats").textContent = "Translating with Browser Built-in On-Device AI…";
    const nativeRes = await tryBrowserBuiltInTranslator(srcText, srcLang, tgtLang);
    if (nativeRes) {
      currentTranslatedOutput = nativeRes.text;
      $("translationView").textContent = nativeRes.text;
      $("transStats").textContent = `${nativeRes.label} · 100% On-Device`;
      $("transLatency").textContent = `${nativeRes.ms} ms`;
      if ($("autoSpeakChk").checked && !recording) speakTranslation();
      return;
    }
  }

  const plan = resolveTranslationPlan(
    srcLang,
    tgtLang,
    engine === "browser-ai" ? "auto" : engine
  );

  if (plan.kind === "same") {
    currentTranslatedOutput = srcText;
    $("translationView").textContent = srcText;
    $("transStats").textContent = "Same source & target language";
    $("transLatency").textContent = "0 ms";
    return;
  }

  const reqId = ++mtReqSeq;
  activeMtReqId = reqId;
  $("transStats").textContent = `Loading / running ${plan.label}…`;
  if (!currentTranslatedOutput) {
    $("translationView").innerHTML = `<span class="placeholder-msg">⏳ Loading ${esc(plan.label)} &amp; translating offline… (first run downloads ~${plan.approxMb} MB model once)</span>`;
  }
  mtWorker.postMessage({
    type: "translate",
    reqId,
    text: srcText,
    plan
  });
}

function onTranslationWorkerMessage(ev) {
  const m = ev.data;
  if (m.type === "progress") {
    showProgress(
      `Translation Model (${m.repo.replace("Xenova/", "")})`,
      m.loaded || 0,
      m.total || 0
    );
  } else if (m.type === "translating") {
    hideProgress();
    if (m.reqId === activeMtReqId) {
      $("transStats").textContent = `Translating offline via ${m.label}…`;
      if (!currentTranslatedOutput) {
        $("translationView").innerHTML = `<span class="placeholder-msg">⚡ Translating offline with ${esc(m.label)}…</span>`;
      }
    }
  } else if (m.type === "partial_translation") {
    if (m.reqId === activeMtReqId) {
      currentTranslatedOutput = m.text;
      $("translationView").textContent = m.text;
    }
  } else if (m.type === "translated") {
    hideProgress();
    if (m.reqId === activeMtReqId) {
      currentTranslatedOutput = m.text;
      $("translationView").textContent = m.text || "";
      $("transStats").textContent = `${m.label} · Cached Offline`;
      $("transLatency").textContent = `${m.ms} ms`;
      if ($("autoSpeakChk").checked && !recording && m.text) {
        speakTranslation();
      }
    }
  } else if (m.type === "preloaded") {
    hideProgress();
    const waiter = mtPreloadWait.get(m.reqId);
    if (waiter) {
      mtPreloadWait.delete(m.reqId);
      waiter.resolve();
    }
  } else if (m.type === "error") {
    hideProgress();
    lastTranslatedText = ""; // Allow immediate retry
    const waiter = mtPreloadWait.get(m.reqId);
    if (waiter) {
      mtPreloadWait.delete(m.reqId);
      waiter.reject(new Error(m.message));
    }
    $("transStats").textContent = `Translation Error: ${m.message}`;
    $("translationView").innerHTML = `<span class="placeholder-msg" style="color:var(--danger)">⚠️ Offline Translation Error: ${esc(m.message)}<br><small>If you are offline and haven't cached this language pair yet, connect once and click "⚡ Cache Pair Offline" (or run scripts\\download-offline-models.ps1).</small></span>`;
    setStatus(`Translation error: ${esc(m.message)}`);
  }
}

function preloadTranslationRepos(repos) {
  if (!repos?.length) return Promise.resolve();
  const reqId = ++mtReqSeq;
  return new Promise((resolve, reject) => {
    mtPreloadWait.set(reqId, { resolve, reject });
    mtWorker.postMessage({ type: "preload", reqId, repos });
  });
}

// 1-Click Cache Current Pair Offline
async function cacheActivePairOffline() {
  const src = currentSourceLang();
  const tgt = currentTargetLang();
  const engine = $("mtEngineSelect").value;
  const mi = isAutoLang() ? MODEL_OF[baseLang(src)] ?? 0 : Number($("asrModelSelect").value);
  const asrModel = TINYASR_MODELS[mi];
  const plan = resolveTranslationPlan(src, tgt, engine === "browser-ai" ? "auto" : engine);

  $("prepareOfflineBtn").disabled = true;
  try {
    setStatus(`Caching ${asrModel.name} + ${plan.label} for 100% offline use…`);
    await ensureAsrModelLoaded(mi);
    if (plan.repos?.length) {
      await preloadTranslationRepos(plan.repos);
    }
    setStatus(
      `✅ Offline Ready! "${asrModel.name}" and "${plan.label}" are cached on this device — you can disconnect from the internet anytime.`
    );
    await refreshPairBadges();
    if (!$("offlineModal").hidden) await renderOfflineModal();
  } catch (err) {
    setStatus(`Could not pre-cache pair: ${esc(err.message)}`);
  } finally {
    $("prepareOfflineBtn").disabled = false;
    hideProgress();
  }
}
$("prepareOfflineBtn").onclick = cacheActivePairOffline;

// ---- Offline TTS, Copy & Exports (.TXT / .SRT) ----
function speakTranslation() {
  if (!("speechSynthesis" in window) || !currentTranslatedOutput.trim()) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(currentTranslatedOutput.trim());
  const tgt = currentTargetLang();
  const tgtBase = baseLang(tgt);
  utter.lang = tgt;
  const voices = window.speechSynthesis.getVoices();
  const match =
    voices.find((v) => v.lang.toLowerCase() === tgt.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(tgtBase));
  if (match) utter.voice = match;
  window.speechSynthesis.speak(utter);
}
$("speakTransBtn").onclick = speakTranslation;

$("copySrcBtn").onclick = async () => {
  const t = getPlainSourceText();
  if (!t) return;
  await navigator.clipboard.writeText(t);
  $("copySrcBtn").textContent = "✓ Copied";
  setTimeout(() => ($("copySrcBtn").textContent = "📋 Copy"), 1200);
};

$("copyTransBtn").onclick = async () => {
  if (!currentTranslatedOutput) return;
  await navigator.clipboard.writeText(currentTranslatedOutput);
  $("copyTransBtn").textContent = "✓ Copied";
  setTimeout(() => ($("copyTransBtn").textContent = "📋 Copy"), 1200);
};

$("exportTxtBtn").onclick = () => {
  const src = getPlainSourceText();
  if (!src && !currentTranslatedOutput) return;
  const content = [
    `=== TinyASR Offline Translator Export ===`,
    `Source (${langDisplayName(currentSourceLang())}):`,
    src || "(empty)",
    ``,
    `Translation (${langDisplayName(currentTargetLang())}):`,
    currentTranslatedOutput || "(not translated yet)"
  ].join("\n");
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `translation-${baseLang(currentSourceLang())}-${baseLang(currentTargetLang())}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

function formatSrtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  const rem = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${s},${rem}`;
}

$("exportSrtBtn").onclick = () => {
  const allWords = paras.flat().filter((w) => w.text && w.text !== "\n" && w.text !== "\n\n");
  if (!allWords.length) {
    setStatus("Record or transcribe an audio/video file first to export timestamped .SRT subtitles.");
    return;
  }
  const cues = [];
  let buf = [];
  for (let i = 0; i < allWords.length; i++) {
    const w = allWords[i];
    buf.push(w);
    const dur = (w.end ?? w.start + 0.4) - (buf[0].start ?? 0);
    const endsSentence = /[.!?।。！？۔؟]$/.test(w.text);
    if (buf.length >= 12 || dur >= 5.5 || endsSentence || i === allWords.length - 1) {
      const start = buf[0].start ?? 0;
      const last = buf[buf.length - 1];
      const nextStart = allWords[i + 1]?.start;
      const end = last.end ?? (nextStart ? Math.min(nextStart, (last.start ?? start) + 1.2) : (last.start ?? start) + 0.8);
      cues.push({
        start,
        end: Math.max(start + 0.4, end),
        text: wordsToPlain(buf).trim()
      });
      buf = [];
    }
  }
  const srt = cues
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`
    )
    .join("\n");
  const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `subtitles-${baseLang(currentSourceLang())}.srt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

// ---- Offline Models & PC Storage Manager Modal ----
$("offlineModalBtn").onclick = async () => {
  $("offlineModal").hidden = false;
  await renderOfflineModal();
};
$("closeModalBtn").onclick = () => ($("offlineModal").hidden = true);
$("offlineModal").addEventListener("click", (e) => {
  if (e.target === $("offlineModal")) $("offlineModal").hidden = true;
});

$("importTzfInput").onchange = async () => {
  const f = $("importTzfInput").files?.[0];
  if (!f) return;
  try {
    showProgress(`Importing ${f.name} into offline IndexedDB…`, 1, 2);
    const savedName = await importLocalAsrFile(f);
    hideProgress();
    setStatus(`✅ Imported "${esc(savedName)}" into offline storage!`);
    await refreshPairBadges();
    await renderOfflineModal();
  } catch (err) {
    hideProgress();
    setStatus(`Import error: ${esc(err.message)}`);
  }
  $("importTzfInput").value = "";
};

async function renderOfflineModal() {
  const [cachedAsr, cachedMt, quota] = await Promise.all([
    listCachedAsrPacks(),
    listCachedTranslationModels(),
    getStorageSummary()
  ]);
  const asrMap = new Map(cachedAsr.map((x) => [x.file, x]));
  const mtSet = new Set(cachedMt.map((x) => x.repo));

  if (quota) {
    $("storageQuotaText").textContent =
      `Browser Offline Storage Used: ${quota.usedMb} MB (Available Quota: ~${quota.quotaMb} MB) · ${cachedAsr.length} Speech Pack(s) & ${cachedMt.length} Translation Model(s) cached.`;
  }

  // 1. Active pair summary card
  const src = currentSourceLang();
  const tgt = currentTargetLang();
  const engine = $("mtEngineSelect").value;
  const mi = isAutoLang() ? MODEL_OF[baseLang(src)] ?? 0 : Number($("asrModelSelect").value);
  const asrM = TINYASR_MODELS[mi];
  const plan = resolveTranslationPlan(src, tgt, engine === "browser-ai" ? "auto" : engine);
  const asrReadyOffline = asrMap.has(asrM.file) || localManifest.asr?.includes(asrM.file);
  const mtReadyOffline =
    plan.repos.length === 0 ||
    plan.repos.every((r) => mtSet.has(r) || localManifest.translation?.includes(r));

  $("activePairCard").innerHTML = `
    <div class="pack-meta">
      <span class="pack-name">${esc(langDisplayName(src))} → ${esc(langDisplayName(tgt))}</span>
      <span class="pack-sub">Speech: ${esc(asrM.file)} (${asrReadyOffline ? "✓ Cached" : `${asrM.mb} MB`}) · MT: ${esc(plan.label)} (${mtReadyOffline ? "✓ Cached" : `~${plan.approxMb} MB`})</span>
    </div>
    <div class="pack-actions">
      ${
        asrReadyOffline && mtReadyOffline
          ? `<span class="pill-cached">✓ 100% Offline Ready</span>`
          : `<button id="modalCachePairBtn" class="btn-primary">⚡ Download Pair Now</button>`
      }
    </div>
  `;
  const modalPairBtn = $("modalCachePairBtn");
  if (modalPairBtn) modalPairBtn.onclick = cacheActivePairOffline;

  // 2. All 37 TinyASR Packs
  const asrList = $("asrPackList");
  asrList.innerHTML = "";
  TINYASR_MODELS.forEach((m, idx) => {
    const rec = asrMap.get(m.file);
    const row = document.createElement("div");
    row.className = "pack-item";
    row.innerHTML = `
      <div class="pack-meta">
        <span class="pack-name">${esc(m.name)}</span>
        <span class="pack-sub">${esc(m.file)}.gz · ${rec ? `${(rec.sizeBytes / 1e6).toFixed(1)} MB (${rec.source})` : `~${m.mb} MB`}</span>
      </div>
      <div class="pack-actions">
        ${
          rec
            ? `<span class="pill-cached">✓ Cached</span>
               <button data-export="${esc(m.file)}" class="btn-ghost" title="Save .tzf.gz to PC disk">⬇ .tzf.gz</button>
               <button data-del-asr="${esc(m.file)}" class="btn-ghost" title="Remove from browser cache">🗑</button>`
            : `<button data-dl-asr="${idx}">⬇ Cache Offline</button>`
        }
      </div>
    `;
    asrList.appendChild(row);
  });

  asrList.querySelectorAll("[data-dl-asr]").forEach((btn) => {
    btn.onclick = async () => {
      const idx = Number(btn.dataset.dlAsr);
      btn.disabled = true;
      try {
        await ensureAsrModelLoaded(idx);
        await renderOfflineModal();
      } catch (err) {
        setStatus(`Download failed: ${esc(err.message)}`);
        btn.disabled = false;
      }
    };
  });

  asrList.querySelectorAll("[data-export]").forEach((btn) => {
    btn.onclick = () => exportCachedAsrFile(btn.dataset.export);
  });

  asrList.querySelectorAll("[data-del-asr]").forEach((btn) => {
    btn.onclick = async () => {
      await deleteCachedAsrPack(btn.dataset.delAsr);
      await refreshPairBadges();
      await renderOfflineModal();
    };
  });

  // 3. Translation Models List (featured universal + currently cached repos)
  const featuredRepos = [
    { repo: "Xenova/opus-mt-mul-en", desc: "Any Language → English (Compact ~95 MB)" },
    { repo: "Xenova/opus-mt-en-hi", desc: "English → Hindi (Compact ~85 MB)" },
    { repo: "Xenova/opus-mt-hi-en", desc: "Hindi → English (Compact ~85 MB)" },
    { repo: "Xenova/opus-mt-en-es", desc: "English → Spanish (Compact ~90 MB)" },
    { repo: "Xenova/opus-mt-en-fr", desc: "English → French (Compact ~90 MB)" },
    { repo: "Xenova/opus-mt-en-de", desc: "English → German (Compact ~90 MB)" },
    { repo: "Xenova/opus-mt-en-ru", desc: "English → Russian (Compact ~90 MB)" },
    { repo: "Xenova/opus-mt-en-zh", desc: "English → Chinese (Compact ~90 MB)" },
    { repo: "Xenova/m2m100_418M", desc: "Universal 100-Language Direct Many-to-Many (~470 MB)" },
    { repo: "Xenova/nllb-200-distilled-600M", desc: "Universal 200-Language High-Precision (~1.1 GB)" }
  ];
  for (const c of cachedMt) {
    if (!featuredRepos.some((f) => f.repo === c.repo)) {
      featuredRepos.unshift({ repo: c.repo, desc: "Cached Compact Pair Model" });
    }
  }

  const mtList = $("mtPackList");
  mtList.innerHTML = "";
  featuredRepos.forEach((item) => {
    const isCached = mtSet.has(item.repo);
    const row = document.createElement("div");
    row.className = "pack-item";
    row.innerHTML = `
      <div class="pack-meta">
        <span class="pack-name">${esc(item.repo)}</span>
        <span class="pack-sub">${esc(item.desc)}</span>
      </div>
      <div class="pack-actions">
        ${
          isCached
            ? `<span class="pill-cached">✓ Cached</span>
               <button data-del-mt="${esc(item.repo)}" class="btn-ghost">🗑</button>`
            : `<button data-dl-mt="${esc(item.repo)}">⬇ Cache Offline</button>`
        }
      </div>
    `;
    mtList.appendChild(row);
  });

  mtList.querySelectorAll("[data-dl-mt]").forEach((btn) => {
    btn.onclick = async () => {
      const repo = btn.dataset.dlMt;
      btn.disabled = true;
      try {
        await preloadTranslationRepos([repo]);
        await renderOfflineModal();
      } catch (err) {
        setStatus(`MT download error: ${esc(err.message)}`);
        btn.disabled = false;
      }
    };
  });

  mtList.querySelectorAll("[data-del-mt]").forEach((btn) => {
    btn.onclick = async () => {
      await deleteCachedTranslationModel(btn.dataset.delMt);
      await renderOfflineModal();
    };
  });
}

// ---- Register Service Worker (COOP/COEP + Full Offline PWA) & Start ----
if ("serviceWorker" in navigator && window.isSecureContext) {
  const hadController = !!navigator.serviceWorker.controller;
  let refreshingForSw = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !refreshingForSw) {
      refreshingForSw = true;
      location.reload();
    }
  });

  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((reg) => {
      reg.update().catch(() => {});
      return navigator.serviceWorker.ready;
    })
    .then(() => {
      if (!self.crossOriginIsolated) {
        let reloaded = false;
        try {
          reloaded = sessionStorage.getItem("offline_translator.coi") === "1";
          sessionStorage.setItem("offline_translator.coi", "1");
        } catch {}
        if (!reloaded) location.reload();
      }
    })
    .catch((err) => console.warn("[SW] Registration warning:", err));
}

bootAll().catch((err) => {
  setStatus(`Startup Error: ${esc(err.message)}`);
});
