#!/usr/bin/env python3
"""Make an .ics calendar file with day-1/3/7 oral review reminders.

Each reminder ends with what to do next, so the parent needs nothing else. For a day-1 or day-3
card: right, keep the next reminder; wrong, ask again tomorrow in a different way. For a day-7
card: right, ask once more around day 14 (no reminder is made for it); wrong, the same. An
evening that holds both kinds (cards moved over from a full evening) gets both lines, each
labelled with its days.

Standard library only. Import the file into the phone's calendar (iPhone, Google, Outlook).

Usage:
    python make_review_ics.py cards.json -o kertaus.ics [--start 2026-12-02] [--time 18:30]

cards.json:
[
  {"topic": "jäljellä = 剩下", "ask": "如果你有 20 欧，花了 7 欧，jäljellä 是多少？",
   "key": "说出要用减法：20 - 7 = 13"}
]
"""
import argparse
import datetime as dt
import json
import uuid

OFFSETS = (1, 3, 7)
MAX_PER_DAY = 3


def fold(line):
    """RFC 5545 line folding at 75 octets."""
    b = line.encode("utf-8")
    parts = []
    while len(b) > 75:
        cut = 75
        while (b[cut] & 0xC0) == 0x80:  # do not split a UTF-8 character
            cut -= 1
        parts.append(b[:cut].decode("utf-8"))
        b = b[cut:]
    parts.append(b.decode("utf-8"))
    return "\r\n ".join(parts)


def text(s):
    return str(s).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


# The calendar's own words, one language each. Keep in step with mcp-server/src/calendar.ts.
CAL_TEXT = {
    "zh": {
        "card": lambda off, c: f"[第{off}天] {c.get('topic', '')}\n问：{c.get('ask', '')}\n关键点：{c.get('key', '')}",
        "title": lambda n: f"🍚 饭桌复习 {n} 题（30 秒/题）",
        "alarm": "今晚随口问孩子几个问题",
        "next": "✓ 答对：保留下一次提醒  ✗ 答错：明天换一种问法再问",
        "last": "✓ 答对：第 14 天左右再问一次  ✗ 答错：明天换一种问法再问",
        "early_tag": "[第1/3天] ", "last_tag": "[第7天] ",
    },
    "en": {
        "card": lambda off, c: f"[Day {off}] {c.get('topic', '')}\nAsk: {c.get('ask', '')}\nKey point: {c.get('key', '')}",
        "title": lambda n: f"🍚 Dinner review: {n} question{'' if n == 1 else 's'} (30 s each)",
        "alarm": "Ask your child a few quick questions tonight",
        "next": "✓ Right: keep the next reminder  ✗ Wrong: ask again tomorrow, in a different way",
        "last": "✓ Right: ask once more around day 14  ✗ Wrong: ask again tomorrow, in a different way",
        "early_tag": "[Day 1/3] ", "last_tag": "[Day 7] ",
    },
    "fi": {
        "card": lambda off, c: f"[Päivä {off}] {c.get('topic', '')}\nKysy: {c.get('ask', '')}\nTärkeintä: {c.get('key', '')}",
        "title": lambda n: f"🍚 Ruokapöytäkertaus: {n} {'kysymys' if n == 1 else 'kysymystä'} (30 s / kysymys)",
        "alarm": "Kysy lapselta tänään muutama nopea kysymys",
        "next": "✓ Oikein: pidä seuraava muistutus  ✗ Väärin: kysy huomenna uudelleen toisin sanoin",
        "last": "✓ Oikein: kysy vielä kerran noin viikon päästä  ✗ Väärin: kysy huomenna uudelleen toisin sanoin",
        "early_tag": "[Päivä 1/3] ", "last_tag": "[Päivä 7] ",
    },
}


def next_lines(t, offs):
    """What to do next: day-1/3 cards keep their next reminder, day-7 cards get one more ask."""
    early = any(o < OFFSETS[-1] for o in offs)
    last = OFFSETS[-1] in offs
    if early and last:
        return [t["early_tag"] + t["next"], t["last_tag"] + t["last"]]
    return [t["last"] if last else t["next"]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("json_path")
    ap.add_argument("-o", "--out", default="kertaus.ics")
    ap.add_argument("--start", default=dt.date.today().isoformat(), help="day the topic was corrected")
    ap.add_argument("--time", default="18:30", help="local Helsinki time for the reminder")
    ap.add_argument("--language", default="zh",
                    help="the parent's language, any code; the calendar's own words are zh, en or fi, else en")
    ap.add_argument("--local-time", action="store_true",
                    help="outside Finland: no time zone, so the phone shows the time as written")
    a = ap.parse_args()
    t = CAL_TEXT.get(a.language.lower().split("-")[0], CAL_TEXT["en"])
    with open(a.json_path, encoding="utf-8") as f:
        cards = json.load(f)
    start = dt.date.fromisoformat(a.start)
    hh, mm = map(int, a.time.split(":"))

    # Group cards per day; spill extra cards to following days so no day exceeds MAX_PER_DAY.
    per_day = {}
    for off in OFFSETS:
        for c in cards:
            day = start + dt.timedelta(days=off)
            while len(per_day.get(day, [])) >= MAX_PER_DAY:
                day += dt.timedelta(days=1)
            per_day.setdefault(day, []).append((off, c))

    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//finland-homework-coach//EN",
             "CALSCALE:GREGORIAN"]
    if not a.local_time:
        lines += ["X-WR-TIMEZONE:Europe/Helsinki",
             # Explicit EET/EEST rules so every calendar app reads the time correctly.
             "BEGIN:VTIMEZONE", "TZID:Europe/Helsinki",
             "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0300", "TZNAME:EEST",
             "DTSTART:19700329T030000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
             "BEGIN:STANDARD", "TZOFFSETFROM:+0300", "TZOFFSETTO:+0200", "TZNAME:EET",
             "DTSTART:19701025T040000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
             "END:VTIMEZONE"]
    zone = ":" if a.local_time else ";TZID=Europe/Helsinki:"
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    for day in sorted(per_day):
        items = per_day[day]
        start_dt = dt.datetime(day.year, day.month, day.day, hh, mm)
        end_dt = start_dt + dt.timedelta(minutes=10)
        desc = "\n\n".join([*(t["card"](off, c) for off, c in items),
                              "\n".join(next_lines(t, [off for off, _ in items]))])
        lines += ["BEGIN:VEVENT", f"UID:{uuid.uuid4()}@finland-homework-coach", f"DTSTAMP:{now}",
                  f"DTSTART{zone}{start_dt:%Y%m%dT%H%M%S}",
                  f"DTEND{zone}{end_dt:%Y%m%dT%H%M%S}",
                  fold("SUMMARY:" + text(t["title"](len(items)))),
                  fold("DESCRIPTION:" + text(desc)),
                  "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M",
                  fold("DESCRIPTION:" + text(t["alarm"])), "END:VALARM",
                  "END:VEVENT"]
    lines.append("END:VCALENDAR")
    with open(a.out, "w", encoding="utf-8", newline="") as f:
        f.write("\r\n".join(lines) + "\r\n")
    print(f"Wrote {a.out}: {len(per_day)} reminder days for {len(cards)} card(s).")


if __name__ == "__main__":
    main()
