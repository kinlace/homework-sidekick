// Port of plugin/finland-homework-coach/skills/finland-homework-coach/scripts/make_worksheet.py.
// Keep the two in step: test/parity checks both against the same fixtures.

export interface Problem {
  level?: string;
  text: string;
  parent_note?: string;
  answer?: string;
  work_lines?: number;
  /** Everyday practice only, web page only: a guiding question for the child after the first try, in the school's language. */
  hint?: string;
  trap?: string;
  trap_note?: string;
  /** Mock exam only: points for this problem, a whole number 1–20. Default 1. */
  points?: number;
  /** Mock exam only: other answers that also count. Answer page only. */
  accept?: string;
  /** Mock exam only: a bonus problem, not counted in the maximum. */
  bonus?: boolean;
}

import { baseLanguage, LANGUAGE_CODE, type Language, wordsIn } from "./calendar";

// The answer page's own words, in the parent's language. Keep in step with make_worksheet.py.
const ANSWER_TEXT: Record<Language, { cut: string; hint: string; trap: (t: string, why: string) => string; why: (n: string) => string; redo: string }> = {
  zh: {
    cut: "✂ 答案页（家长保留）",
    hint: "提示：",
    trap: (t, why) => `⚠️ 如果孩子算出 ${t}，就是老毛病又犯了${why}`,
    why: (n) => `（${n}）`,
    redo: "对照课本答案或老师原来的批改",
  },
  en: {
    cut: "✂ Answers (for the parent)",
    hint: "Hint: ",
    trap: (t, why) => `⚠️ If your child gets ${t}, it's the old mistake again${why}`,
    why: (n) => ` (${n})`,
    redo: "Check against the textbook answers or the teacher's marking",
  },
  fi: {
    cut: "✂ Vastaukset (vanhemmalle)",
    hint: "Vinkki: ",
    trap: (t, why) => `⚠️ Jos lapsi saa vastaukseksi ${t}, vanha virhe toistuu${why}`,
    why: (n) => ` (${n})`,
    redo: "Vertaa oppikirjan vastauksiin tai opettajan korjauksiin",
  },
};

// Mock exam ("koe") only. Keep in step with make_worksheet.py.
export const MAX_POINTS = 20;
const KOE_CSS = ".pts { font-weight: 400; color: #444; font-size: 11pt; }\n";
const KOE_TEXT: Record<Language, { cut: string; accept: string; bonus: string; rule: string }> = {
  zh: {
    cut: "✂ 答案钥匙和评分（家长保留）",
    accept: "也算对：",
    bonus: "，附加",
    rule: "按意思给分：意思对就给分。拼写和复合词分写不扣分（语言课考试除外），单独提醒孩子。列举题答对几项给几分。",
  },
  en: {
    cut: "✂ Answer key and marking (for the parent)",
    accept: "Also correct: ",
    bonus: ", bonus",
    rule:
      "Mark by meaning: give the point when the meaning is right. Don't take points off for " +
      "spelling or a compound word written apart (except in a language test); point them out " +
      "to your child separately. For lists, give a point for each correct item.",
  },
  fi: {
    cut: "✂ Vastaukset ja pisteytys (vanhemmalle)",
    accept: "Myös oikein: ",
    bonus: ", lisäpiste",
    rule:
      "Pisteytä sisällön mukaan: piste, kun ajatus on oikein. Kirjoitusvirheistä tai erikseen " +
      "kirjoitetuista yhdyssanoista ei vähennetä pisteitä (paitsi kielikokeessa); kerro niistä " +
      "lapselle erikseen. Luettelotehtävissä piste jokaisesta oikeasta kohdasta.",
  },
};

// Carry-over box on the child's page, both modes. Keep in step with make_worksheet.py.
export const MAX_CARRY = 3;
export const MAX_CARRY_CHARS = 80;
const CARRY_CSS =
  ".carry { break-inside: avoid; border: 1px solid #888; border-radius: 2mm; " +
  "padding: 1.5mm 3mm; margin-top: 4mm; font-size: 10pt; }\n" +
  ".carry ul { margin: 1mm 0 0; padding-left: 5mm; }\n";
// Han characters and CJK punctuation, and the error codes R1–R6 / V1–V5: neither belongs on the child's page.
const CARRY_CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const CARRY_CODE = /(?<![A-Za-z0-9])(?:R[1-6]|V[1-5])(?![A-Za-z0-9])/;

/** Homework may be in any language. The page's own words exist in these, else they are in English. */
// The words printed on the child's page, in the homework's language. Keep in step with make_worksheet.py.
const SCHOOL_TEXT: Record<string, { title: string; name: string; date: string; answer: string; max: string; score: string; carry: string }> = {
  fi: { title: "Harjoitus", name: "Nimi", date: "Päivä", answer: "Vastaus", max: "Maksimipisteet", score: "Pisteesi", carry: "Muista viime kerrasta" },
  sv: { title: "Övning", name: "Namn", date: "Datum", answer: "Svar", max: "Maxpoäng", score: "Dina poäng", carry: "Kom ihåg från förra gången" },
  en: { title: "Practice", name: "Name", date: "Date", answer: "Answer", max: "Total marks", score: "Your marks", carry: "Remember from last time" },
  de: { title: "Übung", name: "Name", date: "Datum", answer: "Antwort", max: "Höchstpunktzahl", score: "Deine Punkte", carry: "Merk dir vom letzten Mal" },
  fr: { title: "Entraînement", name: "Nom", date: "Date", answer: "Réponse", max: "Total des points", score: "Tes points", carry: "À retenir de la dernière fois" },
  es: { title: "Práctica", name: "Nombre", date: "Fecha", answer: "Respuesta", max: "Puntuación máxima", score: "Tus puntos", carry: "Recuerda lo de la última vez" },
  it: { title: "Esercitazione", name: "Nome", date: "Data", answer: "Risposta", max: "Punteggio massimo", score: "I tuoi punti", carry: "Da ricordare dall’ultima volta" },
  pt: { title: "Treino", name: "Nome", date: "Data", answer: "Resposta", max: "Pontuação máxima", score: "Os teus pontos", carry: "Lembra-te do que aprendeste da última vez" },
  nl: { title: "Oefening", name: "Naam", date: "Datum", answer: "Antwoord", max: "Maximaal aantal punten", score: "Jouw punten", carry: "Onthoud van de vorige keer" },
  pl: { title: "Ćwiczenia", name: "Imię", date: "Data", answer: "Odpowiedź", max: "Maksymalna liczba punktów", score: "Twoje punkty", carry: "Zapamiętaj z ostatniego razu" },
};
export const PAGE_LANGUAGES = Object.keys(SCHOOL_TEXT);

export interface Sheet {
  /** "harjoitus" (default): a practice sheet. "koe": a mock exam with points. */
  mode?: "harjoitus" | "koe";
  /** Mock exam only: instructions shown to the child above the problems. */
  instructions?: string;
  /** The parent's language, for the answer page. Default zh; English words when it is another one than zh, en or fi. */
  language?: string;
  /** The homework's language, any language code. Default fi. */
  school_language?: string;
  title?: string;
  subtitle?: string;
  date?: string;
  keywords?: Array<[string, string]> | string[][];
  /** Reminders for the child from last time, in the school's language: up to 3 strings of at most 80 characters, on the child's page. */
  carry_over?: string[];
  /** Everyday practice only, web page only: the child explains the idea at the end, in the school's language. */
  teach_back?: { ask: string; model: string };
  problems: Problem[];
}

const CSS = `
@page { size: A4; margin: 16mm 16mm 18mm 16mm; }
* { box-sizing: border-box; }
body { font-family: -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB",
       "Microsoft YaHei", "Noto Sans CJK SC", Arial, sans-serif;
       color: #111; font-size: 13pt; line-height: 1.45; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 2mm; }
.sub { color: #555; font-size: 10.5pt; margin-bottom: 3mm; }
.meta { display: flex; justify-content: space-between; font-size: 11pt;
        border-bottom: 1.5px solid #111; padding-bottom: 2mm; margin-bottom: 5mm; }
.kw { border: 1px dashed #888; border-radius: 3mm; padding: 2mm 4mm; margin-bottom: 6mm;
      font-size: 11pt; }
.kw b { margin-right: 1mm; }
.p { break-inside: avoid; margin-bottom: 7mm; }
.p .q { font-weight: 600; }
.p .lvl { display: inline-block; font-size: 9pt; border: 1px solid #111; border-radius: 2mm;
          padding: 0 1.5mm; margin-right: 2mm; vertical-align: middle; }
.p .note { font-size: 9.5pt; color: #666; margin-top: 1mm; }
.line { border-bottom: 1px solid #bbb; height: 9mm; }
.answer-line { margin-top: 2mm; font-size: 11pt; }
.tear { break-before: page; }
.cut { border-top: 2px dashed #999; text-align: center; font-size: 9pt; color: #888;
       padding-top: 1mm; margin-bottom: 6mm; }
.ans li { margin-bottom: 3mm; }
.ans .note { font-size: 10pt; color: #555; }
@media screen { body { max-width: 190mm; margin: 10mm auto; } }
`;

/** Same as Python's html.escape(str(s or "")). */
function esc(s: unknown): string {
  return String(s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

function norm(v: unknown): string {
  return String(v || "").replaceAll(" ", "").replaceAll(",", ".").toLowerCase();
}

const workLines = (p: Problem, koe = false) => Math.trunc(p.work_lines ?? (koe ? 2 : 4));

/** Thrown for input the script also refuses; the message is meant for the agent. */
export class SheetError extends Error {}

function points(p: Problem, i: number): number {
  const v = p.points ?? 1;
  if (!Number.isInteger(v) || v < 1 || v > MAX_POINTS) {
    throw new SheetError(`problem ${i}: points must be a whole number from 1 to ${MAX_POINTS}`);
  }
  return v;
}

function carryOver(data: Sheet): string[] {
  const items = data.carry_over ?? [];
  if (!Array.isArray(items) || !items.every((c) => typeof c === "string")) {
    throw new SheetError("carry_over must be a list of short strings");
  }
  if (items.length > MAX_CARRY) {
    throw new SheetError(
      `carry_over has ${items.length} items, at most ${MAX_CARRY} are allowed; keep the ones that matter most`,
    );
  }
  items.forEach((c, idx) => {
    if (!c.trim()) throw new SheetError(`carry_over item ${idx + 1} is empty`);
    // Count code points, as Python's len() does, not UTF-16 units.
    const n = [...c].length;
    if (n > MAX_CARRY_CHARS) {
      throw new SheetError(
        `carry_over item ${idx + 1} is ${n} characters, at most ${MAX_CARRY_CHARS} are allowed; shorten it`,
      );
    }
    if (!hanAllowed(data) && CARRY_CJK.test(c)) {
      throw new SheetError(
        `carry_over item ${idx + 1} has Chinese characters; write the reminder for the child in the school's language`,
      );
    }
    if (CARRY_CODE.test(c)) {
      throw new SheetError(
        `carry_over item ${idx + 1} has an error code; keep codes in the chat with the parent ` +
          'and write a reminder for the child, e.g. "Tarkista yksikkö"',
      );
    }
  });
  return items;
}

/** The hints and the closing question on the child's web page. Everyday practice only. Keep in step with make_worksheet.py. */
export const MAX_HINT_CHARS = 160;
export const MAX_TEACH_CHARS = 300;

/** Languages written with Chinese characters or their punctuation, where these belong on the child's page. */
const HAN = ["zh", "yue", "ja", "ko"];
const hanAllowed = (data: Sheet) => HAN.includes(baseLanguage(data.school_language || "fi"));

function childText(what: string, v: unknown, max: number, han: boolean): void {
  if (typeof v !== "string" || !v.trim()) throw new SheetError(`${what} is empty`);
  const n = [...v].length;
  if (n > max) throw new SheetError(`${what} is ${n} characters, at most ${max} are allowed; shorten it`);
  if (!han && CARRY_CJK.test(v)) {
    throw new SheetError(`${what} has Chinese characters; write it for the child in the school's language`);
  }
}

const plain = (s: string) =>
  s.toLowerCase().replaceAll(",", ".").replace(/[−–]/g, "-").replace(/(?<=[0-9])[ \u00a0](?=[0-9]{3}(?![0-9]))/g, "");

/** Whether `inside` holds `value` as separate words. Both come from plain(). */
function holds(inside: string, value: string): boolean {
  const text = [...inside];
  const v = [...value];
  const wordy = (i: number, step: number) => {
    const c = text[i] ?? "";
    // 18 is not in 18.5
    return /[\p{L}\p{N}]/u.test(c) || (c === "." && /\p{N}/u.test(text[i + step] ?? ""));
  };
  for (let i = 0; i + v.length <= text.length; i++) {
    if (v.every((c, j) => text[i + j] === c) && !wordy(i - 1, -1) && !wordy(i + v.length, 1)) return true;
  }
  return false;
}

/**
 * Whether the hint holds the answer or another accepted answer, with or without its unit. What the
 * problem itself already says may be repeated.
 */
function givesAway(hint: string, p: Problem): boolean {
  const said = plain(p.text);
  const values = [p.answer ?? "", ...(p.accept ?? "").split(/;|\n| \/ /)].flatMap((raw) => {
    const v = plain(raw).trim().replace(/\.+$/, "");
    const number = /^(-?[0-9]+(?:\.[0-9]+)?)[ \u00a0]*[\p{L}€%°]/u.exec(v);
    return number ? [v, number[1]] : [v];
  });
  return values.some((v) => {
    // Short words such as "on" turn up in any hint.
    if (!v || ([...v].length < 4 && !/\p{N}/u.test(v))) return false;
    return !holds(said, v) && holds(plain(hint), v);
  });
}

function coaching(data: Sheet): void {
  (data.problems ?? []).forEach((p, idx) => {
    if (p.hint === undefined || p.hint === null) return;
    childText(`problem ${idx + 1}: hint`, p.hint, MAX_HINT_CHARS, hanAllowed(data));
    if (givesAway(p.hint, p)) {
      throw new SheetError(
        `problem ${idx + 1}: the hint gives the answer away; ask about the word or the step to look at again instead`,
      );
    }
  });
  if (data.teach_back === undefined || data.teach_back === null) return;
  childText("teach_back ask", data.teach_back.ask, MAX_TEACH_CHARS, hanAllowed(data));
  childText("teach_back model", data.teach_back.model, MAX_TEACH_CHARS, hanAllowed(data));
}

export function makePracticeSheet(data: Sheet): string {
  const mode = data.mode || "harjoitus";
  if (mode !== "harjoitus" && mode !== "koe") {
    throw new SheetError(`mode must be "harjoitus" or "koe", not '${mode}'`);
  }
  const koe = mode === "koe";
  const school = data.school_language || "fi";
  for (const [field, code] of [["school_language", school], ["language", data.language || "zh"]]) {
    if (!LANGUAGE_CODE.test(code)) {
      throw new SheetError(`${field} must be a language code such as "fi", "de" or "uk", not '${code}'`);
    }
  }
  const s = SCHOOL_TEXT[Object.hasOwn(SCHOOL_TEXT, baseLanguage(school)) ? baseLanguage(school) : "en"];
  const title = esc(data.title ?? s.title);
  const carry = carryOver(data);
  const css = (koe ? CSS + KOE_CSS : CSS) + (carry.length ? CARRY_CSS : "");
  const out = [
    `<!doctype html><html><head><meta charset='utf-8'><title>${title}</title>`,
    `<style>${css}</style></head><body>`,
    `<h1>${title}</h1>`,
  ];
  out.push(
    `<div class='meta'><span>${s.name}: ____________________</span>` +
      `<span>${s.date}: ${esc(data.date ?? "__________")}</span></div>`,
  );
  const kws = koe ? [] : (data.keywords ?? []);
  if (kws.length) {
    const items = kws.map(([fi, tr]) => `<b>${esc(fi)}</b> – ${esc(tr)}`).join(" · ");
    out.push(`<div class='kw'>🔑 ${items}</div>`);
  }
  const problems = data.problems ?? [];
  if (!problems.length) throw new SheetError("sheet.json has no problems");
  problems.forEach((p, idx) => {
    if (p.trap && norm(p.trap) === norm(p.answer)) {
      throw new SheetError(
        `problem ${idx + 1}: trap answer equals the correct answer (${p.trap}); ` +
          "change the numbers so the old mistake gives a different result",
      );
    }
  });
  if (!koe) coaching(data);
  let pts: number[] = [];
  if (koe) {
    pts = problems.map((p, idx) => points(p, idx + 1));
    const top = pts.reduce((sum, v, idx) => (problems[idx].bonus ? sum : sum + v), 0);
    if (!top) throw new SheetError("a koe needs at least one problem that is not a bonus problem");
    const ins = data.instructions ? `${esc(data.instructions)} · ` : "";
    out.push(`<div class='kw'>${ins}${s.max}: ${top} p. · ${s.score}: ______ / ${top}</div>`);
  }
  problems.forEach((p, idx) => {
    if (koe) {
      const num = p.bonus ? "+" : `${idx + 1}.`;
      out.push(`<div class='p'><div class='q'>${num} ${esc(p.text)} <span class='pts'>(${pts[idx]} p.)</span></div>`);
    } else {
      const lvl = p.level ? `<span class='lvl'>${esc(p.level)}</span>` : "";
      out.push(`<div class='p'><div class='q'>${lvl}${idx + 1}. ${esc(p.text)}</div>`);
    }
    const lines = workLines(p, koe);
    out.push("<div class='line'></div>".repeat(Math.max(lines, 0)));
    if (lines || (p.answer && !koe)) out.push(`<div class='answer-line'>${s.answer}: ______________________________</div>`);
    out.push("</div>");
  });
  if (carry.length) {
    const items = carry.map((c) => `<li>${esc(c)}</li>`).join("");
    out.push(`<div class='carry'><b>${s.carry}</b><ul>${items}</ul></div>`);
  }
  // Parent notes and hints live only on the tear-off page so the child's sheet gives nothing away.
  const t = ANSWER_TEXT[wordsIn(data.language || "zh")];
  const k = KOE_TEXT[wordsIn(data.language || "zh")];
  out.push(`<div class='tear'><div class='cut'>${koe ? k.cut : t.cut}</div>`);
  if (koe) out.push(`<div class='sub'>${k.rule}</div>`);
  if (data.subtitle) out.push(`<div class='sub'>${esc(data.subtitle)}</div>`);
  out.push("<ol class='ans'>");
  problems.forEach((p, idx) => {
    let note = p.parent_note ? `<div class='note'>${t.hint}${esc(p.parent_note)}</div>` : "";
    if (koe && p.accept) note = `<div class='note'>${k.accept}${esc(p.accept)}</div>` + note;
    if (p.trap) {
      const why = p.trap_note ? t.why(esc(p.trap_note)) : "";
      note += `<div class='note'>${t.trap(esc(p.trap), why)}</div>`;
    }
    const fallback = workLines(p) === 0 ? t.redo : "—";
    const ptsTxt = koe ? ` <span class='pts'>(${pts[idx]} p.${p.bonus ? k.bonus : ""})</span>` : "";
    out.push(`<li>${esc(p.answer || fallback)}${ptsTxt}${note}</li>`);
  });
  out.push("</ol></div></body></html>");
  return out.join("\n");
}

export function sheetSummary(problems: number, koe = false): string {
  if (koe) return `Mock exam with ${problems} question${problems === 1 ? "" : "s"}, answer key on a tear-off page`;
  return `Practice sheet with ${problems} problem${problems === 1 ? "" : "s"}, answers on a tear-off page`;
}
