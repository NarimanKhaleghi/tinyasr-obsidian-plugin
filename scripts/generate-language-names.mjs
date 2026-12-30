// Generates src/data/language-names.json: an English display name, a native name and a one-line note for every
// ASR language code in model-catalog.json. Standard codes come from Intl.DisplayNames (CLDR); the engine's own
// non-standard codes (ar-Levantine, no-Bokmål, sr_latn, …) and CLDR's awkward dialect output are overridden below.
//   node scripts/generate-language-names.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const cat = JSON.parse(readFileSync(join(root, "src/data/model-catalog.json"), "utf8"));
const codes = [...new Set(cat.models.flatMap(m => m.languages.map(l => l.code)))].sort();
const en = new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "dialect" });

// code: [english, native, note]
const OVERRIDES = {
  "ar-Levantine": ["Levantine Arabic", "العربية الشامية", "Syria, Lebanon, Jordan, Palestine"],
  "ar-Gulf": ["Gulf Arabic", "العربية الخليجية", "Saudi Arabia, UAE, Kuwait, Qatar, Bahrain, Oman"],
  "ku-Kurmanji": ["Kurdish (Kurmanji)", "kurdî (kurmacî)", "Northern Kurdish, Latin script"],
  "ku-Sorani": ["Kurdish (Sorani)", "کوردی (سۆرانی)", "Central Kurdish, Arabic script"],
  "no-Bokmål": ["Norwegian Bokmål", "norsk bokmål", "The most widely used written Norwegian"],
  "sr_latn": ["Serbian (Latin)", "srpski (latinica)", "Serbian written in Latin script"],
  "uz-Latin-Russian": ["Uzbek (Latin, Russian orthography)", "o‘zbek (lotin, ruscha imlo)", "Latin script with Russian-style spelling of loanwords"],
  "uz-Latn": ["Uzbek (Latin)", "o‘zbek (lotin)", "Standard modern Latin script"],
  "uz-Cyrl": ["Uzbek (Cyrillic)", "ўзбекча (кирилл)", "Cyrillic script, still common in Uzbekistan"],
  "ja-Hira": ["Japanese (Hiragana)", "日本語 (ひらがな)", "Output in hiragana only"],
  "ja-Kana": ["Japanese (Katakana)", "日本語 (カタカナ)", "Output in katakana only"],
  "hi-Deva": ["Hindi (Devanagari)", "हिन्दी (देवनागरी)", "Output in Devanagari script"],
  "mr-Deva": ["Marathi (Devanagari)", "मराठी (देवनागरी)", "Output in Devanagari script"],
};

const names = {};
for (const code of codes) {
  if (OVERRIDES[code]) { const [name, nativeName, note] = OVERRIDES[code]; names[code] = { name, nativeName, note }; continue; }
  let name, nativeName;
  try { name = en.of(code); } catch { name = undefined; }
  try { nativeName = new Intl.DisplayNames([code], { type: "language", languageDisplay: "dialect" }).of(code); } catch { nativeName = undefined; }
  if (!name || name === code) { console.error(`no English name for ${code}`); process.exit(1); }
  names[code] = { name, nativeName: nativeName ?? name };
}
const missing = codes.filter(c => !names[c]);
if (missing.length) { console.error(`missing: ${missing}`); process.exit(1); }
writeFileSync(join(root, "src/data/language-names.json"), JSON.stringify(names, null, "\t") + "\n");
console.log(`wrote src/data/language-names.json (${codes.length} codes, ${Object.keys(OVERRIDES).length} overrides)`);
