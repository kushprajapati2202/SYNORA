import { loadEnv, runMigrations } from "@devmemory/db";

export const TEST_SYSTEM_URL = process.env.TEST_DATABASE_URL_SYSTEM ?? "postgres://devmemory:devmemory@localhost:54329/devmemory_test";
export const TEST_APP_URL = process.env.TEST_DATABASE_URL_APP ?? "postgres://devmemory_app:devmemory_app@localhost:54329/devmemory_test";

export default async function setup() {
  loadEnv();
  await runMigrations(TEST_SYSTEM_URL);
}
