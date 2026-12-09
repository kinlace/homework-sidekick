import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { z } from "zod";
import { helsinkiToday, makeReviewCalendar, summary } from "./calendar";

export interface Env {
  FILES: KVNamespace;
}

/** Files are deleted by KV itself 24 hours after they are written. */
export const FILE_TTL_SECONDS = 86_400;
const CALENDAR_PATH = "/calendar/";
const MAX_CARDS = 30;
const MAX_FIELD = 500;

const MAKE_REVIEW_CALENDAR_DESCRIPTION = `Build a phone calendar file (.ics) of short evening review reminders and return a download link.

When to call: after you have given the parent the review cards for topics the child got wrong or just learned, and the parent wants reminders. One call covers all of today's cards.

What it does: each card is scheduled on day 1, 3 and 7 after the start day, at most three cards per evening (extra cards move to the next evening), as a 10-minute event at the given Helsinki time, correct across daylight-saving changes. The link works for 24 hours, then the file is deleted. Give the parent the link and tell them to open it on their phone to add the reminders to their calendar.

What to pass:
- cards: the same review cards you showed the parent. topic = the word or skill (e.g. "jäljellä = 剩下"), ask = the question the parent asks at dinner, key = what a good answer says. Write them in the parent's language, short.
- start: the day the topic was corrected, YYYY-MM-DD. Leave it out for today in Helsinki.
- time: reminder time HH:MM, 24-hour, Helsinki. Leave it out for 18:30.

Privacy: never put the child's name, or any other person's name, school or class, in any field. Write "the child" or leave it out.`;

const cardSchema = z.object({
  topic: z.string().min(1).max(MAX_FIELD).describe('The word or skill being reviewed, e.g. "jäljellä = 剩下". No names.'),
  ask: z.string().min(1).max(MAX_FIELD).describe("The question the parent asks the child. No names."),
  key: z.string().min(1).max(MAX_FIELD).describe("What a good answer says. No names."),
});

function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function buildServer(env: Env, origin: string): McpServer {
  const server = new McpServer(
    { name: "homework-sidekick", version: "0.1.0" },
    { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
  );

  server.registerTool(
    "make_review_calendar",
    {
      title: "Make review calendar",
      description: MAKE_REVIEW_CALENDAR_DESCRIPTION,
      inputSchema: {
        cards: z.array(cardSchema).min(1).max(MAX_CARDS).describe("Review cards, 1 to 30."),
        start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
          .describe("Day the topic was corrected, YYYY-MM-DD. Default: today in Helsinki."),
        time: z.string().regex(/^\d{1,2}:\d{2}$/).optional()
          .describe("Reminder time HH:MM (24-hour, Helsinki). Default: 18:30."),
      },
      outputSchema: {
        url: z.string(),
        summary: z.string(),
        reminderDays: z.number(),
        cards: z.number(),
        expiresAt: z.string(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ cards, start, time }) => {
      let cal;
      try {
        cal = makeReviewCalendar(cards, start ?? helsinkiToday(), time ?? "18:30");
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: (e as Error).message }] };
      }
      const key = randomKey();
      await env.FILES.put(key, cal.ics, { expirationTtl: FILE_TTL_SECONDS });
      const url = `${origin}${CALENDAR_PATH}${key}`;
      const line = summary(cal);
      const expiresAt = new Date(Date.now() + FILE_TTL_SECONDS * 1000).toISOString();
      return {
        content: [{ type: "text", text: `${line}. Calendar file (works for 24 hours): ${url}` }],
        structuredContent: { url, summary: line, reminderDays: cal.reminderDays, cards: cal.cards, expiresAt },
      };
    },
  );

  return server;
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    // Stateless server: no sessions, no server-sent stream to resume.
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null },
      { status: 405, headers: { Allow: "POST" } },
    );
  }
  const server = buildServer(env, new URL(request.url).origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

async function handleCalendar(key: string, env: Env): Promise<Response> {
  const ics = key ? await env.FILES.get(key) : null;
  if (ics === null) return new Response("Not found. Calendar links work for 24 hours.\n", { status: 404 });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="kertaus.ics"',
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return handleMcp(request, env);
    if (pathname.startsWith(CALENDAR_PATH) && (request.method === "GET" || request.method === "HEAD")) {
      return handleCalendar(pathname.slice(CALENDAR_PATH.length), env);
    }
    return new Response("Not found\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
