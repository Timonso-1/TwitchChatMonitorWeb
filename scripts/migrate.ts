import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";

/**
 * Spielt die Dateien aus `sql/` der Reihe nach ein und merkt sich in
 * `schema_migrations`, welche schon gelaufen sind.
 *
 *   npm run migrate                  offene Migrationen einspielen
 *   npm run migrate -- --status      nur anzeigen, was gelaufen ist und was offen ist
 *   npm run migrate -- --baseline    alle vorhandenen Dateien als erledigt markieren,
 *                                    OHNE sie auszufuehren (fuer Datenbanken, in die
 *                                    bisher von Hand eingespielt wurde)
 *
 * Eine Datei laeuft in einem Stueck und wird erst nach Erfolg vermerkt. DDL ist
 * in MySQL/MariaDB nicht transaktional: bricht eine Datei mittendrin ab, muss
 * sie von Hand bereinigt werden. Neue Migrationen deshalb idempotent schreiben
 * (`IF NOT EXISTS`, `IF EXISTS`).
 */

const SQL_DIR = path.resolve(process.cwd(), "sql");
const LEDGER = "schema_migrations";

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD ?? "",
    database: process.env.DB_NAME,
    multipleStatements: true,
    charset: "utf8mb4_unicode_ci",
  });

  try {
    await connection.query(
      `CREATE TABLE IF NOT EXISTS \`${LEDGER}\` (
         \`name\` VARCHAR(190) NOT NULL,
         \`applied_at\` DATETIME NOT NULL,
         PRIMARY KEY (\`name\`)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    const files = (await readdir(SQL_DIR)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const [rows] = await connection.query(`SELECT name FROM \`${LEDGER}\``);
    const done = new Set((rows as { name: string }[]).map((r) => r.name));
    const pending = files.filter((f) => !done.has(f));

    console.log(`Datenbank: ${process.env.DB_NAME} @ ${process.env.DB_HOST}:${process.env.DB_PORT ?? 3306}`);
    for (const f of files) console.log(`  ${done.has(f) ? "[x]" : "[ ]"} ${f}`);

    if (args.has("--status")) return;

    if (args.has("--baseline")) {
      for (const f of pending) {
        await connection.query(`INSERT INTO \`${LEDGER}\` (name, applied_at) VALUES (?, NOW())`, [f]);
      }
      console.log(`${pending.length} Datei(en) als erledigt markiert, nichts ausgefuehrt.`);
      return;
    }

    if (pending.length === 0) {
      console.log("Nichts zu tun.");
      return;
    }

    for (const f of pending) {
      process.stdout.write(`Spiele ${f} ein ... `);
      await connection.query(await readFile(path.join(SQL_DIR, f), "utf8"));
      await connection.query(`INSERT INTO \`${LEDGER}\` (name, applied_at) VALUES (?, NOW())`, [f]);
      console.log("ok");
    }
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
