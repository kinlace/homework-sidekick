import { describe, expect, it } from "vitest";
import { makeCalendar, stripGenerated, workerFetch } from "./helpers";

// The same fixtures and golden files are checked against the Python script by
// test/parity/check_python.py, so the tool and the script cannot drift apart.
const fixtures = import.meta.glob<{ start: string; time: string; cards: unknown[] }>("./fixtures/*.json", {
  eager: true,
  import: "default",
});
const goldens = import.meta.glob<string>("./fixtures/*.ics", { eager: true, query: "?raw", import: "default" });

describe("parity with make_review_ics.py", () => {
  const names = Object.keys(fixtures);
  it("has fixtures", () => expect(names.length).toBeGreaterThanOrEqual(5));

  for (const path of names) {
    it(path.replace("./fixtures/", ""), async () => {
      const fixture = fixtures[path];
      const golden = goldens[path.replace(/\.json$/, ".ics")];
      expect(golden, "golden .ics missing; run npm run parity:update").toBeDefined();
      const result = await makeCalendar(fixture);
      expect(result.isError).toBeFalsy();
      const ics = await (await workerFetch(result.structuredContent!.url)).text();
      expect(stripGenerated(ics)).toBe(golden);
    });
  }
});
