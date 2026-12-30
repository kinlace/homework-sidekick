#!/usr/bin/env python3
"""Build a printable A4 practice sheet (HTML) with a separate tear-off answer page.

Standard library only, so it runs in Claude's and ChatGPT's code sandboxes.
Chinese/Finnish text renders through the browser's own fonts, so no font files are needed.

Usage:
    python make_worksheet.py sheet.json -o harjoitus.html
    python make_worksheet.py koe.json -o koe.html --page vastaussivu.html    # also the page for the child

--page also writes the self-check answer page: one HTML file the child opens in a browser,
answers on the screen, compares with the model answers and marks. It needs no network.
It is built from ../assets/koe-page.html. The answers are packed inside the file, which hides
them at a glance but does not protect them.

sheet.json:
{
  "language": "zh",                              # optional, the parent's language for the answer page: zh, en or fi
  "school_language": "fi",                       # optional, the language of the homework, any code: fi (default), sv, en, de ...
  "title": "Harjoitus – murtoluvut",          # shown to the child (school language)
  "subtitle": "给家长：第 2 题考的是 jäljellä",  # optional, printed on the answer page only
  "date": "2026-12-02",                          # optional
  "keywords": [["jäljellä", "剩下"], ["yhteensä", "一共"]],   # optional, shown on the child's side as "jäljellä – 剩下"
  "carry_over": ["Lue koko tehtävä ennen kuin lasket"],        # optional, up to 3 short reminders (80 characters each)
  "problems": [
    {"text": "Tee uudelleen vihkoon: kirja s.68 T.1", "work_lines": 0},   # redo the original in the vihko
    {"level": "L1", "text": "Laske: 3/4 + 1/8", "parent_note": "分母不同先通分",  # answer page only
     "answer": "7/8", "work_lines": 4,
     "trap": "4/12", "trap_note": "分子分母分别相加，没有通分"}         # optional, answer page only
  ]
}

Mock exam ("mode": "koe"), for a self-test before a test at school:
{
  "mode": "koe",
  "language": "zh",
  "title": "Ympäristöopin koe – veden kiertokulku",
  "instructions": "Vastaa kysymyksiin katsomatta monistetta.",      # optional, shown to the child
  "problems": [
    {"text": "Mitä tarkoittaa tiivistyminen?", "points": 1, "answer": "vesihöyry muuttuu vedeksi",
     "accept": "höyry muuttuu pisaroiksi", "work_lines": 1},          # accept: other answers that count
    {"text": "Luettele kolme sateen olomuotoa.", "points": 3, "answer": "vesisade, lumi, rae",
     "parent_note": "每答对一个给 1 分"},
    {"text": "Lisätehtävä: Mikä on pohjavesi?", "points": 1, "bonus": true, "answer": "maan alla oleva vesi"}
  ]
}
In koe mode each problem shows its points (a whole number, default 1), the header shows the
maximum (bonus problems not counted) and a blank for the score, work_lines defaults to 2, and
keywords and levels are left out, because a real test has neither.

"carry_over" (both modes) is a short reminder for the child from last time, written in the
school's language, e.g. "Lue koko tehtävä ennen kuin lasket" or "Tarkista yksikkö". It must not
give an answer away. Up to 3 strings, each 80 characters or fewer, printed in a small box at the
end of the child's page. The script refuses more than 3, a longer string, Chinese characters
and error codes such as R1 or V2 (those stay in the chat with the parent).

"hint" on a problem and "teach_back" on the sheet are for the --page file in everyday practice; the
printed sheet and mock exams leave them out. A hint is one guiding question (160 characters or
fewer), shown after the first check when the answer is not recognised, before one more try.
"teach_back": {"ask": "Mistä sanoista tiedät, milloin lasket plussaa ja milloin miinusta?",
"model": "Jäljellä: osa on otettu pois, siis miinusta. Yhteensä: kaikki yhteen, siis plussaa."} (300 characters each) ends the page: the child
explains the idea, then sees the model. Both are in the school's language. The script refuses
Chinese characters in them and a hint that contains the answer.

"school_language" sets every word the script itself prints on the child's page (Nimi/Namn,
Päivä/Datum, Vastaus/Svar, the koe score line and the carry_over box title "Muista viime
kerrasta" / "Kom ihåg från förra gången"). The answer page follows "language".

"trap" is the answer the child's old mistake would give. It must differ from "answer";
the script refuses to build a sheet where they are equal, because such a problem cannot
show whether the mistake is fixed.
"""
import argparse
import base64
import html
import json
import pathlib
import re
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


def points(p, i):
    v = p.get("points", 1)
    if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= MAX_POINTS:
        sys.exit(f"problem {i}: points must be a whole number from 1 to {MAX_POINTS}")
    return v


def carry_over(data):
    items = data.get("carry_over") or []
    if not isinstance(items, list) or not all(isinstance(c, str) for c in items):
        sys.exit("carry_over must be a list of short strings")
    if len(items) > MAX_CARRY:
        sys.exit(f"carry_over has {len(items)} items, at most {MAX_CARRY} are allowed; "
                 "keep the ones that matter most")
    for i, c in enumerate(items, 1):
        if not c.strip():
            sys.exit(f"carry_over item {i} is empty")
        if len(c) > MAX_CARRY_CHARS:
            sys.exit(f"carry_over item {i} is {len(c)} characters, at most {MAX_CARRY_CHARS} "
                     "are allowed; shorten it")
        if not han_allowed(data) and CARRY_CJK.search(c):
            sys.exit(f"carry_over item {i} has Chinese characters; write the reminder for the child "
                     "in the school's language")
        if CARRY_CODE.search(c):
            sys.exit(f"carry_over item {i} has an error code; keep codes in the chat with the parent "
                     "and write a reminder for the child, e.g. \"Tarkista yksikkö\"")
    return items


# The hints and the closing question on the child's web page. Everyday practice only. Keep in step
# with mcp-server/src/sheet.ts.
MAX_HINT_CHARS = 160
MAX_TEACH_CHARS = 300


def child_text(what, v, most, han):
    if not isinstance(v, str) or not v.strip():
        sys.exit(f"{what} is empty")
    if len(v) > most:
        sys.exit(f"{what} is {len(v)} characters, at most {most} are allowed; shorten it")
    if not han and CARRY_CJK.search(v):
        sys.exit(f"{what} has Chinese characters; write it for the child in the school's language")


def plain(s):
    s = str(s).lower().replace(",", ".").replace("\u2212", "-").replace("\u2013", "-")
    return re.sub("(?<=[0-9])[ \u00a0](?=[0-9]{3}(?![0-9]))", "", s)


def holds(text, v):
    """Whether text holds v as separate words. Both come from plain()."""
    def at(i):
        return text[i] if 0 <= i < len(text) else ""

    def wordy(i, step):
        # 18 is not in 18.5
        return at(i).isalnum() or (at(i) == "." and at(i + step).isnumeric())

    return any(text.startswith(v, i) and not wordy(i - 1, -1) and not wordy(i + len(v), 1)
               for i in range(len(text) - len(v) + 1))


def gives_away(hint, p):
    """Whether the hint holds the answer or another accepted answer, with or without its unit.

    What the problem itself already says may be repeated.
    """
    said, text = plain(p["text"]), plain(hint)
    for raw in [p.get("answer") or "", *re.split("[;\n]| / ", str(p.get("accept") or ""))]:
        v = plain(raw).strip().rstrip(".")
        number = re.match("(-?[0-9]+(?:\\.[0-9]+)?)[ \u00a0]*(?:[^\\W\\d_]|[€%°])", v)
        for value in [v, number.group(1)] if number else [v]:
            # Short words such as "on" turn up in any hint.
            if not value or (len(value) < 4 and not any(c.isnumeric() for c in value)):
                continue
            if not holds(said, value) and holds(text, value):
                return True
    return False


def coaching(data):
    for i, p in enumerate(data.get("problems") or [], 1):
        if p.get("hint") is None:
            continue
        child_text(f"problem {i}: hint", p["hint"], MAX_HINT_CHARS, han_allowed(data))
        if gives_away(p["hint"], p):
            sys.exit(f"problem {i}: the hint gives the answer away; ask about the word or the step "
                     "to look at again instead")
    teach = data.get("teach_back")
    if teach is None:
        return
    if not isinstance(teach, dict):
        sys.exit("teach_back must have ask and model")
    child_text("teach_back ask", teach.get("ask"), MAX_TEACH_CHARS, han_allowed(data))
    child_text("teach_back model", teach.get("model"), MAX_TEACH_CHARS, han_allowed(data))


def build(data):
    mode = data.get("mode") or "harjoitus"
    if mode not in ("harjoitus", "koe"):
        sys.exit(f"mode must be \"harjoitus\" or \"koe\", not {mode!r}")
    koe = mode == "koe"
    school = data.get("school_language") or "fi"
    for field, code in (("school_language", school), ("language", data.get("language") or "zh")):
        if not LANGUAGE_CODE.fullmatch(code):
            sys.exit(f"{field} must be a language code such as \"fi\", \"de\" or \"uk\", not {code!r}")
    s = SCHOOL_TEXT.get(base_language(school), SCHOOL_TEXT["en"])
    carry = carry_over(data)
    title = esc(data.get("title", s["title"]))
    css = CSS + KOE_CSS if koe else CSS
    if carry:
        css += CARRY_CSS
    out = [f"<!doctype html><html><head><meta charset='utf-8'><title>{title}</title>",
           f"<style>{css}</style></head><body>", f"<h1>{title}</h1>"]
    out.append(f"<div class='meta'><span>{s['name']}: ____________________</span>"
               f"<span>{s['date']}: {esc(data.get('date', '__________'))}</span></div>")
    kws = [] if koe else (data.get("keywords") or [])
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
    if not koe:
        coaching(data)
    if koe:
        pts = [points(p, i) for i, p in enumerate(problems, 1)]
        top = sum(v for v, p in zip(pts, problems) if not p.get("bonus"))
        if not top:
            sys.exit("a koe needs at least one problem that is not a bonus problem")
        ins = f"{esc(data['instructions'])} · " if data.get("instructions") else ""
        out.append(f"<div class='kw'>{ins}{s['max']}: {top} p. · {s['score']}: ______ / {top}</div>")
    for i, p in enumerate(problems, 1):
        if koe:
            num = "+" if p.get("bonus") else f"{i}."
            out.append(f"<div class='p'><div class='q'>{num} {esc(p['text'])} "
                       f"<span class='pts'>({pts[i - 1]} p.)</span></div>")
        else:
            lvl = f"<span class='lvl'>{esc(p['level'])}</span>" if p.get("level") else ""
            out.append(f"<div class='p'><div class='q'>{lvl}{i}. {esc(p['text'])}</div>")
        lines = int(p.get("work_lines", 2 if koe else 4))
        out.append("<div class='line'></div>" * lines)
        if lines or (p.get("answer") and not koe):
            out.append(f"<div class='answer-line'>{s['answer']}: ______________________________</div>")
        out.append("</div>")
    if carry:
        items = "".join(f"<li>{esc(c)}</li>" for c in carry)
        out.append(f"<div class='carry'><b>{s['carry']}</b><ul>{items}</ul></div>")
    # Parent notes and hints live only on the tear-off page so the child's sheet gives nothing away.
    t = ANSWER_TEXT.get(base_language(data.get("language") or "zh"), ANSWER_TEXT["en"])
    k = KOE_TEXT.get(base_language(data.get("language") or "zh"), KOE_TEXT["en"]) if koe else None
    out.append(f"<div class='tear'><div class='cut'>{k['cut'] if koe else t['cut']}</div>")
    if koe:
        out.append(f"<div class='sub'>{k['rule']}</div>")
    if data.get("subtitle"):
        out.append(f"<div class='sub'>{esc(data['subtitle'])}</div>")
    out.append("<ol class='ans'>")
    for i, p in enumerate(problems, 1):
        note = f"<div class='note'>{t['hint']}{esc(p['parent_note'])}</div>" if p.get("parent_note") else ""
        if koe and p.get("accept"):
            note = f"<div class='note'>{k['accept']}{esc(p['accept'])}</div>" + note
        if p.get("trap"):
            why = t["why"](esc(p["trap_note"])) if p.get("trap_note") else ""
            note += f"<div class='note'>{t['trap'](esc(p['trap']), why)}</div>"
        default = t["redo"] if int(p.get("work_lines", 4)) == 0 else "—"
        pts_txt = ""
        if koe:
            pts_txt = f" <span class='pts'>({pts[i - 1]} p.{k['bonus'] if p.get('bonus') else ''})</span>"
        out.append(f"<li>{esc(p.get('answer') or default)}{pts_txt}{note}</li>")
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

# Mock exam ("koe") only. Keep in step with mcp-server/src/sheet.ts.
MAX_POINTS = 20
KOE_CSS = ".pts { font-weight: 400; color: #444; font-size: 11pt; }\n"
KOE_TEXT = {
    "zh": {"cut": "✂ 答案钥匙和评分（家长保留）", "accept": "也算对：", "bonus": "，附加",
           "rule": "按意思给分：意思对就给分。拼写和复合词分写不扣分（语言课考试除外），单独提醒孩子。"
                   "列举题答对几项给几分。"},
    "en": {"cut": "✂ Answer key and marking (for the parent)", "accept": "Also correct: ", "bonus": ", bonus",
           "rule": "Mark by meaning: give the point when the meaning is right. Don't take points off for "
                   "spelling or a compound word written apart (except in a language test); point them out "
                   "to your child separately. For lists, give a point for each correct item."},
    "fi": {"cut": "✂ Vastaukset ja pisteytys (vanhemmalle)", "accept": "Myös oikein: ", "bonus": ", lisäpiste",
           "rule": "Pisteytä sisällön mukaan: piste, kun ajatus on oikein. Kirjoitusvirheistä tai erikseen "
                   "kirjoitetuista yhdyssanoista ei vähennetä pisteitä (paitsi kielikokeessa); kerro niistä "
                   "lapselle erikseen. Luettelotehtävissä piste jokaisesta oikeasta kohdasta."},
}


# Carry-over box on the child's page, both modes. Keep in step with mcp-server/src/sheet.ts.
MAX_CARRY = 3
MAX_CARRY_CHARS = 80
CARRY_CSS = (".carry { break-inside: avoid; border: 1px solid #888; border-radius: 2mm; "
             "padding: 1.5mm 3mm; margin-top: 4mm; font-size: 10pt; }\n"
             ".carry ul { margin: 1mm 0 0; padding-left: 5mm; }\n")
# Han characters and CJK punctuation, and the error codes R1–R6 / V1–V5: neither belongs on the child's page.
CARRY_CJK = re.compile("[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]")
CARRY_CODE = re.compile("(?<![A-Za-z0-9])(?:R[1-6]|V[1-5])(?![A-Za-z0-9])")

# The words the script prints on the child's page, in the school's language. Keep in step with
# mcp-server/src/sheet.ts.
SCHOOL_TEXT = {
    "fi": {"title": "Harjoitus", "name": "Nimi", "date": "Päivä", "answer": "Vastaus",
           "max": "Maksimipisteet", "score": "Pisteesi", "carry": "Muista viime kerrasta"},
    "sv": {"title": "Övning", "name": "Namn", "date": "Datum", "answer": "Svar",
           "max": "Maxpoäng", "score": "Dina poäng", "carry": "Kom ihåg från förra gången"},
    "en": {"title": "Practice", "name": "Name", "date": "Date", "answer": "Answer", "max": "Total marks", "score": "Your marks", "carry": "Remember from last time"},
    "de": {"title": "Übung", "name": "Name", "date": "Datum", "answer": "Antwort", "max": "Höchstpunktzahl", "score": "Deine Punkte", "carry": "Merk dir vom letzten Mal"},
    "fr": {"title": "Entraînement", "name": "Nom", "date": "Date", "answer": "Réponse", "max": "Total des points", "score": "Tes points", "carry": "À retenir de la dernière fois"},
    "es": {"title": "Práctica", "name": "Nombre", "date": "Fecha", "answer": "Respuesta", "max": "Puntuación máxima", "score": "Tus puntos", "carry": "Recuerda lo de la última vez"},
    "it": {"title": "Esercitazione", "name": "Nome", "date": "Data", "answer": "Risposta", "max": "Punteggio massimo", "score": "I tuoi punti", "carry": "Da ricordare dall’ultima volta"},
    "pt": {"title": "Treino", "name": "Nome", "date": "Data", "answer": "Resposta", "max": "Pontuação máxima", "score": "Os teus pontos", "carry": "Lembra-te do que aprendeste da última vez"},
    "nl": {"title": "Oefening", "name": "Naam", "date": "Datum", "answer": "Antwoord", "max": "Maximaal aantal punten", "score": "Jouw punten", "carry": "Onthoud van de vorige keer"},
    "pl": {"title": "Ćwiczenia", "name": "Imię", "date": "Data", "answer": "Odpowiedź", "max": "Maksymalna liczba punktów", "score": "Twoje punkty", "carry": "Zapamiętaj z ostatniego razu"},
}


# The self-check answer page. The same file is served by the Worker (mcp-server/src/koe-page.ts).
PAGE_TEMPLATE = pathlib.Path(__file__).resolve().parent.parent / "assets" / "koe-page.html"
PAGE_SLOT = 'data-exam=""'


# Homework may be in any language. The page's own words exist in the languages of SCHOOL_TEXT, else they are in English.
LANGUAGE_CODE = re.compile("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}")
# Languages written with Chinese characters or their punctuation, where these belong on the child's page.
HAN = ("zh", "yue", "ja", "ko")


def base_language(code):
    return code.lower().split("-")[0]


def han_allowed(data):
    return base_language(data.get("school_language") or "fi") in HAN


def exam_payload(data):
    """The exam as the answer page reads it: compact JSON. Same as examPayload() in koe-page.ts.

    Call build() first: it refuses the sheets this function does not check.
    """
    # Everyday practice ("m": 1) has no points, and a one-line answer that the page can check:
    # work_lines is for paper.
    koe = data.get("mode") == "koe"
    out = {} if koe else {"m": 1}
    out.update(s=base_language(data.get("school_language") or "fi"), l=data.get("language") or "zh")
    if data.get("title"):
        out["t"] = str(data["title"])
    if data.get("instructions"):
        out["i"] = str(data["instructions"])
    if data.get("carry_over"):
        out["k"] = data["carry_over"]
    if not koe and data.get("teach_back"):
        out["x"] = {"q": data["teach_back"]["ask"], "a": data["teach_back"]["model"]}
    out["p"] = []
    for i, p in enumerate(data["problems"], 1):
        q = {"q": str(p["text"])}
        for short, name in (("a", "answer"), ("c", "accept"), ("n", "parent_note")):
            if p.get(name):
                q[short] = str(p[name])
        if not koe and p.get("hint"):
            q["h"] = p["hint"]
        q["p"] = points(p, i) if koe else 1
        q["w"] = int(p.get("work_lines", 2)) if koe else 1
        if koe and p.get("bonus"):
            q["b"] = 1
        out["p"].append(q)
    return json.dumps(out, ensure_ascii=False, separators=(",", ":"))


def build_page(data):
    try:
        template = PAGE_TEMPLATE.read_text(encoding="utf-8")
    except OSError:
        sys.exit(f"--page needs the template {PAGE_TEMPLATE}, which is missing")
    if template.count(PAGE_SLOT) != 1:
        sys.exit(f"{PAGE_TEMPLATE} must have exactly one {PAGE_SLOT}")
    packed = base64.urlsafe_b64encode(exam_payload(data).encode("utf-8")).decode("ascii").rstrip("=")
    return template.replace(PAGE_SLOT, f'data-exam="j{packed}"')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("json_path")
    ap.add_argument("-o", "--out", default="harjoitus.html")
    ap.add_argument("--page", metavar="HTML", help="also write the self-check answer page here")
    a = ap.parse_args()
    with open(a.json_path, encoding="utf-8") as f:
        data = json.load(f)
    sheet = build(data)
    page = build_page(data) if a.page else None
    with open(a.out, "w", encoding="utf-8") as f:
        f.write(sheet)
    print(f"Wrote {a.out} ({len(data['problems'])} problems). Open in a browser and print on A4.")
    if page:
        with open(a.page, "w", encoding="utf-8") as f:
            f.write(page)
        print(f"Wrote {a.page}. The answer page: open in a browser, answer on the screen.")


if __name__ == "__main__":
    main()
