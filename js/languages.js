// Complete Language & Model Registry for TelegramMessenger/TinyASR + Offline ONNX Translation

export const HF_TINYASR_BASE = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/";

// Official 37 quantized INT4 Zipformer packs from TelegramMessenger/TinyASR (75+ languages & script variants)
export const TINYASR_MODELS = [
  { file: "en-ru-uk.tzf", name: "English, Russian, Ukrainian", langs: ["en", "ru", "uk"], mb: 33.4 },
  { file: "en-es-it-pt.tzf", name: "Spanish, Italian, Portuguese (+ inline EN)", langs: ["es", "it", "pt"], mb: 32.2 },
  { file: "fr-de.tzf", name: "French, German", langs: ["fr", "de"], mb: 32.3 },
  { file: "hi-mr-ur.tzf", name: "Hindi, Marathi, Urdu", langs: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"], mb: 31.8 },
  { file: "gu-bn-pa-si-or-as.tzf", name: "Gujarati, Bengali, Punjabi, Sinhala, Odia, Assamese", langs: ["gu", "bn", "pa", "si", "or", "as"], mb: 36.5 },
  { file: "ta-te-kn-ml.tzf", name: "Tamil, Telugu, Kannada, Malayalam", langs: ["ta", "te", "kn", "ml"], mb: 37.0 },
  { file: "bn.tzf", name: "Bengali (Dedicated High-Accuracy)", langs: ["bn"], mb: 34.2 },
  { file: "zh.tzf", name: "Chinese (Simplified & Traditional)", langs: ["zh-Hans", "zh-Hant"], mb: 37.2 },
  { file: "yue.tzf", name: "Cantonese (Traditional HK)", langs: ["yue"], mb: 37.9 },
  { file: "ja.tzf", name: "Japanese (Standard, Hiragana, Katakana)", langs: ["ja", "ja-Hira", "ja-Kana"], mb: 37.0 },
  { file: "ko.tzf", name: "Korean", langs: ["ko"], mb: 36.0 },
  { file: "ar.tzf", name: "Arabic (Standard + 11 Dialects)", langs: ["ar", "ar-EG", "ar-Levantine", "ar-Gulf", "ar-IQ", "ar-MA", "ar-DZ", "ar-TN", "ar-LY", "ar-SD", "ar-YE", "ar-MR"], mb: 31.3 },
  { file: "fa.tzf", name: "Persian (Farsi)", langs: ["fa"], mb: 35.8 },
  { file: "tr-az.tzf", name: "Turkish, Azerbaijani", langs: ["tr", "az"], mb: 31.3 },
  { file: "id-ms.tzf", name: "Indonesian, Malay", langs: ["id", "ms"], mb: 31.3 },
  { file: "vi.tzf", name: "Vietnamese", langs: ["vi"], mb: 35.1 },
  { file: "th-lo.tzf", name: "Thai, Lao", langs: ["th", "lo"], mb: 35.1 },
  { file: "en-km.tzf", name: "Khmer", langs: ["km"], mb: 30.1 },
  { file: "my.tzf", name: "Burmese (Myanmar)", langs: ["my"], mb: 34.2 },
  { file: "nl-sv-no-da-is-af.tzf", name: "Dutch, Swedish, Norwegian, Danish, Icelandic, Afrikaans", langs: ["nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af"], mb: 36.5 },
  { file: "pl-cs-sk.tzf", name: "Polish, Czech, Slovak", langs: ["pl", "cs", "sk"], mb: 31.8 },
  { file: "bg-sr-hr-bs-sl-mk.tzf", name: "Bulgarian, Serbian, Croatian, Bosnian, Slovenian, Macedonian", langs: ["bg", "sr", "sr_latn", "hr", "bs", "sl", "mk"], mb: 35.8 },
  { file: "hu-fi-et.tzf", name: "Hungarian, Finnish, Estonian", langs: ["hu", "fi", "et"], mb: 36.2 },
  { file: "ro-sq.tzf", name: "Romanian, Albanian", langs: ["ro", "sq"], mb: 35.1 },
  { file: "el.tzf", name: "Greek", langs: ["el"], mb: 34.2 },
  { file: "he.tzf", name: "Hebrew", langs: ["he"], mb: 36.1 },
  { file: "lt-lv.tzf", name: "Lithuanian, Latvian", langs: ["lt", "lv"], mb: 35.1 },
  { file: "be.tzf", name: "Belarusian", langs: ["be"], mb: 35.1 },
  { file: "ka-hy.tzf", name: "Georgian, Armenian", langs: ["ka", "hy"], mb: 35.1 },
  { file: "uz.tzf", name: "Uzbek (Latin & Cyrillic)", langs: ["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"], mb: 34.2 },
  { file: "kk-ky.tzf", name: "Kazakh, Kyrgyz", langs: ["kk", "ky"], mb: 36.0 },
  { file: "tg.tzf", name: "Tajik", langs: ["tg"], mb: 35.0 },
  { file: "tk.tzf", name: "Turkmen", langs: ["tk"], mb: 35.0 },
  { file: "tt-ba.tzf", name: "Tatar, Bashkir", langs: ["tt", "ba"], mb: 36.0 },
  { file: "mn.tzf", name: "Mongolian", langs: ["mn"], mb: 35.0 },
  { file: "ku.tzf", name: "Kurdish (Kurmanji & Sorani)", langs: ["ku-Kurmanji", "ku-Sorani"], mb: 35.1 },
  { file: "am.tzf", name: "Amharic", langs: ["am"], mb: 35.0 }
];

const idxOf = (file) => TINYASR_MODELS.findIndex((m) => m.file === file);

// TinyLID spoken language code -> TINYASR_MODELS index
export const MODEL_OF = {
  en: idxOf("en-ru-uk.tzf"),
  ru: idxOf("en-ru-uk.tzf"),
  uk: idxOf("en-ru-uk.tzf"),
  es: idxOf("en-es-it-pt.tzf"),
  it: idxOf("en-es-it-pt.tzf"),
  pt: idxOf("en-es-it-pt.tzf"),
  fr: idxOf("fr-de.tzf"),
  de: idxOf("fr-de.tzf"),
  hi: idxOf("hi-mr-ur.tzf"),
  mr: idxOf("hi-mr-ur.tzf"),
  ur: idxOf("hi-mr-ur.tzf"),
  gu: idxOf("gu-bn-pa-si-or-as.tzf"),
  bn: idxOf("bn.tzf"),
  pa: idxOf("gu-bn-pa-si-or-as.tzf"),
  si: idxOf("gu-bn-pa-si-or-as.tzf"),
  or: idxOf("gu-bn-pa-si-or-as.tzf"),
  as: idxOf("gu-bn-pa-si-or-as.tzf"),
  ta: idxOf("ta-te-kn-ml.tzf"),
  te: idxOf("ta-te-kn-ml.tzf"),
  kn: idxOf("ta-te-kn-ml.tzf"),
  ml: idxOf("ta-te-kn-ml.tzf"),
  zh: idxOf("zh.tzf"),
  yue: idxOf("yue.tzf"),
  ja: idxOf("ja.tzf"),
  ko: idxOf("ko.tzf"),
  ar: idxOf("ar.tzf"),
  fa: idxOf("fa.tzf"),
  tr: idxOf("tr-az.tzf"),
  az: idxOf("tr-az.tzf"),
  id: idxOf("id-ms.tzf"),
  ms: idxOf("id-ms.tzf"),
  vi: idxOf("vi.tzf"),
  th: idxOf("th-lo.tzf"),
  lo: idxOf("th-lo.tzf"),
  km: idxOf("en-km.tzf"),
  my: idxOf("my.tzf"),
  nl: idxOf("nl-sv-no-da-is-af.tzf"),
  sv: idxOf("nl-sv-no-da-is-af.tzf"),
  no: idxOf("nl-sv-no-da-is-af.tzf"),
  nn: idxOf("nl-sv-no-da-is-af.tzf"),
  da: idxOf("nl-sv-no-da-is-af.tzf"),
  is: idxOf("nl-sv-no-da-is-af.tzf"),
  af: idxOf("nl-sv-no-da-is-af.tzf"),
  pl: idxOf("pl-cs-sk.tzf"),
  cs: idxOf("pl-cs-sk.tzf"),
  sk: idxOf("pl-cs-sk.tzf"),
  bg: idxOf("bg-sr-hr-bs-sl-mk.tzf"),
  sr: idxOf("bg-sr-hr-bs-sl-mk.tzf"),
  hr: idxOf("bg-sr-hr-bs-sl-mk.tzf"),
  bs: idxOf("bg-sr-hr-bs-sl-mk.tzf"),
  sl: idxOf("bg-sr-hr-bs-sl-mk.tzf"),
  mk: idxOf("bg-sr-hr-bs-sl-mk.tzf"),
  hu: idxOf("hu-fi-et.tzf"),
  fi: idxOf("hu-fi-et.tzf"),
  et: idxOf("hu-fi-et.tzf"),
  ro: idxOf("ro-sq.tzf"),
  sq: idxOf("ro-sq.tzf"),
  el: idxOf("el.tzf"),
  he: idxOf("he.tzf"),
  lt: idxOf("lt-lv.tzf"),
  lv: idxOf("lt-lv.tzf"),
  be: idxOf("be.tzf"),
  ka: idxOf("ka-hy.tzf"),
  hy: idxOf("ka-hy.tzf"),
  uz: idxOf("uz.tzf"),
  kk: idxOf("kk-ky.tzf"),
  ky: idxOf("kk-ky.tzf"),
  tg: idxOf("tg.tzf"),
  tk: idxOf("tk.tzf"),
  tt: idxOf("tt-ba.tzf"),
  ba: idxOf("tt-ba.tzf"),
  mn: idxOf("mn.tzf"),
  ku: idxOf("ku.tzf"),
  kmr: idxOf("ku.tzf"),
  ckb: idxOf("ku.tzf"),
  am: idxOf("am.tzf")
};

export const LANG_NAMES = {
  en: "English",
  hi: "Hindi (हिन्दी)",
  bn: "Bengali (বাংলা)",
  ta: "Tamil (தமிழ்)",
  te: "Telugu (తెలుగు)",
  mr: "Marathi (मराठी)",
  gu: "Gujarati (ગુજરાતી)",
  pa: "Punjabi (ਪੰਜਾਬੀ)",
  kn: "Kannada (ಕನ್ನಡ)",
  ml: "Malayalam (മലയാളം)",
  or: "Odia (ଓଡ଼ିଆ)",
  as: "Assamese (অসমীয়া)",
  ur: "Urdu (اردو)",
  si: "Sinhala (සිංහල)",
  es: "Spanish (Español)",
  fr: "French (Français)",
  de: "German (Deutsch)",
  it: "Italian (Italiano)",
  pt: "Portuguese (Português)",
  ru: "Russian (Русский)",
  uk: "Ukrainian (Українська)",
  zh: "Chinese (中文)",
  "zh-Hans": "Chinese Simplified (简体中文)",
  "zh-Hant": "Chinese Traditional (繁體中文)",
  yue: "Cantonese (廣東話)",
  ja: "Japanese (日本語)",
  ko: "Korean (한국어)",
  ar: "Arabic (العربية)",
  fa: "Persian (فارسی)",
  tr: "Turkish (Türkçe)",
  az: "Azerbaijani (Azərbaycan)",
  id: "Indonesian (Bahasa Indonesia)",
  ms: "Malay (Bahasa Melayu)",
  vi: "Vietnamese (Tiếng Việt)",
  th: "Thai (ไทย)",
  lo: "Lao (ລາວ)",
  km: "Khmer (ខ្មែរ)",
  my: "Burmese (မြန်မာ)",
  nl: "Dutch (Nederlands)",
  sv: "Swedish (Svenska)",
  no: "Norwegian (Norsk)",
  nn: "Norwegian Nynorsk",
  da: "Danish (Dansk)",
  is: "Icelandic (Íslenska)",
  af: "Afrikaans",
  pl: "Polish (Polski)",
  cs: "Czech (Čeština)",
  sk: "Slovak (Slovenčina)",
  bg: "Bulgarian (Български)",
  sr: "Serbian (Српски)",
  sr_latn: "Serbian (Latin)",
  hr: "Croatian (Hrvatski)",
  bs: "Bosnian (Bosanski)",
  sl: "Slovenian (Slovenščina)",
  mk: "Macedonian (Македонски)",
  hu: "Hungarian (Magyar)",
  fi: "Finnish (Suomi)",
  et: "Estonian (Eesti)",
  ro: "Romanian (Română)",
  sq: "Albanian (Shqip)",
  el: "Greek (Ελληνικά)",
  he: "Hebrew (עברית)",
  lt: "Lithuanian (Lietuvių)",
  lv: "Latviešu (Latvian)",
  be: "Belarusian (Беларуская)",
  ka: "Georgian (ქართული)",
  hy: "Armenian (Հայերեն)",
  uz: "Uzbek (Oʻzbekcha)",
  kk: "Kazakh (Қазақша)",
  ky: "Kyrgyz (Кыргызча)",
  tg: "Tajik (Тоҷикӣ)",
  tk: "Turkmen (Türkmençe)",
  tt: "Tatar (Татарча)",
  ba: "Bashkir (Башҡортса)",
  mn: "Mongolian (Монгол)",
  ku: "Kurdish (Kurdî)",
  kmr: "Kurdish Kurmanji",
  ckb: "Kurdish Sorani (کوردی)",
  am: "Amharic (አማርኛ)"
};

const RTL_BASES = new Set(["ar", "fa", "ur", "he", "ckb"]);

export function baseLang(tag) {
  if (!tag) return "en";
  if (tag === "sr_latn") return "sr";
  if (tag === "ku-Sorani") return "ckb";
  if (tag === "ku-Kurmanji") return "kmr";
  return tag.split("-")[0].toLowerCase();
}

export function isRtlLang(tag) {
  return RTL_BASES.has(baseLang(tag));
}

export function langDisplayName(tag) {
  if (!tag) return "English";
  if (LANG_NAMES[tag]) return LANG_NAMES[tag];
  const b = baseLang(tag);
  const baseTitle = LANG_NAMES[b] || b.toUpperCase();
  const parts = tag.split("-").slice(1);
  return parts.length ? `${baseTitle} (${parts.join("-")})` : baseTitle;
}

const VARIANT_CODES = { nn: "no-Nynorsk", kmr: "ku-Kurmanji", ckb: "ku-Sorani" };

export function tinyAsrCodeForModel(file, lang) {
  const M = TINYASR_MODELS.find((m) => m.file === file);
  if (!M) return lang;
  const mapped = VARIANT_CODES[lang] || lang;
  if (M.langs.includes(mapped)) return mapped;
  const b = baseLang(mapped);
  const variants = M.langs.filter((t) => baseLang(t) === b);
  let picked = null;
  try {
    picked = localStorage.getItem("tinyasr.variant." + b);
  } catch {}
  return variants.includes(picked) ? picked : variants[0] || mapped;
}

// Target translation languages shown in dropdown (ordered with popular global + Indian languages first, then alphabetical)
export const TARGET_LANGUAGES = [
  "en", "hi", "bn", "ta", "te", "mr", "gu", "pa", "kn", "ml", "ur", "or", "as", "si",
  "es", "fr", "de", "it", "pt", "ru", "uk", "zh-Hans", "zh-Hant", "ja", "ko",
  "ar", "fa", "tr", "id", "ms", "vi", "th", "nl", "pl", "cs", "sk", "sv", "no", "da",
  "fi", "hu", "ro", "el", "he", "bg", "sr", "hr", "sl", "lt", "lv", "et", "ka", "hy",
  "az", "uz", "kk", "ky", "tg", "tk", "mn", "km", "lo", "my", "am", "be", "sq", "af", "is", "yue", "kmr", "ckb"
];

// Verified Xenova/opus-mt-* direct single-pair repositories (~75-115 MB quantized q8)
export const OPUS_DIRECT_REPOS = {
  "en-es": "Xenova/opus-mt-en-es",
  "es-en": "Xenova/opus-mt-es-en",
  "en-fr": "Xenova/opus-mt-en-fr",
  "fr-en": "Xenova/opus-mt-fr-en",
  "en-de": "Xenova/opus-mt-en-de",
  "de-en": "Xenova/opus-mt-de-en",
  "en-ru": "Xenova/opus-mt-en-ru",
  "ru-en": "Xenova/opus-mt-ru-en",
  "en-zh": "Xenova/opus-mt-en-zh",
  "zh-en": "Xenova/opus-mt-zh-en",
  "en-ar": "Xenova/opus-mt-en-ar",
  "ar-en": "Xenova/opus-mt-ar-en",
  "en-hi": "Xenova/opus-mt-en-hi",
  "hi-en": "Xenova/opus-mt-hi-en",
  "en-ja": "Xenova/opus-mt-en-ja",
  "ja-en": "Xenova/opus-mt-ja-en",
  "en-it": "Xenova/opus-mt-en-it",
  "it-en": "Xenova/opus-mt-it-en",
  "en-uk": "Xenova/opus-mt-en-uk",
  "uk-en": "Xenova/opus-mt-uk-en",
  "en-vi": "Xenova/opus-mt-en-vi",
  "vi-en": "Xenova/opus-mt-vi-en",
  "en-tr": "Xenova/opus-mt-en-tr",
  "tr-en": "Xenova/opus-mt-tr-en",
  "en-id": "Xenova/opus-mt-en-id",
  "id-en": "Xenova/opus-mt-id-en",
  "en-nl": "Xenova/opus-mt-en-nl",
  "nl-en": "Xenova/opus-mt-nl-en",
  "en-pl": "Xenova/opus-mt-en-pl",
  "pl-en": "Xenova/opus-mt-pl-en",
  "en-sv": "Xenova/opus-mt-en-sv",
  "sv-en": "Xenova/opus-mt-sv-en",
  "en-fi": "Xenova/opus-mt-en-fi",
  "fi-en": "Xenova/opus-mt-fi-en",
  "en-cs": "Xenova/opus-mt-en-cs",
  "cs-en": "Xenova/opus-mt-cs-en",
  "ko-en": "Xenova/opus-mt-ko-en",
  "pt-en": "Xenova/opus-mt-ROMANCE-en",
  "ro-en": "Xenova/opus-mt-ROMANCE-en"
};

// Xenova/opus-mt-en-ROMANCE supports >>pt<<, >>es<<, >>fr<<, >>it<<, >>ro<< prefixes
export const OPUS_ROMANCE_TARGETS = {
  pt: ">>pt<< ",
  ro: ">>ro<< ",
  es: ">>es<< ",
  fr: ">>fr<< ",
  it: ">>it<< "
};

// M2M100 (Xenova/m2m100_418M, ~470 MB quantized q8) supported 2-letter language codes
export const M2M100_SUPPORTED = new Set([
  "af", "am", "ar", "ast", "az", "ba", "be", "bg", "bn", "br", "bs", "ca", "ceb", "cs", "cy", "da", "de",
  "el", "en", "es", "et", "fa", "ff", "fi", "fr", "fy", "ga", "gd", "gl", "gu", "ha", "he", "hi", "hr",
  "ht", "hu", "hy", "id", "ig", "ilo", "is", "it", "ja", "jv", "ka", "kk", "km", "kn", "ko", "lb", "lg",
  "ln", "lo", "lt", "lv", "mg", "mk", "ml", "mn", "mr", "ms", "my", "ne", "nl", "no", "ns", "oc", "or",
  "pa", "pl", "ps", "pt", "ro", "ru", "sd", "si", "sk", "sl", "so", "sq", "sr", "ss", "su", "sv", "sw",
  "ta", "th", "tl", "tn", "tr", "uk", "ur", "uz", "vi", "wo", "xh", "yi", "yo", "zh", "zu"
]);

// FLORES-200 codes for Xenova/nllb-200-distilled-600M (covers all 75+ TinyASR languages & scripts)
export const NLLB_CODES = {
  en: "eng_Latn",
  hi: "hin_Deva",
  bn: "ben_Beng",
  ta: "tam_Taml",
  te: "tel_Telu",
  mr: "mar_Deva",
  gu: "guj_Gujr",
  pa: "pan_Guru",
  kn: "kan_Knda",
  ml: "mal_Mlym",
  ur: "urd_Arab",
  or: "ory_Orya",
  as: "asm_Beng",
  si: "sin_Sinh",
  es: "spa_Latn",
  fr: "fra_Latn",
  de: "deu_Latn",
  it: "ita_Latn",
  pt: "por_Latn",
  ru: "rus_Cyrl",
  uk: "ukr_Cyrl",
  zh: "zho_Hans",
  "zh-Hans": "zho_Hans",
  "zh-Hant": "zho_Hant",
  yue: "yue_Hant",
  ja: "jpn_Jpan",
  ko: "kor_Hang",
  ar: "arb_Arab",
  fa: "pes_Arab",
  tr: "tur_Latn",
  az: "azj_Latn",
  id: "ind_Latn",
  ms: "zsm_Latn",
  vi: "vie_Latn",
  th: "tha_Thai",
  lo: "lao_Laoo",
  km: "khm_Khmr",
  my: "mya_Mymr",
  nl: "nld_Latn",
  sv: "swe_Latn",
  no: "nob_Latn",
  nn: "nno_Latn",
  da: "dan_Latn",
  is: "isl_Latn",
  af: "afr_Latn",
  pl: "pol_Latn",
  cs: "ces_Latn",
  sk: "slk_Latn",
  bg: "bul_Cyrl",
  sr: "srp_Cyrl",
  sr_latn: "srp_Latn",
  hr: "hrv_Latn",
  bs: "bos_Latn",
  sl: "slv_Latn",
  mk: "mkd_Cyrl",
  hu: "hun_Latn",
  fi: "fin_Latn",
  et: "est_Latn",
  ro: "ron_Latn",
  sq: "als_Latn",
  el: "ell_Grek",
  he: "heb_Hebr",
  lt: "lit_Latn",
  lv: "lvs_Latn",
  be: "bel_Cyrl",
  ka: "kat_Geor",
  hy: "hye_Armn",
  uz: "uzn_Latn",
  kk: "kaz_Cyrl",
  ky: "kir_Cyrl",
  tg: "tgk_Cyrl",
  tk: "tuk_Latn",
  tt: "tat_Cyrl",
  ba: "bak_Cyrl",
  mn: "khk_Cyrl",
  ku: "kmr_Latn",
  kmr: "kmr_Latn",
  ckb: "ckb_Arab",
  am: "amh_Ethi"
};

export function toNllbCode(tag) {
  if (NLLB_CODES[tag]) return NLLB_CODES[tag];
  const b = baseLang(tag);
  return NLLB_CODES[b] || "eng_Latn";
}

export function toM2mCode(tag) {
  const b = baseLang(tag);
  if (b === "nn") return "no";
  return M2M100_SUPPORTED.has(b) ? b : null;
}

/**
 * Resolves the optimal offline translation execution plan for (srcTag -> tgtTag)
 * Returns { kind: 'same' | 'opus' | 'opus-pivot' | 'm2m100' | 'nllb200', steps: [...], label, approxMb }
 */
export function resolveTranslationPlan(srcTag, tgtTag, enginePref = "auto") {
  const srcBase = baseLang(srcTag);
  const tgtBase = baseLang(tgtTag);

  if (srcTag === tgtTag || (srcBase === tgtBase && srcTag !== "zh-Hans" && tgtTag !== "zh-Hant" && srcTag !== "zh-Hant" && tgtTag !== "zh-Hans")) {
    return { kind: "same", steps: [], repos: [], label: "Same language (no translation needed)", approxMb: 0 };
  }

  // Helper to check if Opus-MT can cover srcBase -> tgtBase directly or via English pivot
  const buildOpusPlan = () => {
    const pairKey = `${srcBase}-${tgtBase}`;
    if (OPUS_DIRECT_REPOS[pairKey]) {
      return {
        kind: "opus",
        steps: [{ repo: OPUS_DIRECT_REPOS[pairKey], prefix: "" }],
        repos: [OPUS_DIRECT_REPOS[pairKey]],
        label: `Opus-MT Compact (${OPUS_DIRECT_REPOS[pairKey].replace("Xenova/", "")})`,
        approxMb: 90
      };
    }
    if (srcBase === "en" && OPUS_ROMANCE_TARGETS[tgtBase]) {
      return {
        kind: "opus",
        steps: [{ repo: "Xenova/opus-mt-en-ROMANCE", prefix: OPUS_ROMANCE_TARGETS[tgtBase] }],
        repos: ["Xenova/opus-mt-en-ROMANCE"],
        label: `Opus-MT Romance (en → ${tgtBase})`,
        approxMb: 95
      };
    }
    if (tgtBase === "en") {
      return {
        kind: "opus",
        steps: [{ repo: "Xenova/opus-mt-mul-en", prefix: "" }],
        repos: ["Xenova/opus-mt-mul-en"],
        label: "Opus-MT Multilingual → English",
        approxMb: 95
      };
    }
    // 2-step offline pivot: Source -> English -> Target (if en->tgtBase exists in Opus)
    const step1Repo = OPUS_DIRECT_REPOS[`${srcBase}-en`] || "Xenova/opus-mt-mul-en";
    const step2Direct = OPUS_DIRECT_REPOS[`en-${tgtBase}`];
    const step2Romance = OPUS_ROMANCE_TARGETS[tgtBase] ? "Xenova/opus-mt-en-ROMANCE" : null;
    if (step2Direct || step2Romance) {
      const step2Repo = step2Direct || step2Romance;
      const step2Prefix = step2Direct ? "" : OPUS_ROMANCE_TARGETS[tgtBase];
      return {
        kind: "opus-pivot",
        steps: [
          { repo: step1Repo, prefix: "" },
          { repo: step2Repo, prefix: step2Prefix }
        ],
        repos: [...new Set([step1Repo, step2Repo])],
        label: `Opus-MT 2-Step Offline (${srcBase} → en → ${tgtBase})`,
        approxMb: 185
      };
    }
    return null;
  };

  const buildM2mPlan = () => {
    const s = toM2mCode(srcTag);
    const t = toM2mCode(tgtTag);
    if (s && t && !(srcTag === "zh-Hans" && tgtTag === "zh-Hant") && !(srcTag === "zh-Hant" && tgtTag === "zh-Hans")) {
      return {
        kind: "m2m100",
        steps: [{ repo: "Xenova/m2m100_418M", src_lang: s, tgt_lang: t }],
        repos: ["Xenova/m2m100_418M"],
        label: `M2M-100 Universal (${s} → ${t})`,
        approxMb: 470
      };
    }
    return null;
  };

  const buildNllbPlan = () => {
    const s = toNllbCode(srcTag);
    const t = toNllbCode(tgtTag);
    return {
      kind: "nllb200",
      steps: [{ repo: "Xenova/nllb-200-distilled-600M", src_lang: s, tgt_lang: t }],
      repos: ["Xenova/nllb-200-distilled-600M"],
      label: `NLLB-200 Distilled (${s} → ${t})`,
      approxMb: 1140
    };
  };

  if (enginePref === "opus") {
    return buildOpusPlan() || buildM2mPlan() || buildNllbPlan();
  }
  if (enginePref === "m2m100") {
    return buildM2mPlan() || buildNllbPlan();
  }
  if (enginePref === "nllb200") {
    return buildNllbPlan();
  }

  // "auto": Prefer direct single-hop Opus-MT (~90 MB) first; otherwise M2M-100 (direct 100-lang); otherwise NLLB-200 (200-lang)
  const opus = buildOpusPlan();
  if (opus && opus.kind === "opus") return opus;
  const m2m = buildM2mPlan();
  if (m2m) return m2m;
  return buildNllbPlan();
}
