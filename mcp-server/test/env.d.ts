// Types for `import { env, exports } from "cloudflare:workers"` in tests.
declare namespace Cloudflare {
  interface Env {
    FILES: KVNamespace;
    USAGE: KVNamespace;
    RATE_LIMITER: RateLimit;
    OPENAI_APPS_CHALLENGE?: string;
    MUSE_CHALLENGE?: string;
    PROTOTYPE_CHOICES?: string;
  }
  interface GlobalProps {
    mainModule: typeof import("../src/index");
  }
}
