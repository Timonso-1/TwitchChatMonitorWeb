/**
 * Spielt die Dateien aus `sql/` der Reihe nach ein und merkt sich in
 * `schema_migrations`, welche schon gelaufen sind.
 *
 *   npm run migrate                  offene Migrationen einspielen
 *   npm run migrate -- --status      nur anzeigen, was gelaufen ist und was offen ist
 *                                    (rein lesend: legt auch die Protokolltabelle nicht an)
 *   npm run migrate -- --baseline    alle vorhandenen Dateien als erledigt markieren,
 *                                    OHNE sie auszufuehren (fuer Datenbanken, in die
 *                                    bisher von Hand eingespielt wurde)
 *
 * Reines JavaScript ohne Build-Werkzeug, damit es im Produktions-Image laeuft
 * (dort gibt es weder tsx noch dotenv). Zugangsdaten kommen aus der Umgebung; eine
 * lokale .env wird nur geladen, wenn dotenv installiert ist.
 *
 * Eine Datei laeuft in einem Stueck und wird erst nach Erfolg vermerkt. DDL ist
 * in MySQL/MariaDB nicht transaktional: bricht eine Datei mittendrin ab, muss
 * sie von Hand bereinigt werden. Neue Migrationen deshalb idempotent schreiben
 * (`IF NOT EXISTS`, `IF EXISTS`).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";

try {
  await import("dotenv/config");
} catch {
  // Im Produktions-Image nicht vorhanden - dort steht alles in der Umgebung.
}

const SQL_DIR = path.resolve(process.cwd(), "sql");
const LEDGER = "schema_migrations";

async function main() {
  const args = new Set(process.argv.slice(2));

  for (const key of ["DB_HOST", "DB_USER", "DB_NAME"]) {
    if (!process.env[key]) throw new Error(`Umgebungsvariable ${key} fehlt.`);
  }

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
    const [tables] = await connection.query(
      "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
      [LEDGER],
    );
    const ledgerExists = Number(tables[0]?.n) > 0;

    if (!ledgerExists && !args.has("--status")) {
      await connection.query(
        `CREATE TABLE IF NOT EXISTS \`${LEDGER}\` (
           \`name\` VARCHAR(190) NOT NULL,
           \`applied_at\` DATETIME NOT NULL,
           PRIMARY KEY (\`name\`)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      );
    }

    const files = (await readdir(SQL_DIR)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const done = new Set();
    if (ledgerExists || !args.has("--status")) {
      const [rows] = await connection.query(`SELECT name FROM \`${LEDGER}\``);
      for (const row of rows) done.add(row.name);
    }
    const pending = files.filter((f) => !done.has(f));

    console.log(`Datenbank: ${process.env.DB_NAME} @ ${process.env.DB_HOST}:${process.env.DB_PORT ?? 3306}`);
    if (!ledgerExists) console.log("(noch keine Protokolltabelle - alle Dateien gelten als offen)");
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
