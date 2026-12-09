#!/usr/bin/env node
/**
 * Lists (or forgets, with --forget) the Community migrations recorded in a
 * SQLite database: "*_community_init" and "*_community_sync" rows of
 * _prisma_migrations. The Pro image uses a different migration history, so a
 * database created by the Community image needs these rows replaced by the
 * Pro ones before `prisma migrate deploy` can run (see docker-entrypoint.sh).
 *
 * Prints one name per line; prints nothing when the database, the table or
 * such rows do not exist. Exit code 0 unless the database cannot be opened.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const url = process.env.DATABASE_URL ?? "";
if (!url.startsWith("file:")) process.exit(0);
const file = path.resolve(process.cwd(), url.slice("file:".length).split("?")[0]);
if (!fs.existsSync(file)) process.exit(0);

const db = new Database(file, { fileMustExist: true });
try {
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'").get();
  if (!table) process.exit(0);
  const where = "migration_name LIKE '%\\_community\\_init' ESCAPE '\\' OR migration_name LIKE '%\\_community\\_sync' ESCAPE '\\'";
  const rows = db.prepare(`SELECT migration_name FROM _prisma_migrations WHERE ${where} ORDER BY migration_name`).all();
  if (process.argv.includes("--forget") && rows.length > 0) {
    db.prepare(`DELETE FROM _prisma_migrations WHERE ${where}`).run();
  }
  for (const row of rows) console.log(row.migration_name);
} finally {
  db.close();
}
