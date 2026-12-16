import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export type Db = PostgresJsDatabase<typeof schema>;
/** A transaction handle; structurally compatible with Db for queries. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

export interface Databases {
  /**
   * Owner role. Bypasses RLS. Restricted to: migrations, identity resolution
   * (sessions/tokens/memberships), webhook routing and outbox claiming.
   */
  system: Db;
  /** Application role. RLS enforced; use through withTenant(). */
  app: Db;
  close(): Promise<void>;
}

export function createDatabases(opts?: { systemUrl?: string; appUrl?: string; max?: number }): Databases {
  const systemUrl = opts?.systemUrl ?? process.env.DATABASE_URL_SYSTEM;
  const appUrl = opts?.appUrl ?? process.env.DATABASE_URL_APP;
  if (!systemUrl || !appUrl) throw new Error("DATABASE_URL_SYSTEM and DATABASE_URL_APP must be set");
  const systemSql = postgres(systemUrl, { max: opts?.max ?? 5, onnotice: () => {} });
  const appSql = postgres(appUrl, { max: opts?.max ?? 10, onnotice: () => {} });
  return {
    system: drizzle(systemSql, { schema }),
    app: drizzle(appSql, { schema }),
    async close() {
      await Promise.all([systemSql.end({ timeout: 5 }), appSql.end({ timeout: 5 })]);
    },
  };
}

/**
 * Refuse to run if the "application" connection could bypass row-level security
 * (e.g. DATABASE_URL_APP accidentally points at the owner or a superuser). Tenant
 * isolation depends on this role being restricted.
 */
export async function assertAppRoleRestricted(app: Db): Promise<void> {
  const rows = (await app.execute(sql`
    select r.rolname, r.rolsuper, r.rolbypassrls,
           exists (select 1 from pg_tables t where t.schemaname = 'public' and t.tableowner = r.rolname) as owns_tables
    from pg_roles r where r.rolname = current_user`)) as unknown as Array<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean; owns_tables: boolean }>;
  const r = rows[0];
  if (!r) throw new Error("could not inspect the application database role");
  if (r.rolsuper || r.rolbypassrls || r.owns_tables) {
    throw new Error(`DATABASE_URL_APP connects as '${r.rolname}', which bypasses row-level security (superuser, BYPASSRLS or table owner). Use the restricted devmemory_app role.`);
  }
}

/**
 * Run `fn` in a transaction on the RLS-enforced connection with the tenant
 * context set from *verified* server-side identity (never from request input).
 * `set_config(..., true)` is transaction-local, so pooled connections never
 * leak tenant context between requests.
 */
export async function withTenant<T>(db: Db, organizationId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) throw new Error("withTenant: invalid organization id");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.organization_id', ${organizationId}, true)`);
    return fn(tx);
  });
}
