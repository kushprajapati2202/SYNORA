import { sql, type SQL } from "drizzle-orm";

/**
 * Bind a JS array as a typed PostgreSQL array. (Interpolating an array directly
 * into drizzle's sql`` expands it into a tuple, which is not an array.)
 */
export function pgArray(values: readonly string[], type: "text" | "uuid" = "text"): SQL {
  if (!values.length) return sql.raw(`ARRAY[]::${type}[]`);
  return sql`ARRAY[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::${sql.raw(type)}[]`;
}
