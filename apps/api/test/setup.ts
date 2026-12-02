import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";

beforeEach(async () => {
  await reset();
  const e = env as unknown as { DB: any; TEST_MIGRATIONS: any };
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
});
