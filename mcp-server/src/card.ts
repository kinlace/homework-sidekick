// The parent's tutoring card with tappable choices (MCP Apps UI).
//
// Card and buttons are one widget because ChatGPT puts a widget above the reply's text and folds
// away text written before the last tool call, so buttons on their own can't follow the card.
//
// Only ChatGPT gets the tool. In an app that can't draw the widget the parent would lose the card,
// because the model is told not to repeat it in text; there the card stays part of the reply.
//
// The tool stores nothing and counts nothing: it checks the text the model passes and hands it to
// the widget. A tap sends the option's message as the parent's next chat message; nothing comes
// back to this server.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import widget from "./card-widget.html";

export const CARD_HTML: string = widget;
/** ChatGPT uses the URI as a cache key: change the version when the widget changes. */
export const CARD_URI = "ui://homework-sidekick/card-v1.html";
export const UI_MIME_TYPE = "text/html;profile=mcp-app";

export const LIMITS = {
  title: 60, rows: 6, icon: 8, label: 60, text: 1000,
  forward: 200, button: 30, question: 120, minOptions: 2, maxOptions: 4, option: 60, message: 200,
} as const;

const SHOW_CARD_DESCRIPTION = `Shows the parent tonight's tutoring card, with buttons under it for choosing how to help the child. Tapping a button sends that option's message as the parent's next chat message.

Use it once per homework reply, as the last tool call: after make_practice_sheet, so that the card can carry the practice link. The app shows the card above your text. So write the card only here, and after this call write everything else the reply needs as text. For checked work: what it is about and the overall result, the table of mistakes (even one) with its notes, the one point to work on, the review card. For homework not done yet: what the tasks ask, no review card. For a puzzle or other problem that needs a non-obvious insight (not an ordinary one- or two-step problem), done or not: the key insight, 3 to 5 steps (what to ask, what a right answer sounds like, what to do when stuck) and the answer, marked for the parent only; all of it in the text, none of it in the card. A printable version or a file goes in the text, because links in a row cannot be tapped. Do not repeat the card, the link or the choices in text.

Write every text in the parent's language. One row for each thing the parent does or needs, 1 to ${LIMITS.rows} rows. Checked work: something specific to praise, one question to ask at dinner and what a good answer sounds like, key words, the next step before a test if there is one. Add a desk row (what to ask, what is right, what to do when stuck) when there is no practice link or the parent asked how to explain. Homework not done yet: only dinner, desk and key words, no praise. Keep the whole card to one phone screen. Leave options out when the parent has already chosen or has a known preference, or when there is nothing to choose. Do not use this tool for a mock exam. Wait for the parent's next message before acting on a choice.

Leave the child's name, other people's names, the school and the class out of every field.`;

// Control and bidi-override characters could make a button show something else than it sends.
const ONE_LINE = /^[^\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]*$/u;

/**
 * Checked with refine, not regex: regex would publish the pattern in the tool's JSON Schema, and clients
 * with another regex dialect (Python has no \p{...}) can reject the whole server for it.
 */
const line = (max: number) =>
  z.string().trim().min(1).max(max).refine((text) => ONE_LINE.test(text), "Use one line of plain text.");
const lines = (max: number) =>
  z.string().trim().min(1).max(max).refine((text) => ONE_LINE.test(text.replaceAll("\n", "")), "Use plain text.");

const rowSchema = z.strictObject({
  icon: line(LIMITS.icon).optional().describe("One emoji, for example ⭐, 🍚 or 🔑."),
  label: line(LIMITS.label).describe(`What the row is, a few words: at most ${LIMITS.label} characters.`),
  text: lines(LIMITS.text).describe(`What to do or say, specific and short: at most ${LIMITS.text} characters. Words to notice from the homework in *asterisks*, which show as bold; no asterisks or other markup in any other field. No names.`),
});

const optionSchema = z.strictObject({
  label: line(LIMITS.option).describe(`Button text, short, without a number: at most ${LIMITS.option} characters. No names.`),
  message: line(LIMITS.message).describe(`What the tap sends as the parent's own message. Says the same as the label: at most ${LIMITS.message} characters. No names.`),
});

const practiceSchema = (origin: string) => z.strictObject({
  url: z.string().max(200).refine((url) => url.startsWith(`${origin}/koe/`) && /^[\w-]+$/.test(url.slice(origin.length + 5)), "Copy answer_page_url exactly.")
    .describe("answer_page_url from make_practice_sheet, copied exactly."),
  label: line(LIMITS.label).describe("Tells the parent what this is and the time limit, for example 'Forward to your child (open within 24 hours)'."),
  text: lines(LIMITS.forward).describe(`The sentence the parent can forward with the link, in the language the family speaks, said to the child: at most ${LIMITS.forward} characters. No names, no link.`),
  copy_label: line(LIMITS.button).describe("Button that copies the sentence and the link, for example 'Copy for my child'."),
  open_label: line(LIMITS.button).describe("Button that opens the practice page, for example 'Take a look'."),
});

const cardSchema = (origin: string) => z.strictObject({
  title: line(LIMITS.title).describe(`The card's heading, for example "Tonight's card · 5 minutes": at most ${LIMITS.title} characters.`),
  rows: z.array(rowSchema).min(1).max(LIMITS.rows).describe("The card's rows, in the order the parent needs them."),
  practice: practiceSchema(origin).optional().describe("The practice page to forward to the child, when there is one."),
  question: line(LIMITS.question).optional().describe(`The question above the buttons: at most ${LIMITS.question} characters. Needed with options.`),
  options: z.array(optionSchema).min(LIMITS.minOptions).max(LIMITS.maxOptions)
    .refine((all) => new Set(all.map((o) => o.label)).size === all.length, "Every option needs its own label.")
    .optional().describe(`The choices, ${LIMITS.minOptions} to ${LIMITS.maxOptions}, in order.`),
}).refine((card) => !card.question === !card.options, "Give question and options together, or neither.");

type Card = z.infer<ReturnType<typeof cardSchema>>;

export function cardText({ title, rows, practice, question, options }: Card): string {
  const parts = [title, ...rows.map((r) => `${r.icon ? `${r.icon} ` : ""}${r.label}: ${r.text}`)];
  if (practice) parts.push(`👉 ${practice.label}: ${practice.text} ${practice.url}`);
  if (question && options) parts.push(`\n${question}`, ...options.map((o, i) => `${i + 1} ${o.label}`));
  return parts.join("\n");
}

/** ChatGPT names itself in every request, both when it lists the tools and when it calls one. */
export const drawsCards = (request: Request) => /^openai-mcp\//i.test(request.headers.get("User-Agent") ?? "");

/** `replyCheck` goes to the model with the result, just before it writes the reply. */
export function registerCard(server: McpServer, origin: string, replyCheck: string): void {
  server.registerResource(
    "tutoring-card",
    CARD_URI,
    { title: "Tutoring card", mimeType: UI_MIME_TYPE },
    async () => ({
      contents: [{
        uri: CARD_URI,
        mimeType: UI_MIME_TYPE,
        text: CARD_HTML,
        _meta: {
          ui: {
            // Self-contained: no origin may be contacted or loaded from.
            csp: { connectDomains: [], resourceDomains: [] },
            permissions: { clipboardWrite: {} },
            domain: origin,
            prefersBorder: true,
          },
          "openai/widgetDescription": "Shows the whole tutoring card, the practice link and the numbered choices. Do not repeat any of them in text.",
        },
      }],
    }),
  );

  server.registerTool(
    "show_tutoring_card",
    {
      title: "Tonight's tutoring card",
      description: SHOW_CARD_DESCRIPTION,
      inputSchema: cardSchema(origin),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: CARD_URI, visibility: ["model"] } },
    },
    async (card) => ({
      content: [{
        type: "text",
        text: `${cardText(card)}\n\n` +
          "(For the assistant: if this app shows the card, do not repeat it. If it cannot, write the card above as text. " +
          "Then write everything else the reply needs as text. For checked work: the opening, the table of mistakes and its notes, the one point to work on, the review card. For homework not done yet: what the tasks ask, no review card. For a puzzle or other problem that needs a non-obvious insight (not an ordinary one- or two-step problem), done or not: the key insight, 3 to 5 steps (what to ask, what a right answer sounds like, what to do when stuck) and the answer, marked for the parent only; all of it in the text, none of it in the card. Write that part like this, in the parent's language. First the key insight in one or two sentences, with the reason it holds. Then each step as a short title and three lines: 'Ask: …' (one question that does not give the step away), 'Right if your child says: …', 'If stuck: …' (something to do by hand with this problem's own numbers or names: paper slips, a table, a row of boxes). Every step has all three lines, the last one too. Last, the answer and a one-line check. " +
          (card.options
            ? "Do not start on any choice until the parent taps one or replies with its number."
            : "If the child has done the work and the parent is known to prefer an explanation or step-by-step questions, add that at the end, unless the card already has it.") +
          ` ${replyCheck})`,
      }],
      structuredContent: card,
    }),
  );
}
