import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { loadEnv } from "./env.js";

export async function runMigrations(url: string, opts: { appRolePassword?: string } = {}): Promise<void> {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    await migrate(drizzle(client), { migrationsFolder: resolve(here, "../migrations") });
    if (opts.appRolePassword) {
      // Managed databases (Cloud SQL): the restricted role is created by migration 0001 without a
      // password; set it here so it never has to be created through a provider tool that may grant extra roles.
      if (opts.appRolePassword.length < 16) throw new Error("DEVMEMORY_APP_DB_PASSWORD must be at least 16 characters");
      await client.unsafe(`alter role devmemory_app with login password '${opts.appRolePassword.replace(/'/g, "''")}'`);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnv();
  const url = process.env.DATABASE_URL_SYSTEM;
  if (!url) throw new Error("DATABASE_URL_SYSTEM is not set");
  await runMigrations(url, { appRolePassword: process.env.DEVMEMORY_APP_DB_PASSWORD || undefined });
  console.log("migrations applied");
}
