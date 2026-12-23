import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
        test: { name: "worker", include: ["test/*.test.ts"] },
      },
      {
        // The answer page's own script, run against a small stand-in for the browser.
        test: { name: "page", environment: "node", include: ["test/page/*.test.mjs"] },
      },
    ],
  },
});
