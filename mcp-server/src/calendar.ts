// Port of plugin/finland-homework-coach/skills/finland-homework-coach/scripts/make_review_ics.py.
// Keep the two in step: test/parity checks both against the same fixtures.

export interface ReviewCard {
  topic: string;
  ask: string;
  key: string;
}

export interface ReviewCalendar {
  ics: string;
  reminderDays: number;
  /** The evenings that get a reminder, YYYY-MM-DD, in order. */
  reminderDates: string[];
  cards: number;
}

const OFFSETS = [1, 3, 7] as const;

export type Language = "zh" | "en" | "fi";
export const LANGUAGES = ["zh", "en", "fi"] as const;
/** A language code such as "uk" or "pt-BR". */
export const LANGUAGE_CODE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;
export const baseLanguage = (code: string) => code.toLowerCase().split("-")[0];
/** Any parent language is welcome. The file's own few words are in it when they exist, else in English. */
export function wordsIn(language: string): Language {
  const base = baseLanguage(language);
  return (LANGUAGES as readonly string[]).includes(base) ? (base as Language) : "en";
}

// The calendar's own words, one language each. Keep in step with make_review_ics.py.
const CAL_TEXT: Record<Language, { card: (off: number, c: ReviewCard) => string; title: (n: number) => string; alarm: string; next: string; last: string; early_tag: string; last_tag: string }> = {
  zh: {
    card: (off, c) => `[第${off}天] ${c.topic ?? ""}\n问：${c.ask ?? ""}\n关键点：${c.key ?? ""}`,
    title: (n) => `🍚 饭桌复习 ${n} 题（30 秒/题）`,
    alarm: "今晚随口问孩子几个问题",
    next: "✓ 答对：保留下一次提醒  ✗ 答错：明天换一种问法再问",
    last: "✓ 答对：第 14 天左右再问一次  ✗ 答错：明天换一种问法再问",
    early_tag: "[第1/3天] ",
    last_tag: "[第7天] ",
  },
  en: {
    card: (off, c) => `[Day ${off}] ${c.topic ?? ""}\nAsk: ${c.ask ?? ""}\nKey point: ${c.key ?? ""}`,
    title: (n) => `🍚 Dinner review: ${n} question${n === 1 ? "" : "s"} (30 s each)`,
    alarm: "Ask your child a few quick questions tonight",
    next: "✓ Right: keep the next reminder  ✗ Wrong: ask again tomorrow, in a different way",
    last: "✓ Right: ask once more around day 14  ✗ Wrong: ask again tomorrow, in a different way",
    early_tag: "[Day 1/3] ",
    last_tag: "[Day 7] ",
  },
  fi: {
    card: (off, c) => `[Päivä ${off}] ${c.topic ?? ""}\nKysy: ${c.ask ?? ""}\nTärkeintä: ${c.key ?? ""}`,
    title: (n) => `🍚 Ruokapöytäkertaus: ${n} ${n === 1 ? "kysymys" : "kysymystä"} (30 s / kysymys)`,
    alarm: "Kysy lapselta tänään muutama nopea kysymys",
    next: "✓ Oikein: pidä seuraava muistutus  ✗ Väärin: kysy huomenna uudelleen toisin sanoin",
    last: "✓ Oikein: kysy vielä kerran noin viikon päästä  ✗ Väärin: kysy huomenna uudelleen toisin sanoin",
    early_tag: "[Päivä 1/3] ",
    last_tag: "[Päivä 7] ",
  },
};
const MAX_PER_DAY = 3;
const LAST = OFFSETS[OFFSETS.length - 1];

/** What to do next: day-1/3 cards keep their next reminder, day-7 cards get one more ask. */
function nextLines(t: (typeof CAL_TEXT)[Language], offs: number[]): string[] {
  const early = offs.some((o) => o < LAST);
  const last = offs.includes(LAST);
  if (early && last) return [t.early_tag + t.next, t.last_tag + t.last];
  return [last ? t.last : t.next];
}

/** RFC 5545 line folding at 75 octets, never splitting a UTF-8 character. */
export function fold(line: string): string {
  let b = new TextEncoder().encode(line);
  const decoder = new TextDecoder();
  const parts: string[] = [];
  while (b.length > 75) {
    let cut = 75;
    while ((b[cut] & 0xc0) === 0x80) cut -= 1;
    parts.push(decoder.decode(b.subarray(0, cut)));
    b = b.subarray(cut);
  }
  parts.push(decoder.decode(b));
  return parts.join("\r\n ");
}

export function text(s: string): string {
  return String(s)
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll("\n", "\\n");
}

/** Today's date in Helsinki as YYYY-MM-DD. */
export function helsinkiToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

// Wall-clock dates are handled as UTC Date values so no host time zone leaks in.
function parseDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`start must be a date like 2026-12-02, got "${iso}"`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    throw new Error(`start is not a real date: "${iso}"`);
  }
  return d;
}

function parseTime(hhmm: string): [number, number] {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(hhmm);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`time must be HH:MM in 24-hour time, got "${hhmm}"`);
  return [+m[1], +m[2]];
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const isoDay = (d: Date) => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const icsLocal = (d: Date) =>
  `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T` +
  `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
const icsUtcStamp = (d: Date) => `${icsLocal(d)}Z`;

export function makeReviewCalendar(
  cards: ReviewCard[],
  start: string,
  time = "18:30",
  language = "zh",
  now: Date = new Date(),
  /** Outside Finland: no time zone, so the phone shows the time as written wherever it is. */
  localTime = false,
): ReviewCalendar {
  const t = CAL_TEXT[wordsIn(language)];
  const startDay = parseDate(start);
  const [hh, mm] = parseTime(time);

  // Group cards per day; spill extra cards to following days so no day exceeds MAX_PER_DAY.
  const perDay = new Map<string, Array<[number, ReviewCard]>>();
  for (const off of OFFSETS) {
    for (const c of cards) {
      let day = addDays(startDay, off);
      while ((perDay.get(isoDay(day))?.length ?? 0) >= MAX_PER_DAY) day = addDays(day, 1);
      const k = isoDay(day);
      if (!perDay.has(k)) perDay.set(k, []);
      perDay.get(k)!.push([off, c]);
    }
  }

  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//finland-homework-coach//EN",
    "CALSCALE:GREGORIAN",
  ];
  if (!localTime) lines.push(
    "X-WR-TIMEZONE:Europe/Helsinki",
    // Explicit EET/EEST rules so every calendar app reads the time correctly.
    "BEGIN:VTIMEZONE", "TZID:Europe/Helsinki",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0300", "TZNAME:EEST",
    "DTSTART:19700329T030000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0300", "TZOFFSETTO:+0200", "TZNAME:EET",
    "DTSTART:19701025T040000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
  );
  const zone = localTime ? ":" : ";TZID=Europe/Helsinki:";
  const stamp = icsUtcStamp(new Date(Math.floor(now.getTime() / 1000) * 1000));
  for (const day of [...perDay.keys()].sort()) {
    const items = perDay.get(day)!;
    const startDt = new Date(parseDate(day).getTime() + (hh * 60 + mm) * 60_000);
    const endDt = new Date(startDt.getTime() + 10 * 60_000);
    // Every reminder ends with what to do next. Day 14 is only named here; it gets no event.
    const desc = [...items.map(([off, c]) => t.card(off, c)), nextLines(t, items.map(([off]) => off)).join("\n")].join("\n\n");
    lines.push(
      "BEGIN:VEVENT", `UID:${crypto.randomUUID()}@finland-homework-coach`, `DTSTAMP:${stamp}`,
      `DTSTART${zone}${icsLocal(startDt)}`,
      `DTEND${zone}${icsLocal(endDt)}`,
      fold("SUMMARY:" + text(t.title(items.length))),
      fold("DESCRIPTION:" + text(desc)),
      "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M",
      fold("DESCRIPTION:" + text(t.alarm)), "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  const reminderDates = [...perDay.keys()].sort();
  return { ics: lines.join("\r\n") + "\r\n", reminderDays: perDay.size, reminderDates, cards: cards.length };
}

export function summary(cal: Pick<ReviewCalendar, "reminderDays" | "cards">): string {
  const days = `${cal.reminderDays} reminder day${cal.reminderDays === 1 ? "" : "s"}`;
  return `${days} for ${cal.cards} card${cal.cards === 1 ? "" : "s"}`;
}
