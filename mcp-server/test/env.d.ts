// Types for `import { env, exports } from "cloudflare:workers"` in tests.
declare namespace Cloudflare {
  interface Env {
    FILES: KVNamespace;
    USAGE: KVNamespace;
    RATE_LIMITER: RateLimit;
  }
  interface GlobalProps {
    mainModule: typeof import("../src/index");
  }
}
