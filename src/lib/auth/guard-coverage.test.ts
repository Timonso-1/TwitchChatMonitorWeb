import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Statische Absicherung gegen vergessene Rechtepruefungen: Jede Server Action
 * und jede Panel-Seite muss einen Guard aufrufen. Wer bewusst ohne Guard
 * arbeitet, steht in einer Ausnahmeliste und braucht dafuer einen Grund.
 */

const GUARD_NAMES =
  "assertPermission|assertAnyPermission|assertAuthenticated|requirePermission|requireAnyPermission|requireSession|getSession";
const GUARD = new RegExp(`\\b(${GUARD_NAMES})\\(`);

/** Aktionsdateien, die ohne Sitzung laufen duerfen. */
const PUBLIC_ACTION_FILES: Record<string, string> = {
  "theme.ts": "Speichert nur ein Cookie mit der Farbwahl.",
};

const ROOT = path.resolve(__dirname, "../../..");

/**
 * Aktionen rufen den Guard oft ueber einen lokalen Wrapper auf (`guard()`).
 * Als Guard gilt deshalb auch jede nicht exportierte Funktion derselben Datei,
 * die ihrerseits einen Guard aufruft.
 */
function guardPatternFor(source: string): RegExp {
  const wrapperNames = source
    .split(/\n(?=(?:async )?function )/)
    .filter((chunk) => /^(?:async )?function /.test(chunk) && GUARD.test(chunk))
    .map((chunk) => /function (\w+)/.exec(chunk)![1]!);
  const calls = wrapperNames.map((name) => `\\b${name}\\(`);
  return new RegExp([GUARD.source, ...calls].join("|"));
}

function actionFunctions(file: string): { name: string; guarded: boolean }[] {
  const source = readFileSync(file, "utf8");
  const pattern = guardPatternFor(source);
  return source
    .split(/\n(?=export async function )/)
    .slice(1)
    .map((chunk) => ({ name: /function (\w+)/.exec(chunk)![1]!, guarded: pattern.test(chunk) }));
}

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pages(full);
    return entry.name === "page.tsx" ? [full] : [];
  });
}

describe("Rechtepruefung", () => {
  const actionDir = path.join(ROOT, "src/lib/actions");
  const actionFiles = readdirSync(actionDir).filter((f) => f.endsWith(".ts") && f !== "types.ts");

  it("findet die Aktionsdateien", () => {
    expect(actionFiles.length).toBeGreaterThan(5);
  });

  for (const file of actionFiles) {
    if (file === "auth.ts" || PUBLIC_ACTION_FILES[file]) continue;
    it(`jede Aktion in ${file} ruft einen Guard auf`, () => {
      const unguarded = actionFunctions(path.join(actionDir, file))
        .filter((fn) => !fn.guarded)
        .map((fn) => fn.name);
      expect(unguarded).toEqual([]);
    });
  }

  it("auth.ts: ausser den Einstiegspunkten der Anmeldung hat jede Aktion einen Guard", () => {
    const unguarded = actionFunctions(path.join(actionDir, "auth.ts"))
      .filter((fn) => !fn.guarded)
      .map((fn) => fn.name)
      .sort();
    // loginAction prueft Passwort und Sperre selbst; cancelLoginAction loescht
    // nur die Session aus dem eigenen Cookie.
    const allowed = new Set(["cancelLoginAction", "loginAction"]);
    expect(unguarded.filter((name) => !allowed.has(name))).toEqual([]);
  });

  it("jede Seite im Panel ruft einen Guard auf oder erbt ihn vom Layout", () => {
    const panel = path.join(ROOT, "src/app/(panel)");
    // Das Layout ruft requireSession() auf; Seiten brauchen zusaetzlich ein Recht.
    expect(GUARD.test(readFileSync(path.join(panel, "layout.tsx"), "utf8"))).toBe(true);

    // Seiten, die jedem angemeldeten Account offenstehen.
    const OPEN_TO_ANY_SESSION = new Set(["profile/page.tsx"]);

    const missing = pages(panel)
      .map((p) => path.relative(panel, p).replaceAll("\\", "/"))
      .filter((rel) => !OPEN_TO_ANY_SESSION.has(rel))
      .filter((rel) => !GUARD.test(readFileSync(path.join(panel, rel), "utf8")));
    expect(missing).toEqual([]);
  });
});
