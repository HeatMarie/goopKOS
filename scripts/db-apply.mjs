// Applies db/schema.sql to the database in apps/web/.env (DATABASE_URL).
// The file is written to be re-run: every statement is "if not exists", so
// this is how an existing database picks up new columns.
//
//   pnpm db:apply
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

try { process.loadEnvFile("apps/web/.env"); } catch { /* use the real environment */ }
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (apps/web/.env or the environment)");

// Prefer the copy inside pnpm's store: it sits next to its own dependencies
// (pg-types and friends). The copy under apps/web/node_modules is incomplete on
// machines where pnpm copies instead of linking.
import { readdirSync, existsSync } from "node:fs";
function findPg() {
  const store = new URL("../node_modules/.pnpm/", import.meta.url);
  try {
    const dir = readdirSync(store).find((d) => /^pg@\d/.test(d));
    const path = dir && new URL(`${dir}/node_modules/pg`, store);
    if (path && existsSync(path)) return path.pathname.replace(/^\/([A-Za-z]:)/, "$1");
  } catch { /* fall through */ }
  return createRequire(new URL("../apps/web/package.json", import.meta.url)).resolve("pg");
}
const { Client } = createRequire(import.meta.url)(decodeURIComponent(findPg()));
const client = new Client({
  connectionString: url,
  ssl: url.includes("localhost") ? undefined : { rejectUnauthorized: false },
});
await client.connect();
try {
  await client.query(readFileSync("db/schema.sql", "utf8"));
  const { rows } = await client.query(
    "select count(*)::int as incidents, count(death_id)::int as with_death from kos_incident",
  );
  console.log(`schema applied. ${rows[0].incidents} incidents, ${rows[0].with_death} with a death id.`);
} finally {
  await client.end();
}
