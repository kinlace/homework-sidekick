import { describe, expect, it } from "vitest";
import { makeCalendar, makeSheet, stripGenerated, workerFetch } from "./helpers";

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

// Sheets: test/fixtures/sheets/<name>.json is the input; <name>.html is the sheet both
// make_worksheet.py and the tool must build, or <name>.error the refusal both must give.
const sheetFixtures = import.meta.glob<Record<string, unknown>>("./fixtures/sheets/*.json", {
  eager: true,
  import: "default",
});
const sheetGoldens = import.meta.glob<string>(["./fixtures/sheets/*.html", "./fixtures/sheets/*.error"], {
  eager: true,
  query: "?raw",
  import: "default",
});

describe("parity with make_worksheet.py", () => {
  const names = Object.keys(sheetFixtures);
  it("has fixtures, including a refusal", () => {
    expect(names.length).toBeGreaterThanOrEqual(4);
    expect(Object.keys(sheetGoldens).some((k) => k.endsWith(".error"))).toBe(true);
  });

  for (const path of names) {
    it(path.replace("./fixtures/sheets/", ""), async () => {
      const html = sheetGoldens[path.replace(/\.json$/, ".html")];
      const error = sheetGoldens[path.replace(/\.json$/, ".error")];
      expect(html ?? error, "golden .html or .error missing; run npm run parity:update").toBeDefined();
      const result = await makeSheet(sheetFixtures[path]);
      if (error !== undefined) {
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toBe(error);
        return;
      }
      expect(result.isError).toBeFalsy();
      expect(await (await workerFetch(result.structuredContent!.url)).text()).toBe(html);
    });
  }
});
