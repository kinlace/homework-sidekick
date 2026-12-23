import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { exports } from "cloudflare:workers";

export const ORIGIN = "https://mcp.test";

/** fetch that sends requests straight into the Worker under test. */
export const workerFetch = (input: string | URL | Request, init?: RequestInit) =>
  exports.default.fetch(new Request(input, init));

/** A made-up client address, so each test client has its own rate-limit bucket. */
export const randomIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join(".")}`;

/** fetch from one client address, the way Cloudflare's edge sets CF-Connecting-IP. */
export const fetchFrom = (ip: string) => (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init);
  request.headers.set("CF-Connecting-IP", ip);
  return exports.default.fetch(request);
};

/** An MCP client talking to the Worker's /mcp endpoint over Streamable HTTP. */
export async function connect(ip: string = randomIp()): Promise<Client> {
  const client = new Client(
    { name: "test-client", version: "0.0.0" },
    { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { fetch: fetchFrom(ip) }));
  return client;
}

export interface ToolOutput {
  url: string;
  summary: string;
  reminderDays: number;
  reminderDates: string[];
  time: string;
  cards: number;
  expiresAt: string;
}

export async function makeCalendar(args: Record<string, unknown>) {
  const client = await connect();
  try {
    const result = await client.callTool({ name: "make_review_calendar", arguments: { language: "zh", ...args } });
    return result as { isError?: boolean; content: Array<{ type: string; text: string }>; structuredContent?: ToolOutput };
  } finally {
    await client.close();
  }
}

/** Undo RFC 5545 line folding. */
export const unfold = (ics: string) => ics.replaceAll("\r\n ", "");

export const stripGenerated = (ics: string) =>
  ics.split("\r\n").filter((l) => !l.startsWith("UID:") && !l.startsWith("DTSTAMP:")).join("\r\n");

export interface Event {
  start: string;
  end: string;
  summary: string;
  description: string;
}

export function events(ics: string): Event[] {
  return unfold(ics)
    .split("BEGIN:VEVENT\r\n")
    .slice(1)
    .map((block) => {
      const get = (prefix: string) => block.split("\r\n").find((l) => l.startsWith(prefix))!.slice(prefix.length);
      return {
        start: get("DTSTART;TZID=Europe/Helsinki:"),
        end: get("DTEND;TZID=Europe/Helsinki:"),
        summary: get("SUMMARY:"),
        description: get("DESCRIPTION:"),
      };
    });
}

export interface SheetOutput {
  url: string;
  summary: string;
  problems: number;
  expiresAt: string;
  answer_page_url?: string;
}

export async function makeSheet(args: Record<string, unknown>) {
  const client = await connect();
  try {
    const result = await client.callTool({ name: "make_practice_sheet", arguments: { language: "zh", ...args } });
    return result as { isError?: boolean; content: Array<{ type: string; text: string }>; structuredContent?: SheetOutput };
  } finally {
    await client.close();
  }
}

/** The child's page and the tear-off answer page of a sheet. */
export function sheetPages(html: string): { child: string; tearOff: string } {
  const at = html.indexOf("<div class='tear'>");
  return { child: html.slice(0, at), tearOff: html.slice(at) };
}
