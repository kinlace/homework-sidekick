import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { z } from "zod";
import { helsinkiToday, LANGUAGE_CODE, makeReviewCalendar, summary } from "./calendar";
import { drawsCards, registerCard } from "./card";
import { expiredPage, packExam, pageHeaders, PACKED_EXAM, PAGE_HTML } from "./koe-page";
import { allowed, FILE_TTL_SECONDS, jsonRpcError, MAX_CARDS, MAX_PAGE_DATA_CHARS, MAX_PROBLEMS, rateLimited, readCappedBody, tooLarge } from "./limits";
import { MAX_CARRY, MAX_CARRY_CHARS, MAX_POINTS, makePracticeSheet, SheetError, sheetSummary } from "./sheet";
import { countCall } from "./usage";

export interface Env {
  FILES: KVNamespace;
  USAGE: KVNamespace;
  RATE_LIMITER: RateLimit;
  /** OpenAI's domain-verification token for the plugin directory, set with `wrangler secret put`. */
  OPENAI_APPS_CHALLENGE?: string;
  /** Muse's token for verifying the server's host, set the same way. */
  MUSE_CHALLENGE?: string;
}

const OPENAI_CHALLENGE_PATH = "/.well-known/openai-apps-challenge";
/** Muse asks for a file named after the token, holding "muse-challenge=<token>". */
const MUSE_CHALLENGE_PATH = "/.well-known/muse-challenge/";

const CALENDAR_PATH = "/calendar/";
const SHEET_PATH = "/sheet/";
/** The static answer page; the exam is in the fragment. */
const PAGE_PATH = "/koe";
/** The short link: /koe/<key> redirects to /koe#d=<packed exam>. */
const PAGE_LINK_PATH = "/koe/";
const MAX_KEYWORDS = 20;
const MAX_WORK_LINES = 20;
const MAX_FIELD = 500;

const SERVER_INSTRUCTIONS = `Tools for parents helping a child with homework in any language, on any school day and before tests. After homework with mistakes, call make_practice_sheet with about 3 similar problems and give the parent one link to forward to the child: answer_page_url. Before a test, ask the parent only for 1 or 2 photos (the teacher's handout, or the chapter summary page) or the pasted exam notice, call it with mode "koe" for a mock exam, and give that link the same way. The link is a plain web page where the child answers, checks and marks; it is not part of this chat, and the child never needs to use this assistant. Do not ask the parent to read the school's language aloud or to mark anything, and offer the printable version only as an option. Use make_review_calendar when the parent wants reminders to review a topic over the next week. Every link must be opened within 24 hours; an answer page that has been opened keeps working after that. Never put the child's name or any other person's name in a tool call.`;

const MAKE_PRACTICE_SHEET_DESCRIPTION = `Makes practice problems for a child, in the language of the child's homework. Returns a link to a web page that the parent forwards to the child, who answers, gets a hint and a second try where needed, and self-checks there, and a link to a printable A4 version with the answers on a separate page.

Use it when homework or a marked test has mistakes (about 3 similar problems, each with a hint, and a teach_back), when the parent asks for practice, or before a test (mode "koe": 8 to 12 questions from the teacher's handout, the chapter summary page or the exam notice).

Returns:
- answer_page_url: the web page for the child, the main link to give the parent. It opens within 24 hours of being made, and keeps working once opened. Answers typed there stay in that browser.
- url: the printable version, for parents who want paper. Works for 24 hours.

Leave the child's name, other people's names, the school and the class out of every field.`;

/** Comes back just before the reply is written, when long skill instructions are easiest to forget. */
const REPLY_CHECK =
  "If the parent sent work the child has done, check your reply before sending it: " +
  "(1) tasks the child left blank: say they are not done yet and what they ask, without the answer, unless the parent asked for it; " +
  "(2) units: look again at each blank with no unit printed after it, where the child has to write the unit. " +
  "A right number with a wrong unit (cm where ml was asked, dm where l was asked) is a mistake and goes in the table. " +
  "Whether or not you could read them, add one line after the table asking the parent to look at those units, " +
  "naming the right unit for each blank the child filled in, and don't call these blanks correct unless you read the unit; " +
  "(3) handwriting that could be read two ways, or zeros that look rubbed out, is not a mistake: keep it out of the table and " +
  "put at most 3 such blanks in one line after it, with the right answer, asking the parent to look and to remind the child to write clearly; " +
  "(4) the table lists only answers you are sure are wrong; " +
  "(5) no child's name.";

const LINK_ON_CARD =
  "When the reply has a tutoring card, put the answer page link on it with show_tutoring_card, as the last tool call, and not in the text as well.";

const MAKE_REVIEW_CALENDAR_DESCRIPTION = `Makes phone calendar reminders (.ics) for a parent to review with the child, on day 1, 3 and 7, what the child got wrong or just learned. Returns a download link that works for 24 hours.

Use it when the parent wants reminders for review cards. One call covers all of today's cards. Each evening has at most three cards, as a 10-minute event at the given time; extra cards move to the next evening. The file works in any phone calendar and needs no account.

Leave the child's name, other people's names, the school and the class out of every field.`;

const languageCode = z.string().max(20).regex(LANGUAGE_CODE, 'Pass a language code such as "en", "uk" or "de".');
const languageSchema = languageCode
  .describe('The parent\'s language as a code, any language, e.g. "zh", "en", "uk", "ar". Text for the parent is written in it, so one call normally holds two languages: this one and the homework\'s. The file\'s own few words are in Chinese, English or Finnish, in English for the others.');

const cardSchema = z.object({
  topic: z.string().min(1).max(MAX_FIELD).describe('The word or skill being reviewed, e.g. "jäljellä = left over". No names.'),
  ask: z.string().min(1).max(MAX_FIELD).describe("The question the parent asks the child. No names."),
  key: z.string().min(1).max(MAX_FIELD).describe("What a good answer says. No names."),
});

const problemSchema = z.object({
  level: z.string().max(20).optional().describe('Optional difficulty label, e.g. "L1".'),
  text: z.string().min(1).max(MAX_FIELD).describe("The problem, in the school's language: a new situation, without the answer or the reason the child should write. Speaks to the child ('Sinulla on 30 euroa') instead of naming a person."),
  parent_note: z.string().max(MAX_FIELD).optional().describe("Hint for the parent, in the parent's language (`language`). Not on the child's printed page; the web page has it under a closed heading for an adult."),
  answer: z.string().max(MAX_FIELD).optional().describe("The correct answer, in the school's language and short: the web page shows it to the child when checking. On paper it is on the answer page only."),
  hint: z.string().max(MAX_FIELD).optional().describe("Everyday practice, web page only: one short guiding question for the child, in the school's language, e.g. \"Onko rahaa ostoksen jälkeen enemmän vai vähemmän?\". Shown after the first check when the answer is not recognised, before one more try and before the answer. Points to the word or step to look at again, never to the answer. At most 160 characters."),
  work_lines: z.number().int().min(0).max(MAX_WORK_LINES).optional()
    .describe("Blank lines to work on. Default 4; 0 for a redo in the notebook."),
  trap: z.string().max(MAX_FIELD).optional()
    .describe("The answer the child's old mistake would give. A trap must differ from its answer, otherwise the sheet is refused. Answer page only."),
  trap_note: z.string().max(MAX_FIELD).optional().describe("For the parent, in the parent's language (`language`): which mistake the trap answer shows. Answer page only."),
  points: z.number().int().min(1).max(MAX_POINTS).optional()
    .describe('Mock exam only: points for this question, default 1 (a list of three items is 3).'),
  accept: z.string().max(MAX_FIELD).optional().describe("Other answers that also count, in the school's language, separated by semicolons, e.g. \"18; 18 €\". The items of a list answer are separated the same way. On the web page and a printed mock exam, shown with the answer."),
  bonus: z.boolean().optional().describe("Mock exam only: an extra question, not counted in the maximum."),
});

function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** `cards`: whether the app that asks can draw the tutoring card (src/card.ts). */
function buildServer(env: Env, origin: string, cards: boolean): McpServer {
  const server = new McpServer(
    { name: "homework-sidekick", title: "Homework Sidekick", version: "0.2.0" },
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
          .describe("Day the topic was corrected, YYYY-MM-DD. Default: today in Helsinki; pass it for a family outside Finland."),
        time: z.string().regex(/^\d{1,2}:\d{2}$/).optional()
          .describe("Reminder time HH:MM (24-hour). Default: 18:30."),
        local_time: z.boolean().optional()
          .describe("true unless the family is known to live in Finland: the phone shows the reminder at this time wherever it is. Default false: Helsinki time."),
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
    async ({ cards, language, start, time, local_time }) => {
      let cal;
      try {
        cal = makeReviewCalendar(cards, start ?? helsinkiToday(), time ?? "18:30", language, undefined, local_time);
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: (e as Error).message }] };
      }
      const key = randomKey();
      await env.FILES.put(key, cal.ics, { expirationTtl: FILE_TTL_SECONDS });
      await countCall(env.USAGE, helsinkiToday(), "make_review_calendar");
      const url = `${origin}${CALENDAR_PATH}${key}`;
      const line = summary(cal);
      const at = time ?? "18:30";
      const when = `Reminders on ${cal.reminderDates.join(", ")} at ${at} ${local_time ? "local" : "Helsinki"} time; tell the parent these exact dates.`;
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
      title: "Practice page for the child",
      description: MAKE_PRACTICE_SHEET_DESCRIPTION,
      inputSchema: {
        language: languageSchema,
        school_language: languageCode.optional()
          .describe('The language of the homework in the photo or text, as a code, any language, e.g. "sv", "en", "de". The buttons and messages on the child\'s page use it. Default "fi". For a foreign-language lesson, the language the class is taught in.'),
        mode: z.enum(["harjoitus", "koe"]).optional()
          .describe('"harjoitus" (default): everyday practice, usually 3 problems. "koe": mock exam with points, 8 to 12 questions in the words of the teacher\'s handout. Both give a web page the child answers on.'),
        instructions: z.string().max(MAX_FIELD).optional().describe("A line for the child above the questions, on the web page and on a printed mock exam."),
        title: z.string().max(MAX_FIELD).optional().describe("Shown to the child, school language. Default \"Harjoitus\"."),
        subtitle: z.string().max(MAX_FIELD).optional().describe("Note for the parent, in the parent's language (`language`), answer page only."),
        date: z.string().max(40).optional().describe("Date printed on the sheet, e.g. 2026-12-02."),
        keywords: z.array(z.array(z.string().max(MAX_FIELD)).length(2)).max(MAX_KEYWORDS).optional()
          .describe('Pairs [school word, translation into the parent\'s language], e.g. [["jäljellä", "left over"]].'),
        // Loose on purpose: the sheet itself refuses more than MAX_CARRY items or longer ones,
        // with the same message as make_worksheet.py.
        carry_over: z.array(z.string().max(MAX_FIELD)).max(MAX_KEYWORDS).optional()
          .describe(`Reminders about mistakes from an earlier practice round, in the school's language, e.g. "Tarkista yksikkö". Left out when there was no earlier round. Without the operation, the answer or error codes: at most ${MAX_CARRY} short strings, ${MAX_CARRY_CHARS} characters each. Child's page.`),
        teach_back: z.object({
          ask: z.string().max(MAX_FIELD).describe('What the child explains, e.g. "Mistä sanoista tiedät, milloin lasket plussaa ja milloin miinusta?". Makes sense on its own, after all the problems.'),
          model: z.string().max(MAX_FIELD).describe("A good explanation in one or two short sentences a child would say."),
        }).optional()
          .describe("Everyday practice, web page only: the last step, where the child explains the one idea of these problems in their own words, aloud or in writing, then sees a model explanation. Both in the school's language, at most 300 characters each."),
        problems: z.array(problemSchema).min(1, "Pass at least one problem.")
          .max(MAX_PROBLEMS, `Too many problems: at most ${MAX_PROBLEMS} per call. Make a second sheet for the rest.`).describe("Practice problems, 1 to 30."),
      },
      outputSchema: {
        url: z.string(),
        summary: z.string(),
        problems: z.number(),
        expiresAt: z.string(),
        answer_page_url: z.string().optional()
          .describe("The self-check web page, the one link to give the parent, who forwards it to the child. Open it within 24 hours; the opened page keeps working."),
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
      const koe = sheet.mode === "koe";
      const packed = await packExam(sheet);
      const pageKey = packed.length <= MAX_PAGE_DATA_CHARS ? randomKey() : null;
      const key = randomKey();
      await env.FILES.put(key, html, { expirationTtl: FILE_TTL_SECONDS });
      if (pageKey) await env.FILES.put(pageKey, packed, { expirationTtl: FILE_TTL_SECONDS });
      await countCall(env.USAGE, helsinkiToday(), "make_practice_sheet");
      const url = `${origin}${SHEET_PATH}${key}`;
      const line = sheetSummary(sheet.problems.length, koe);
      const expiresAt = new Date(Date.now() + FILE_TTL_SECONDS * 1000).toISOString();
      let text = `${line}. Printable ${koe ? "exam" : "sheet"} (works for 24 hours): ${url}`;
      const answerPage: { answer_page_url?: string } = {};
      if (pageKey) {
        answerPage.answer_page_url = `${origin}${PAGE_LINK_PATH}${pageKey}`;
        text +=
          `\nAnswer page for the child: ${answerPage.answer_page_url}` +
          "\nGive the parent the answer page link first and ask them to forward it to the child and nobody else: anyone with the link can read it. It is a plain web page: " +
          "the child answers, checks and marks there. It must be opened within 24 hours; the opened page keeps working after that. " +
          `The printable ${koe ? "exam" : "sheet"} includes the answers, so it is for the parent, if the family wants paper.`;
      } else {
        text +=
          `\nNo answer page for the child: this ${koe ? "exam" : "sheet"} is too long to fit in a link (${packed.length} characters packed, at most ${MAX_PAGE_DATA_CHARS}). ` +
          `The printable ${koe ? "exam" : "sheet"} above is complete. ` +
          "To get an answer page, call again with fewer questions or shorter answers and notes.";
      }
      if (!koe && cards && pageKey) text += `\n${LINK_ON_CARD}`;
      if (!koe) text += `\n${REPLY_CHECK}`;
      return {
        content: [{ type: "text", text }],
        structuredContent: { url, summary: line, problems: sheet.problems.length, expiresAt, ...answerPage },
      };
    },
  );

  if (cards) registerCard(server, origin, REPLY_CHECK);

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
  const server = buildServer(env, new URL(request.url).origin, drawsCards(request));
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

/** The keys randomKey() makes. Anything else can't be a file, and KV throws on a key that is too long. */
const FILE_KEY = /^[A-Za-z0-9_-]{32}$/;

async function handleFile(key: string, kind: FileKind, env: Env): Promise<Response> {
  const body = FILE_KEY.test(key) ? await env.FILES.get(key) : null;
  // The namespace also holds packed exams, which are for handlePageLink only.
  if (body === null || PACKED_EXAM.test(body)) return new Response(`Not found. ${kind.what} links work for 24 hours.\n`, { status: 404 });
  return new Response(body, {
    headers: {
      "Content-Type": kind.contentType,
      "Content-Disposition": kind.disposition,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

/** Sends the short link on to the answer page. The exam goes in the fragment, which browsers keep to themselves. */
async function handlePageLink(key: string, origin: string, env: Env, accept: string): Promise<Response> {
  const packed = FILE_KEY.test(key) ? await env.FILES.get(key) : null;
  // The namespace also holds sheets and calendars: only a packed exam may go into the link.
  if (packed === null || !PACKED_EXAM.test(packed)) return expiredPage(accept);
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}${PAGE_PATH}#d=${packed}`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname, origin } = new URL(request.url);
  if (pathname === "/mcp") return handleMcp(request, env);
  const readable = request.method === "GET" || request.method === "HEAD";
  if (readable && pathname === OPENAI_CHALLENGE_PATH && env.OPENAI_APPS_CHALLENGE) {
    return new Response(env.OPENAI_APPS_CHALLENGE.trim(), {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  const museToken = env.MUSE_CHALLENGE?.trim();
  if (readable && museToken && pathname === MUSE_CHALLENGE_PATH + museToken) {
    return new Response(`muse-challenge=${museToken}`, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (readable && pathname.startsWith(CALENDAR_PATH)) {
    return handleFile(pathname.slice(CALENDAR_PATH.length), CALENDAR, env);
  }
  if (readable && pathname.startsWith(SHEET_PATH)) {
    return handleFile(pathname.slice(SHEET_PATH.length), SHEET, env);
  }
  if (readable && pathname === PAGE_PATH) return new Response(PAGE_HTML, { headers: await pageHeaders() });
  if (readable && pathname.startsWith(PAGE_LINK_PATH)) {
    return handlePageLink(pathname.slice(PAGE_LINK_PATH.length), origin, env, request.headers.get("Accept-Language") ?? "");
  }
  return new Response("Not found\n", { status: 404 });
}

/** True for `wrangler dev` on this machine, the one place plain HTTP is allowed. */
const isLocal = (hostname: string) => hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";

/** Plain HTTP: links move to HTTPS, tool calls are refused, because their content has already crossed the network unencrypted. */
function httpsOnly(request: Request, url: URL): Response {
  if (request.method !== "GET" && request.method !== "HEAD") return jsonRpcError(403, "HTTPS is required.");
  url.protocol = "https:";
  return new Response(null, { status: 308, headers: { Location: url.href } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol === "http:" && !isLocal(url.hostname)) return httpsOnly(request, url);
    let response: Response;
    try {
      response = await route(request, env);
    } catch {
      // The error itself is not logged: its message could quote what was sent.
      console.error("unhandled error");
      response = new Response("Something went wrong. Please try again.\n", { status: 500 });
    }
    const secured = new Response(response.body, response);
    secured.headers.set("Strict-Transport-Security", "max-age=31536000");
    return secured;
  },
} satisfies ExportedHandler<Env>;
