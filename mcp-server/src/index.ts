import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { z } from "zod";
import { helsinkiToday, LANGUAGES, makeReviewCalendar, summary } from "./calendar";
import { expiredPage, packExam, pageHeaders, PACKED_EXAM, PAGE_HTML } from "./koe-page";
import { allowed, FILE_TTL_SECONDS, jsonRpcError, MAX_CARDS, MAX_PAGE_DATA_CHARS, MAX_PROBLEMS, rateLimited, readCappedBody, tooLarge } from "./limits";
import { MAX_CARRY, MAX_CARRY_CHARS, MAX_POINTS, makePracticeSheet, SCHOOL_LANGUAGES, SheetError, sheetSummary } from "./sheet";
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

const SERVER_INSTRUCTIONS = `Tools for parents helping a child with homework from a school in Finland (Finnish or Swedish language), on any school day and before tests. After homework with mistakes, call make_practice_sheet with about 3 similar problems and give the parent one link to forward to the child: answer_page_url. Before a test, ask the parent only for 1 or 2 photos (the teacher's handout, or the chapter summary page) or the pasted Wilma exam notice, call it with mode "koe" for a mock exam, and give that link the same way. The link is a plain web page where the child answers, checks and marks; it is not part of this chat, and the child never needs to use this assistant. Do not ask the parent to read Finnish aloud or to mark anything, and offer the printable version only as an option. Use make_review_calendar when the parent wants reminders to review a topic over the next week. Every link must be opened within 24 hours; an answer page that has been opened keeps working after that. Never put the child's name or any other person's name in a tool call.`;

const MAKE_PRACTICE_SHEET_DESCRIPTION = `Make practice problems for a child in a Finnish or Swedish school as a web page the parent forwards to the child, who answers and self-checks there, plus a printable A4 version with the answers on a separate tear-off page. Two modes: everyday practice (default, about 3 problems, for example after a mistake in a Finnish math word problem) and a mock exam before a test (mode "koe").

When to call: after you have found the child's mistakes in homework or a marked test and written similar problems; when the parent asks for practice or a sheet to print; or when a test is coming and the parent has sent material for a mock exam (see below). One call per sheet. Do not write the page's or the sheet's HTML yourself.

What it returns: two links. answer_page_url is the one to give first, and normally the only one: copy it exactly and add one short sentence in the family's language that they can forward with it. It is a plain web page: the child answers on the screen, compares with the model answers, marks the answers, and gets the list of missed questions with a link and a calendar reminder to repeat them in 3 days. The parent does not read Finnish aloud or mark anything. Never tell the child to use this chat. url is the printable A4 version with the answers, for the parent: mention it in one short closing line, or give it when asked. If the parent asked for paper, give url first and tell them to print it on A4 or save it as PDF. If answer_page_url is missing, the sheet was too long for a link: the text result says what to do.

The link must be opened within 24 hours; the opened page and its review link keep working after that. What the child types and the marks stay in that browser, so this server and this chat never see them. The review link and the calendar reminder hold the questions, the answers and the numbers of the missed questions, so a synced calendar copies them to its calendar service. If the parent chooses to say which questions were missed, make_review_calendar can plan reviews. The web page shows carry_over at the top and parent_note under a closed heading for an adult, which the child can open; keywords, level, trap and work lines are only on paper.

What to pass (the same JSON as the skill's sheet.json):
- title: shown to the child, in the school's language, e.g. "Harjoitus – murtoluvut". Default "Harjoitus" ("Övning" for a Swedish school).
- subtitle: optional note for the parent, printed on the answer page only.
- date: optional, e.g. "2026-12-02". Left out, the sheet has a blank date line.
- language: the parent's language: "zh" (Chinese), "en" (English) or "fi" (Finnish). Use the language you are talking to the parent in; if it is none of these, use "en".
- school_language: the school's language for the words the tool writes on the child's pages: "fi" (default) or "sv" for a Swedish-language school.
- keywords: optional pairs [school word, translation in the parent's language], e.g. [["jäljellä", "left over"]].
- carry_over: leave it out unless the parent told you about mistakes from an earlier practice round; a mistake found in this chat is not one, and neither is a tip for these problems. Up to 3 short reminders for the child (each 80 characters or fewer), in the school's language, e.g. ["Lue koko tehtävä ennen kuin lasket", "Tarkista yksikkö"]. Say what to do, never the operation, the formula or the answer: not "jäljellä = vähennyslasku". Error codes (R1–R6, V1–V5) and the parent's language stay in the chat. More than 3, a longer one, Chinese characters or an error code is refused.
- problems: 1 to 30. text = the problem in the school's language: a new situation, not the original question again, and nothing in it that gives away the answer or the reason the child should write. answer = the correct answer, and accept = other answers that also count: write both in the school's language and keep them short, because the child reads them when checking. Separate the items of a list, and the alternatives in accept, with semicolons: for "18 euroa" pass accept "18; 18 €". parent_note = hint for the parent. For paper only: level = optional label like "L1", work_lines = blank lines to work on (default 4; 0 for "redo this in your notebook"), trap = the answer the child's old mistake would give, with trap_note saying which mistake.

Mock exam (mode "koe"): when a test is coming. Ask the parent for 1 or 2 photos only, the teacher's handout (moniste) or the chapter summary page (Kertaus, Tiivistelmä, Sammanfattning), not the whole book, or the pasted Wilma exam notice. Write 8 to 12 questions only from that material, in the school's language with the material's own words, mixing short answers, fill-ins, lists and one or two "Selitä omin sanoin" questions, no two with the same answer. If a notice gives only topics, write basic questions on those topics and tell the parent that a photo of the summary page would make the exam closer to the real one. Then also pass:
- mode: "koe".
- instructions: optional line for the child, e.g. "Vastaa kysymyksiin katsomatta monistetta."
- for each problem: points (whole number 1–20, default 1; a list of three items is 3), and bonus: true for an extra question that is not counted in the maximum.
The mock exam shows each question's points and the maximum, without keywords or levels; work_lines defaults to 2. The printed answer key has a marking note (mark by meaning, no points off for spelling).

A trap must differ from its answer (spaces, case and decimal comma vs point are ignored). If they are equal the tool refuses the whole sheet and names the problem: change that problem's numbers so the old mistake gives a different result, then call again.

Privacy: never put the child's name, or any other real person's name, school or class, in any field. The printed sheet has a blank "Nimi" line the child fills in on paper.`;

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
  parent_note: z.string().max(MAX_FIELD).optional().describe("Hint for the parent. Not on the child's printed page; the web page has it under a closed heading for an adult."),
  answer: z.string().max(MAX_FIELD).optional().describe("The correct answer, in the school's language and short: the web page shows it to the child when checking. On paper it is on the answer page only."),
  work_lines: z.number().int().min(0).max(MAX_WORK_LINES).optional()
    .describe("Blank lines to work on. Default 4; 0 for a redo in the notebook."),
  trap: z.string().max(MAX_FIELD).optional()
    .describe("The answer the child's old mistake would give. Must differ from answer. Answer page only."),
  trap_note: z.string().max(MAX_FIELD).optional().describe("Which mistake the trap answer shows. Answer page only."),
  points: z.number().int().min(1).max(MAX_POINTS).optional()
    .describe('Mock exam only: points for this question, default 1 (a list of three items is 3).'),
  accept: z.string().max(MAX_FIELD).optional().describe("Other answers that also count, in the school's language, separated by semicolons, e.g. \"18; 18 €\". On the web page and a printed mock exam, shown with the answer."),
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
      title: "Practice page for the child (Finnish school homework)",
      description: MAKE_PRACTICE_SHEET_DESCRIPTION,
      inputSchema: {
        language: languageSchema,
        school_language: z.enum(SCHOOL_LANGUAGES).optional()
          .describe('The school\'s language for the child\'s page: "fi" (default) or "sv".'),
        mode: z.enum(["harjoitus", "koe"]).optional()
          .describe('"harjoitus" (default): everyday practice, usually 3 problems. "koe": mock exam with points, from the teacher\'s handout. Both give a web page the child answers on.'),
        instructions: z.string().max(MAX_FIELD).optional().describe("A line for the child above the questions, on the web page and on a printed mock exam."),
        title: z.string().max(MAX_FIELD).optional().describe("Shown to the child, school language. Default \"Harjoitus\"."),
        subtitle: z.string().max(MAX_FIELD).optional().describe("Note for the parent, answer page only."),
        date: z.string().max(40).optional().describe("Date printed on the sheet, e.g. 2026-12-02."),
        keywords: z.array(z.array(z.string().max(MAX_FIELD)).length(2)).max(MAX_KEYWORDS).optional()
          .describe('Pairs [school word, translation], e.g. [["jäljellä", "left over"]].'),
        // Loose on purpose: the sheet itself refuses more than MAX_CARRY items or longer ones,
        // with the same message as make_worksheet.py.
        carry_over: z.array(z.string().max(MAX_FIELD)).max(MAX_KEYWORDS).optional()
          .describe(`Only when there was an earlier practice round: reminders about its mistakes, in the school's language, never the operation or the answer, no error codes: at most ${MAX_CARRY} short strings, ${MAX_CARRY_CHARS} characters each. Child's page.`),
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
      if (!koe) text += `\n${REPLY_CHECK}`;
      return {
        content: [{ type: "text", text }],
        structuredContent: { url, summary: line, problems: sheet.problems.length, expiresAt, ...answerPage },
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
async function handlePageLink(key: string, origin: string, env: Env): Promise<Response> {
  const packed = FILE_KEY.test(key) ? await env.FILES.get(key) : null;
  // The namespace also holds sheets and calendars: only a packed exam may go into the link.
  if (packed === null || !PACKED_EXAM.test(packed)) return expiredPage();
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
    return handlePageLink(pathname.slice(PAGE_LINK_PATH.length), origin, env);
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
