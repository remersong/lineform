import type { D1Migration } from "@cloudflare/vitest-plugin";
import type { Env as ApiEnv } from "../src/env";

declare global {
  namespace Cloudflare {
    interface Env extends ApiEnv {
      TEST_MIGRATIONS: D1Migration[];
      OAUTH_KV: KVNamespace;
    }
    interface GlobalProps {
      mainModule: typeof import("../src/index");
    }
  }
}

export {};
