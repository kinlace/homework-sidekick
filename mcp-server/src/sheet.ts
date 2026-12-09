// Port of plugin/finland-homework-coach/skills/finland-homework-coach/scripts/make_worksheet.py.
// Keep the two in step: test/parity checks both against the same fixtures.

export interface Problem {
  level?: string;
  text: string;
  parent_note?: string;
  answer?: string;
  work_lines?: number;
  trap?: string;
  trap_note?: string;
}

export type Language = "zh" | "en" | "fi";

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

export interface Sheet {
  /** The parent's language, for the answer page. Default zh. */
  language?: Language;
  title?: string;
  subtitle?: string;
  date?: string;
  keywords?: Array<[string, string]> | string[][];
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

const workLines = (p: Problem) => Math.trunc(p.work_lines ?? 4);

/** Thrown for input the script also refuses; the message is meant for the agent. */
export class SheetError extends Error {}

export function makePracticeSheet(data: Sheet): string {
  const title = esc(data.title ?? "Harjoitus");
  const out = [
    `<!doctype html><html><head><meta charset='utf-8'><title>${title}</title>`,
    `<style>${CSS}</style></head><body>`,
    `<h1>${title}</h1>`,
  ];
  out.push(
    "<div class='meta'><span>Nimi: ____________________</span>" +
      `<span>Päivä: ${esc(data.date ?? "__________")}</span></div>`,
  );
  const kws = data.keywords ?? [];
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
  problems.forEach((p, idx) => {
    const lvl = p.level ? `<span class='lvl'>${esc(p.level)}</span>` : "";
    out.push(`<div class='p'><div class='q'>${lvl}${idx + 1}. ${esc(p.text)}</div>`);
    const lines = workLines(p);
    out.push("<div class='line'></div>".repeat(Math.max(lines, 0)));
    if (lines || p.answer) out.push("<div class='answer-line'>Vastaus: ______________________________</div>");
    out.push("</div>");
  });
  // Parent notes and hints live only on the tear-off page so the child's sheet gives nothing away.
  const t = ANSWER_TEXT[data.language ?? "zh"];
  out.push(`<div class='tear'><div class='cut'>${t.cut}</div>`);
  if (data.subtitle) out.push(`<div class='sub'>${esc(data.subtitle)}</div>`);
  out.push("<ol class='ans'>");
  for (const p of problems) {
    let note = p.parent_note ? `<div class='note'>${t.hint}${esc(p.parent_note)}</div>` : "";
    if (p.trap) {
      const why = p.trap_note ? t.why(esc(p.trap_note)) : "";
      note += `<div class='note'>${t.trap(esc(p.trap), why)}</div>`;
    }
    const fallback = workLines(p) === 0 ? t.redo : "—";
    out.push(`<li>${esc(p.answer || fallback)}${note}</li>`);
  }
  out.push("</ol></div></body></html>");
  return out.join("\n");
}

export function sheetSummary(problems: number): string {
  return `Practice sheet with ${problems} problem${problems === 1 ? "" : "s"}, answers on a tear-off page`;
}
