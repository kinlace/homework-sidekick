import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { z } from "zod";
import { helsinkiToday, LANGUAGES, makeReviewCalendar, summary } from "./calendar";
import { allowed, jsonRpcError, rateLimited, readCappedBody, tooLarge } from "./limits";
import { MAX_CARRY, MAX_CARRY_CHARS, MAX_POINTS, makePracticeSheet, SCHOOL_LANGUAGES, SheetError, sheetSummary } from "./sheet";
import { countCall } from "./usage";

export interface Env {
  FILES: KVNamespace;
  USAGE: KVNamespace;
  RATE_LIMITER: RateLimit;
  /** OpenAI's domain-verification token for the plugin directory, set with `wrangler secret put`. */
  OPENAI_APPS_CHALLENGE?: string;
}

const OPENAI_CHALLENGE_PATH = "/.well-known/openai-apps-challenge";

/** Files are deleted by KV itself 24 hours after they are written. */
export const FILE_TTL_SECONDS = 86_400;
const CALENDAR_PATH = "/calendar/";
const SHEET_PATH = "/sheet/";
/** Items per call. A day's homework needs far fewer; the rest is headroom. */
export const MAX_CARDS = 30;
export const MAX_PROBLEMS = 30;
const MAX_KEYWORDS = 20;
const MAX_WORK_LINES = 20;
const MAX_FIELD = 500;

const SERVER_INSTRUCTIONS = `Tools for parents helping a child with homework from a school in Finland (Finnish or Swedish language). Use make_practice_sheet when the parent wants printable practice problems or a printable mock exam (mode "koe") before a test, and make_review_calendar when the parent wants reminders to review a topic over the next week. Both return a link that works for 24 hours. Never put the child's name or any other person's name in a tool call.`;

const MAKE_PRACTICE_SHEET_DESCRIPTION = `Make a printable A4 practice sheet for a child's homework in a Finnish or Swedish school (for example after a mistake in a Finnish math word problem), with the answers on a separate tear-off page, and return a link to it.

Unlike a sheet you write yourself, the layout is fixed for printing: the child's page has no answers, keywords are glossed in the parent's language, and the answer page shows the answer the child's old mistake would give, so the parent can spot it.

When to call: after you have written the practice problems for the child (variants of the mistakes you found, or a redo of the original task) and the parent wants a sheet to print. One call per sheet. Do not write the sheet's HTML yourself.

What it does: page 1 is the child's sheet: the title, a name and date line, the keywords with their translations, each problem with work lines and an answer line, and the carry_over box if given. The answers, your hints for the parent and the trap answers go only on the tear-off page, so the child cannot see them. The link works for 24 hours, then the file is deleted. Give the parent the link and tell them to open it and print on A4 (or save it as PDF).

What to pass (the same JSON as the skill's sheet.json):
- title: shown to the child, in the school's language, e.g. "Harjoitus – murtoluvut". Default "Harjoitus" ("Övning" for a Swedish school).
- subtitle: optional note for the parent, printed on the answer page only.
- date: optional, e.g. "2026-12-02". Left out, the sheet has a blank date line.
- language: the parent's language for the answer page: "zh" (Chinese), "en" (English) or "fi" (Finnish). Use the language you are talking to the parent in; if it is none of these, use "en".
- school_language: optional, the school's language for the words the tool prints on the child's page (name, date and answer lines, score line, carry_over box title): "fi" (default) or "sv" for a Swedish-language school.
- keywords: optional pairs [school word, translation in the parent's language], e.g. [["jäljellä", "left over"]].
- carry_over: optional, up to 3 short reminders for the child from last time (each 80 characters or fewer), written for the child in the school's language, e.g. ["Lue koko tehtävä ennen kuin lasket", "Tarkista yksikkö"]. Turn last time's missed points into what to do, never into the answer: not "jäljellä = vähennyslasku". Printed in a small box at the end of the child's page, in both modes, titled "Muista viime kerrasta" (Swedish school: "Kom ihåg från förra gången"). Error codes (R1–R6, V1–V5) and the parent's language stay in the chat. More than 3, a longer one, Chinese characters or an error code is refused.
- problems: 1 to 30. text = the problem in the school's language. level = optional label like "L1". parent_note = hint for the parent. answer = the correct answer. work_lines = blank lines to work on (default 4; 0 for "redo this in your notebook"). trap = the answer the child's old mistake would give, with trap_note saying which mistake.

Mock exam (mode "koe"): when the parent sends the teacher's handout (moniste) or textbook pages before a test and wants a practice test the child does on paper. Write 8 to 12 questions only from that material, in the school's language with the handout's own words, mixing short answers, fill-ins, lists and one or two "Selitä omin sanoin" questions, no two with the same answer. Then pass:
- mode: "koe".
- instructions: optional line for the child, e.g. "Vastaa kysymyksiin katsomatta monistetta."
- for each problem: points (whole number 1–20, default 1; a list of three items is 3), answer, and accept = other answers that also count. bonus: true for an extra question that is not counted in the maximum.
The child's page shows each question's points, the maximum and a blank for the score, without keywords or levels; work_lines defaults to 2. The answer key and a marking note (mark by meaning, no points off for spelling) go on the tear-off page in the parent's language.

A trap must differ from its answer (spaces, case and decimal comma vs point are ignored). If they are equal the tool refuses the whole sheet and names the problem: change that problem's numbers so the old mistake gives a different result, then call again.

Privacy: never put the child's name, or any other real person's name, school or class, in any field. The sheet has a blank "Nimi" line the child fills in on paper.`;

const MAKE_REVIEW_CALENDAR_DESCRIPTION = `Make phone calendar reminders (.ics) for a parent in Finland to review with the child, on day 1, 3 and 7, what the child got wrong or just learned (a Finnish word, a math step), and return a download link.

The file works in any phone calendar, needs no account, and fires at a set Helsinki time, a few minutes per evening.

When to call: after you have given the parent the review cards for topics the child got wrong or just learned, and the parent wants reminders. One call covers all of today's cards.

What it does: each card is scheduled on day 1, 3 and 7 after the start day, at most three cards per evening (extra cards move to the next evening), as a 10-minute event at the given Helsinki time, correct across daylight-saving changes. Each reminder ends with a line telling the parent what to do next: on day 1 and day 3, right means keep the next reminder; on day 7, right means ask once more around day 14 (no reminder is made for it); wrong always means ask again tomorrow in a different way. The link works for 24 hours, then the file is deleted. Give the parent the link and tell them to open it on their phone to add the reminders to their calendar.

What to pass:
- cards: the same review cards you showed the parent. topic = the word or skill (e.g. "jäljellä = left over"), ask = the question the parent asks at dinner, key = what a good answer says. Write them in the parent's language, short.
- language: the parent's language for the reminders: "zh" (Chinese), "en" (English) or "fi" (Finnish). Use the language you are talking to the parent in; if it is none of these, use "en". Write the cards in the same language.
- start: the day the topic was corrected, YYYY-MM-DD. Leave it out for today in Helsinki.
- time: reminder time HH:MM, 24-hour, Helsinki. Leave it out for 18:30.

Privacy: never put the child's name, or any other person's name, school or class, in any field. Write "the child" or leave it out.`;

const languageSchema = z.enum(LANGUAGES)
  .describe('The parent\'s language: "zh" Chinese, "en" English, "fi" Finnish. The file\'s own words use it.');

const cardSchema = z.object({
  topic: z.string().min(1).max(MAX_FIELD).describe('The word or skill being reviewed, e.g. "jäljellä = left over". No names.'),
  ask: z.string().min(1).max(MAX_FIELD).describe("The question the parent asks the child. No names."),
  key: z.string().min(1).max(MAX_FIELD).describe("What a good answer says. No names."),
});

const problemSchema = z.object({
  level: z.string().max(20).optional().describe('Optional difficulty label, e.g. "L1".'),
  text: z.string().min(1).max(MAX_FIELD).describe("The problem, in the school's language. No real names."),
  parent_note: z.string().max(MAX_FIELD).optional().describe("Hint for the parent. Answer page only."),
  answer: z.string().max(MAX_FIELD).optional().describe("The correct answer. Answer page only."),
  work_lines: z.number().int().min(0).max(MAX_WORK_LINES).optional()
    .describe("Blank lines to work on. Default 4; 0 for a redo in the notebook."),
  trap: z.string().max(MAX_FIELD).optional()
    .describe("The answer the child's old mistake would give. Must differ from answer. Answer page only."),
  trap_note: z.string().max(MAX_FIELD).optional().describe("Which mistake the trap answer shows. Answer page only."),
  points: z.number().int().min(1).max(MAX_POINTS).optional()
    .describe('Mock exam only: points for this question, default 1 (a list of three items is 3).'),
  accept: z.string().max(MAX_FIELD).optional().describe("Mock exam only: other answers that also count. Answer page only."),
  bonus: z.boolean().optional().describe("Mock exam only: an extra question, not counted in the maximum."),
});

function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function buildServer(env: Env, origin: string): McpServer {
  const server = new McpServer(
    { name: "homework-sidekick", title: "Homework Sidekick (Finland)", version: "0.2.0" },
    { jsonSchemaValidator: new CfWorkerJsonSchemaValidator(), instructions: SERVER_INSTRUCTIONS },
  );

  server.registerTool(
    "make_review_calendar",
    {
      title: "Review reminders for the phone calendar",
      description: MAKE_REVIEW_CALENDAR_DESCRIPTION,
      inputSchema: {
        cards: z.array(cardSchema).min(1, "Pass at least one card.")
          .max(MAX_CARDS, `Too many cards: at most ${MAX_CARDS} per call. Send the rest in a second call.`).describe("Review cards, 1 to 30."),
        language: languageSchema,
        start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
          .describe("Day the topic was corrected, YYYY-MM-DD. Default: today in Helsinki."),
        time: z.string().regex(/^\d{1,2}:\d{2}$/).optional()
          .describe("Reminder time HH:MM (24-hour, Helsinki). Default: 18:30."),
      },
      outputSchema: {
        url: z.string(),
        summary: z.string(),
        reminderDays: z.number(),
        reminderDates: z.array(z.string()),
        time: z.string(),
        cards: z.number(),
        expiresAt: z.string(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ cards, language, start, time }) => {
      let cal;
      try {
        cal = makeReviewCalendar(cards, start ?? helsinkiToday(), time ?? "18:30", language);
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: (e as Error).message }] };
      }
      const key = randomKey();
      await env.FILES.put(key, cal.ics, { expirationTtl: FILE_TTL_SECONDS });
      await countCall(env.USAGE, helsinkiToday(), "make_review_calendar");
      const url = `${origin}${CALENDAR_PATH}${key}`;
      const line = summary(cal);
      const at = time ?? "18:30";
      const when = `Reminders on ${cal.reminderDates.join(", ")} at ${at} Helsinki time; tell the parent these exact dates.`;
      const expiresAt = new Date(Date.now() + FILE_TTL_SECONDS * 1000).toISOString();
      return {
        content: [{ type: "text", text: `${line}. ${when} Calendar file (works for 24 hours): ${url}` }],
        structuredContent: {
          url, summary: line, reminderDays: cal.reminderDays, reminderDates: cal.reminderDates,
          time: at, cards: cal.cards, expiresAt,
        },
      };
    },
  );

  server.registerTool(
    "make_practice_sheet",
    {
      title: "Printable practice sheet (Finnish school homework)",
      description: MAKE_PRACTICE_SHEET_DESCRIPTION,
      inputSchema: {
        language: languageSchema,
        school_language: z.enum(SCHOOL_LANGUAGES).optional()
          .describe('The school\'s language for the child\'s page: "fi" (default) or "sv".'),
        mode: z.enum(["harjoitus", "koe"]).optional()
          .describe('"harjoitus" (default): practice sheet. "koe": mock exam with points, from the teacher\'s handout.'),
        instructions: z.string().max(MAX_FIELD).optional().describe("Mock exam only: a line for the child above the questions."),
        title: z.string().max(MAX_FIELD).optional().describe("Shown to the child, school language. Default \"Harjoitus\"."),
        subtitle: z.string().max(MAX_FIELD).optional().describe("Note for the parent, answer page only."),
        date: z.string().max(40).optional().describe("Date printed on the sheet, e.g. 2026-12-02."),
        keywords: z.array(z.array(z.string().max(MAX_FIELD)).length(2)).max(MAX_KEYWORDS).optional()
          .describe('Pairs [school word, translation], e.g. [["jäljellä", "left over"]].'),
        // Loose on purpose: the sheet itself refuses more than MAX_CARRY items or longer ones,
        // with the same message as make_worksheet.py.
        carry_over: z.array(z.string().max(MAX_FIELD)).max(MAX_KEYWORDS).optional()
          .describe(`Reminders for the child from last time, in the school's language, never the answer, no error codes: at most ${MAX_CARRY} short strings, ${MAX_CARRY_CHARS} characters each. Child's page.`),
        problems: z.array(problemSchema).min(1, "Pass at least one problem.")
          .max(MAX_PROBLEMS, `Too many problems: at most ${MAX_PROBLEMS} per call. Make a second sheet for the rest.`).describe("Practice problems, 1 to 30."),
      },
      outputSchema: {
        url: z.string(),
        summary: z.string(),
        problems: z.number(),
        expiresAt: z.string(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (sheet) => {
      let html;
      try {
        html = makePracticeSheet(sheet);
      } catch (e) {
        if (!(e instanceof SheetError)) throw e;
        return { isError: true, content: [{ type: "text", text: e.message }] };
      }
      const key = randomKey();
      await env.FILES.put(key, html, { expirationTtl: FILE_TTL_SECONDS });
      await countCall(env.USAGE, helsinkiToday(), "make_practice_sheet");
      const url = `${origin}${SHEET_PATH}${key}`;
      const line = sheetSummary(sheet.problems.length, sheet.mode === "koe");
      const expiresAt = new Date(Date.now() + FILE_TTL_SECONDS * 1000).toISOString();
      return {
        content: [{ type: "text", text: `${line}. Printable ${sheet.mode === "koe" ? "exam" : "sheet"} (works for 24 hours): ${url}` }],
        structuredContent: { url, summary: line, problems: sheet.problems.length, expiresAt },
      };
    },
  );

  return server;
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    // Stateless server: no sessions, no server-sent stream to resume.
    return jsonRpcError(405, "Method not allowed.", { Allow: "POST" });
  }
  if (!(await allowed(request, env.RATE_LIMITER))) {
    console.warn("mcp request rate limited"); // no IP, no content
    return rateLimited();
  }
  const text = await readCappedBody(request);
  if (text === null) return tooLarge();
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error: the body is not JSON." }, id: null }, { status: 400 });
  }
  const server = buildServer(env, new URL(request.url).origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request, { parsedBody });
}

interface FileKind {
  what: string;
  contentType: string;
  disposition: string;
}

const CALENDAR: FileKind = {
  what: "Calendar",
  contentType: "text/calendar; charset=utf-8",
  disposition: 'attachment; filename="kertaus.ics"',
};

// Inline so the sheet opens in the phone's browser, ready to print; saving it keeps the filename.
const SHEET: FileKind = {
  what: "Practice sheet",
  contentType: "text/html; charset=utf-8",
  disposition: 'inline; filename="harjoitus.html"',
};

async function handleFile(key: string, kind: FileKind, env: Env): Promise<Response> {
  const body = key ? await env.FILES.get(key) : null;
  if (body === null) return new Response(`Not found. ${kind.what} links work for 24 hours.\n`, { status: 404 });
  return new Response(body, {
    headers: {
      "Content-Type": kind.contentType,
      "Content-Disposition": kind.disposition,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return handleMcp(request, env);
    const readable = request.method === "GET" || request.method === "HEAD";
    if (readable && pathname === OPENAI_CHALLENGE_PATH && env.OPENAI_APPS_CHALLENGE) {
      return new Response(env.OPENAI_APPS_CHALLENGE.trim(), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      });
    }
    if (readable && pathname.startsWith(CALENDAR_PATH)) {
      return handleFile(pathname.slice(CALENDAR_PATH.length), CALENDAR, env);
    }
    if (readable && pathname.startsWith(SHEET_PATH)) {
      return handleFile(pathname.slice(SHEET_PATH.length), SHEET, env);
    }
    return new Response("Not found\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
