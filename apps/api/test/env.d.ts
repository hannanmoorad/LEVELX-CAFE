import type { Env } from "../src/lib.js";

declare module "cloudflare:workers" {
  interface ProvidedEnv extends Env {
    TEST_MIGRATIONS: unknown;
  }
}
