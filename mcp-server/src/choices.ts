// PROTOTYPE: tappable choice buttons (MCP Apps UI). Registered only when PROTOTYPE_CHOICES=1,
// which only the `proto` environment in wrangler.jsonc sets.
//
// The tool stores nothing and counts nothing: it checks the question and options the model
// passes and hands them to the widget. A tap sends the option's message as the parent's next
// chat message; nothing comes back to this server.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import widget from "./choices-widget.html";

export const CHOICES_HTML: string = widget;
/** ChatGPT uses the URI as a cache key: change the version when the widget changes in a breaking way. */
export const CHOICES_URI = "ui://homework-sidekick/choices-v1.html";
export const UI_MIME_TYPE = "text/html;profile=mcp-app";

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const MAX_QUESTION = 120;
export const MAX_LABEL = 60;
export const MAX_MESSAGE = 200;

const OFFER_CHOICES_DESCRIPTION = `Shows the parent one short question with ${MIN_OPTIONS} to ${MAX_OPTIONS} buttons. Tapping a button sends that option's message as the parent's next chat message, so the parent does not have to type a number.

Use it once, as the last step after homework help, to let the parent choose how to help the child tonight. Write every text in the parent's language. Do not use it when the parent has already chosen or has a known preference, for a mock exam, or when there is nothing to choose. It only shows the buttons: wait for the parent's next message before acting on a choice.

Leave the child's name, other people's names, the school and the class out of every field.`;

const ONE_LINE = /^[^\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]*$/u;

/**
 * One line of visible text. Control and bidi-override characters could make a button show something else than it sends.
 * Checked with refine, not regex: regex would publish the pattern in the tool's JSON Schema, and clients
 * with another regex dialect (Python has no \p{...}) can reject the whole server for it.
 */
const line = (max: number) =>
  z.string().trim().min(1).max(max).refine((text) => ONE_LINE.test(text), "Use one line of plain text.");

const optionSchema = z.strictObject({
  label: line(MAX_LABEL).describe(`Button text in the parent's language, short, without a number: at most ${MAX_LABEL} characters. No names.`),
  message: line(MAX_MESSAGE).describe(`What the tap sends as the parent's own message, in the parent's language. Says the same as the label: at most ${MAX_MESSAGE} characters. No names.`),
});

const inputSchema = z.strictObject({
  question: line(MAX_QUESTION).describe(`The question above the buttons, in the parent's language: at most ${MAX_QUESTION} characters. No names.`),
  options: z.array(optionSchema).min(MIN_OPTIONS).max(MAX_OPTIONS)
    .refine((all) => new Set(all.map((o) => o.label)).size === all.length, "Every option needs its own label.")
    .describe(`The choices, ${MIN_OPTIONS} to ${MAX_OPTIONS}, in order.`),
});

export const choicesEnabled = (env: { PROTOTYPE_CHOICES?: string }) => env.PROTOTYPE_CHOICES === "1";

export function registerChoices(server: McpServer, origin: string): void {
  server.registerResource(
    "choice-buttons",
    CHOICES_URI,
    { title: "Choice buttons", mimeType: UI_MIME_TYPE },
    async () => ({
      contents: [{
        uri: CHOICES_URI,
        mimeType: UI_MIME_TYPE,
        text: CHOICES_HTML,
        _meta: {
          ui: {
            // Self-contained: no origin may be contacted or loaded from.
            csp: { connectDomains: [], resourceDomains: [] },
            domain: origin,
            prefersBorder: true,
          },
          "openai/widgetDescription": "Shows the question and its numbered choices as buttons. Do not repeat the choices in text.",
        },
      }],
    }),
  );

  server.registerTool(
    "offer_choices",
    {
      title: "Choice buttons for the parent",
      description: OFFER_CHOICES_DESCRIPTION,
      inputSchema,
      outputSchema: {
        question: z.string(),
        options: z.array(z.object({ label: z.string(), message: z.string() })),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: CHOICES_URI, visibility: ["model"] } },
    },
    async ({ question, options }) => ({
      content: [{
        type: "text",
        text: `${question}\n${options.map((o, i) => `${i + 1} ${o.label}`).join("\n")}\n\n` +
          "(For the assistant: if this app shows the buttons, do not repeat the choices. If it cannot show them, " +
          "write the question and the numbered choices above as text. The parent can tap or reply with a number; wait for that reply.)",
      }],
      structuredContent: { question, options },
    }),
  );
}
