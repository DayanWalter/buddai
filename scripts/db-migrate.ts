import { readFileSync } from "fs";
import { resolve } from "path";
import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";

config({ path: ".env.local" });

async function main() {
  const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("Missing DATABASE_URL (or DATABASE_URL_DIRECT) in .env.local");
    process.exit(1);
  }

  const sql = neon(url);
  const schemaPath = resolve("db/schema.sql");
  const schema = readFileSync(schemaPath, "utf8");

  // neon() runs one statement at a time — split on semicolons outside of dollar quotes
  const statements = schema
    .split(/;\s*\n/)
    .map((s) => s.replace(/--[^\n]*/g, "").trim())
    .filter((s) => s.length > 0);

  for (const statement of statements) {
    await sql.query(statement);
    console.log("ok:", statement.slice(0, 60).replace(/\s+/g, " ") + "…");
  }

  const ext = await sql`SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'`;
  console.log("vector extension:", ext);
  console.log("schema applied from", schemaPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
