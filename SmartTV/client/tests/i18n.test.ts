import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import translations from "../../../shared/translations.json" with { type: "json" };
import settingsSections from "../../../shared/settings-sections.json" with { type: "json" };
import playbackLanguages from "../../../shared/playback-languages.json" with { type: "json" };
import shellAppearance from "../../../shared/shell-appearance.json" with { type: "json" };
import termsData from "../../../shared/terms.json" with { type: "json" };
import { normalizeLanguage, translate } from "../src/i18n";
import { defaults, load } from "../src/store";

type Entry = { tr?: string; fr?: string; it?: string };
const dict = translations as Record<string, Entry>;
const placeholders = (text: string) =>
  [...new Set(text.match(/\{[a-zA-Z0-9_]+\}/g) || [])].sort().join(",");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(item.name)) out.push(full);
  }
  return out;
}

function collectEnglishKeys(srcDir: string): Set<string> {
  const keys = new Set<string>();
  const stringLit = /(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/y;
  const unescape = (raw: string, quote: string) =>
    raw
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, "\\")
      .replace(new RegExp(`\\\\${quote}`, "g"), quote);

  for (const file of walk(srcDir)) {
    const code = fs.readFileSync(file, "utf8");
    const callRe = /\b(?:t|translate)\s*\(/g;
    let match: RegExpExecArray | null;
    while ((match = callRe.exec(code)) !== null) {
      let pos = callRe.lastIndex;
      const skipWs = () => {
        while (pos < code.length && /\s/.test(code[pos])) pos++;
      };
      skipWs();
      // translate(language, de, en) takes 3 args; skip the first arg if it is not a string literal
      if (match[0].startsWith("translate")) {
        const comma = code.indexOf(",", pos);
        if (comma === -1) continue;
        pos = comma + 1;
        skipWs();
      }
      stringLit.lastIndex = pos;
      const first = stringLit.exec(code);
      if (!first) continue;
      pos = stringLit.lastIndex;
      skipWs();
      if (code[pos] !== ",") continue;
      pos++;
      skipWs();
      stringLit.lastIndex = pos;
      const second = stringLit.exec(code);
      if (!second) continue;
      const en = second[1] !== undefined
        ? unescape(second[1], '"')
        : unescape(second[2], "'");
      if (en.length > 0) keys.add(en);
    }
  }
  // Shared JSON files rendered via t(item.de, item.en)
  for (const section of settingsSections) keys.add(section.en);
  for (const lang of playbackLanguages) keys.add(lang.en);
  for (const shortcut of shellAppearance.remoteShortcuts) {
    keys.add(shortcut.en);
    if ("playerEn" in shortcut && typeof shortcut.playerEn === "string") {
      keys.add(shortcut.playerEn);
    }
  }
  return keys;
}

test("every t(de, en) call has non-empty tr/fr/it entries with matching placeholders", () => {
  const srcDir = path.resolve(import.meta.dirname, "../src");
  const keys = collectEnglishKeys(srcDir);
  assert.ok(keys.size > 100, `Expected >100 translation keys, found ${keys.size}`);
  const missing: string[] = [];
  const badPlaceholders: string[] = [];
  for (const key of [...keys].sort()) {
    const entry = dict[key];
    if (!entry || !entry.tr?.trim() || !entry.fr?.trim() || !entry.it?.trim()) {
      missing.push(key);
      continue;
    }
    const expected = placeholders(key);
    for (const lang of ["tr", "fr", "it"] as const) {
      if (placeholders(entry[lang]!) !== expected) {
        badPlaceholders.push(`${key} [${lang}]: expected "${expected}" got "${placeholders(entry[lang]!)}"`);
      }
    }
  }
  assert.deepEqual(missing, [], `Missing translations: ${JSON.stringify(missing, null, 2)}`);
  assert.deepEqual(badPlaceholders, [], `Placeholder mismatches: ${JSON.stringify(badPlaceholders, null, 2)}`);
});

test("language normalization and translation lookup support all 5 languages", () => {
  for (const lang of ["de", "en", "tr", "fr", "it"] as const) {
    assert.equal(normalizeLanguage(lang), lang);
  }
  assert.equal(normalizeLanguage("es"), "de");
  assert.equal(normalizeLanguage(undefined), "de");
  assert.equal(translate("de", "Einstellungen", "Settings"), "Einstellungen");
  assert.equal(translate("en", "Einstellungen", "Settings"), "Settings");
  assert.notEqual(translate("tr", "Einstellungen", "Settings"), "Settings");
  assert.notEqual(translate("fr", "Einstellungen", "Settings"), "Settings");
  assert.notEqual(translate("it", "Einstellungen", "Settings"), "Settings");
});

test("store defaults termsAccepted to 0 and maps unknown languages to de", () => {
  assert.equal(defaults.termsAccepted, 0);
  const loaded = load({
    getItem: () => JSON.stringify({ version: 1, profiles: [], settings: { language: "xx" } }),
  });
  assert.equal(loaded.settings.language, "de");
  assert.equal(loaded.settings.termsAccepted, 0);

  const accepted = load({
    getItem: () =>
      JSON.stringify({
        version: 1,
        profiles: [],
        settings: { language: "fr", termsAccepted: termsData.version },
      }),
  });
  assert.equal(accepted.settings.language, "fr");
  assert.equal(accepted.settings.termsAccepted, termsData.version);
});
