/**
 * Call counts per tool per day, with nothing from the call itself.
 *
 * One KV key per tool and Helsinki day, `calls:2026-12-09:make_practice_sheet`, whose value is
 * the count. The count is also kept as the key's metadata, so one `wrangler kv key list`
 * shows every day's numbers (see README, "Usage counts").
 *
 * KV has no atomic increment: two calls in the same instant can count as one. That is fine
 * for seeing whether families use the tools at all.
 */
export type ToolName = "make_practice_sheet" | "make_review_calendar";

export const usageKey = (day: string, tool: ToolName) => `calls:${day}:${tool}`;

export async function countCall(usage: KVNamespace, day: string, tool: ToolName): Promise<void> {
  const key = usageKey(day, tool);
  const count = Number((await usage.get(key)) ?? 0) + 1;
  await usage.put(key, String(count), { metadata: { count } });
}
