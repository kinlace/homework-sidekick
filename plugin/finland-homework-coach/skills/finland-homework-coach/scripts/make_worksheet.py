#!/usr/bin/env python3
"""Build a printable A4 practice sheet (HTML) with a separate tear-off answer page.

Standard library only, so it runs in Claude's and ChatGPT's code sandboxes.
Chinese/Finnish text renders through the browser's own fonts, so no font files are needed.

Usage:
    python make_worksheet.py sheet.json -o harjoitus.html

sheet.json:
{
  "language": "zh",                              # optional, the parent's language for the answer page: zh, en or fi
  "title": "Harjoitus – murtoluvut",          # shown to the child (school language)
  "subtitle": "给家长：第 2 题考的是 jäljellä",  # optional, printed on the answer page only
  "date": "2026-12-02",                          # optional
  "keywords": [["jäljellä", "剩下"], ["yhteensä", "一共"]],   # optional, shown on the child's side as "jäljellä – 剩下"
  "problems": [
    {"text": "Tee uudelleen vihkoon: kirja s.68 T.1", "work_lines": 0},   # redo the original in the vihko
    {"level": "L1", "text": "Laske: 3/4 + 1/8", "parent_note": "分母不同先通分",  # answer page only
     "answer": "7/8", "work_lines": 4,
     "trap": "4/12", "trap_note": "分子分母分别相加，没有通分"}         # optional, answer page only
  ]
}

"trap" is the answer the child's old mistake would give. It must differ from "answer";
the script refuses to build a sheet where they are equal, because such a problem cannot
show whether the mistake is fixed.
"""
import argparse
import html
import json
import sys

CSS = """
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
"""


def esc(s):
    return html.escape(str(s or ""))


def norm(v):
    return str(v or "").replace(" ", "").replace(",", ".").lower()


def build(data):
    title = esc(data.get("title", "Harjoitus"))
    out = [f"<!doctype html><html><head><meta charset='utf-8'><title>{title}</title>",
           f"<style>{CSS}</style></head><body>", f"<h1>{title}</h1>"]
    out.append("<div class='meta'><span>Nimi: ____________________</span>"
               f"<span>Päivä: {esc(data.get('date', '__________'))}</span></div>")
    kws = data.get("keywords") or []
    if kws:
        items = " · ".join(f"<b>{esc(fi)}</b> – {esc(tr)}" for fi, tr in kws)
        out.append(f"<div class='kw'>🔑 {items}</div>")
    problems = data.get("problems") or []
    if not problems:
        sys.exit("sheet.json has no problems")
    for i, p in enumerate(problems, 1):
        if p.get("trap") and norm(p["trap"]) == norm(p.get("answer")):
            sys.exit(f"problem {i}: trap answer equals the correct answer ({p['trap']}); "
                     "change the numbers so the old mistake gives a different result")
    for i, p in enumerate(problems, 1):
        lvl = f"<span class='lvl'>{esc(p['level'])}</span>" if p.get("level") else ""
        out.append(f"<div class='p'><div class='q'>{lvl}{i}. {esc(p['text'])}</div>")
        lines = int(p.get("work_lines", 4))
        out.append("<div class='line'></div>" * lines)
        if lines or p.get("answer"):
            out.append("<div class='answer-line'>Vastaus: ______________________________</div>")
        out.append("</div>")
    # Parent notes and hints live only on the tear-off page so the child's sheet gives nothing away.
    t = ANSWER_TEXT[data.get("language") or "zh"]
    out.append(f"<div class='tear'><div class='cut'>{t['cut']}</div>")
    if data.get("subtitle"):
        out.append(f"<div class='sub'>{esc(data['subtitle'])}</div>")
    out.append("<ol class='ans'>")
    for p in problems:
        note = f"<div class='note'>{t['hint']}{esc(p['parent_note'])}</div>" if p.get("parent_note") else ""
        if p.get("trap"):
            why = t["why"](esc(p["trap_note"])) if p.get("trap_note") else ""
            note += f"<div class='note'>{t['trap'](esc(p['trap']), why)}</div>"
        default = t["redo"] if int(p.get("work_lines", 4)) == 0 else "—"
        out.append(f"<li>{esc(p.get('answer') or default)}{note}</li>")
    out.append("</ol></div></body></html>")
    return "\n".join(out)


# The answer page's own words, in the parent's language. Keep in step with mcp-server/src/sheet.ts.
ANSWER_TEXT = {
    "zh": {"cut": "✂ 答案页（家长保留）", "hint": "提示：",
           "trap": lambda t, why: f"⚠️ 如果孩子算出 {t}，就是老毛病又犯了{why}",
           "why": lambda n: f"（{n}）", "redo": "对照课本答案或老师原来的批改"},
    "en": {"cut": "✂ Answers (for the parent)", "hint": "Hint: ",
           "trap": lambda t, why: f"⚠️ If your child gets {t}, it's the old mistake again{why}",
           "why": lambda n: f" ({n})", "redo": "Check against the textbook answers or the teacher's marking"},
    "fi": {"cut": "✂ Vastaukset (vanhemmalle)", "hint": "Vinkki: ",
           "trap": lambda t, why: f"⚠️ Jos lapsi saa vastaukseksi {t}, vanha virhe toistuu{why}",
           "why": lambda n: f" ({n})", "redo": "Vertaa oppikirjan vastauksiin tai opettajan korjauksiin"},
}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("json_path")
    ap.add_argument("-o", "--out", default="harjoitus.html")
    a = ap.parse_args()
    with open(a.json_path, encoding="utf-8") as f:
        data = json.load(f)
    with open(a.out, "w", encoding="utf-8") as f:
        f.write(build(data))
    print(f"Wrote {a.out} ({len(data['problems'])} problems). Open in a browser and print on A4.")


if __name__ == "__main__":
    main()
