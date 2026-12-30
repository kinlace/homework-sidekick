// The self-check answer page of a mock exam ("koe") or of everyday practice problems.
//
// The page itself is one static file, shared with make_worksheet.py --page. The exam travels in
// the URL fragment, which browsers never send to a server, so nothing is stored beyond the
// 24-hour copy behind the short link, and an opened page, its review link and its calendar
// reminder keep working after that copy is gone.
//
// Accepted risk: because the page shows whatever exam is in the fragment, anyone can craft a
// /koe#d=... link that shows their own text under our domain. It cannot run script, load anything
// or link anywhere but to a prefilled Google Calendar event: the page inserts exam text only as
// text or as encoded values in that one link, and the policy below blocks the rest.
// Keep it that way: never turn exam text into links, images or markup.
import template from "../../plugin/finland-homework-coach/skills/finland-homework-coach/assets/koe-page.html";
import { baseLanguage } from "./calendar";
import type { Sheet } from "./sheet";

export const PAGE_HTML: string = template;

/** What packExam returns. Checked before a stored value goes into a redirect. */
export const PACKED_EXAM = /^z[A-Za-z0-9_-]+$/;

/**
 * The exam as the answer page reads it: compact JSON. Same as exam_payload() in make_worksheet.py;
 * test/fixtures/pages holds the shared expected output. Call makePracticeSheet first: it refuses
 * the sheets this function does not check.
 */
export function examPayload(data: Sheet): string {
  // Everyday practice ("m": 1) has no points, and a one-line answer that the page can check:
  // work_lines is for paper.
  const koe = data.mode === "koe";
  return JSON.stringify({
    m: koe ? undefined : 1,
    s: baseLanguage(data.school_language || "fi"),
    l: data.language || "zh",
    t: data.title || undefined,
    i: data.instructions || undefined,
    k: data.carry_over?.length ? data.carry_over : undefined,
    x: !koe && data.teach_back ? { q: data.teach_back.ask, a: data.teach_back.model } : undefined,
    p: data.problems.map((p) => ({
      q: p.text,
      a: p.answer || undefined,
      c: p.accept || undefined,
      n: p.parent_note || undefined,
      h: (!koe && p.hint) || undefined,
      p: koe ? (p.points ?? 1) : 1,
      w: koe ? Math.trunc(p.work_lines ?? 2) : 1,
      b: koe && p.bonus ? 1 : undefined,
    })),
  });
}

/**
 * "z" + base64url(raw deflate(JSON)). This makes the link short and keeps the answers from being
 * read at a glance. It is not security: anyone can unpack it.
 */
export async function packExam(data: Sheet): Promise<string> {
  const stream = new Blob([examPayload(data)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return "z" + btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// The finished string, not the promise: a Worker must not wait on another request's promise.
let scriptHash: string | undefined;

async function hashScript(): Promise<string> {
  const script = /<script>([\s\S]*?)<\/script>/.exec(PAGE_HTML)![1];
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

/**
 * What a child sees when the short link has expired or is wrong: readable on a phone, in the
 * school languages and English. Static, no script.
 */
// The other languages of the page, said first when the browser asks for one of them.
const EXPIRED: Record<string, string> = {
  de: "Der Link ist abgelaufen. Er gilt 24 Stunden. Bitte einen Erwachsenen um einen neuen Link.",
  fr: "Le lien a expiré. Il est valable 24 heures. Demande un nouveau lien à un adulte.",
  es: "El enlace ha caducado. Solo funciona durante 24 horas. Pide un enlace nuevo a una persona adulta.",
  it: "Il link è scaduto. Vale per 24 ore. Chiedi un nuovo link a un adulto.",
  pt: "O link expirou. Só funciona durante 24 horas. Pede um link novo a um adulto.",
  nl: "Deze link is verlopen. De link werkt 24 uur. Vraag een volwassene om een nieuwe link.",
  pl: "Link wygasł. Działa przez 24 godziny. Poproś kogoś dorosłego o nowy link.",
};
const expiredHtml = (own: string) => `<!DOCTYPE html>
<html lang="fi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Linkki on vanhentunut</title>
<style>
body { margin: 0; padding: 16px 14px; background: #fdfcf9; color: #10294a; font: 18px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
main { max-width: 652px; margin: 0 auto; padding: 16px; background: #fff; border: 1px solid #d0dcea; border-radius: 14px; }
h1 { font-size: 1.45rem; line-height: 1.25; margin: 0 0 8px; }
p { margin: 0 0 12px; }
</style>
</head>
<body>
<main>
${own}<h1>Linkki on vanhentunut</h1>
<p>Se on voimassa 24 tuntia. Pyydä aikuiselta uusi linkki.</p>
<p lang="sv">Länken har gått ut. Den gäller i 24 timmar. Be en vuxen om en ny länk.</p>
<p lang="en">This link has expired. It works for 24 hours. Ask an adult for a new link.</p>
</main>
</body>
</html>
`;

export const expiredPage = (accept = ""): Response => {
  const code = accept.split(",").map((l) => baseLanguage(l.trim().split(";")[0]))
    .find((l) => ["fi", "sv", "en"].includes(l) || Object.hasOwn(EXPIRED, l));
  const own = code && Object.hasOwn(EXPIRED, code) ? `<p lang="${code}">${EXPIRED[code]}</p>\n` : "";
  return new Response(expiredHtml(own), {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
};

/** The headers of the other files, plus a policy that allows the page's own script and nothing else. */
export async function pageHeaders(): Promise<Record<string, string>> {
  const hash = (scriptHash ??= await hashScript());
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; img-src data:; ` +
      "form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  };
}
