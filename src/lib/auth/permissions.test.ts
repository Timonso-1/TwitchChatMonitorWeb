import { describe, expect, it } from "vitest";
import { NAVIGATION } from "@/lib/navigation";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLES,
  PERMISSION_GROUPS,
  WILDCARD_PERMISSION,
  expandRequiredPermissions,
  hasAnyPermission,
  hasPermission,
  isValidPermission,
  type Permission,
} from "./permissions";

describe("Rechtekatalog", () => {
  it("enthaelt jedes Recht genau einmal", () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });

  it("verweist in `requires` nur auf bekannte Rechte", () => {
    const unknown = PERMISSION_GROUPS.flatMap((g) => g.permissions)
      .flatMap((p) => p.requires ?? [])
      .filter((required) => !isValidPermission(required));
    expect(unknown).toEqual([]);
  });

  it("erweitert Rechte um ihre Voraussetzungen", () => {
    const dependent = PERMISSION_GROUPS.flatMap((g) => g.permissions).find((p) => p.requires?.length);
    expect(dependent).toBeDefined();
    const expanded = expandRequiredPermissions([dependent!.value]);
    for (const required of dependent!.requires!) expect(expanded).toContain(required);
  });

  it("ignoriert unbekannte Rechte beim Erweitern", () => {
    expect(expandRequiredPermissions(["gibt.es.nicht"])).toEqual([]);
  });
});

describe("Standardrollen", () => {
  it("vergeben nur bekannte Rechte oder den Platzhalter", () => {
    for (const role of DEFAULT_ROLES) {
      const unknown = role.permissions.filter((p) => p !== WILDCARD_PERMISSION && !isValidPermission(p));
      expect({ role: role.key, unknown }).toEqual({ role: role.key, unknown: [] });
    }
  });

  it("haben eindeutige Schluessel und Prioritaeten", () => {
    expect(new Set(DEFAULT_ROLES.map((r) => r.key)).size).toBe(DEFAULT_ROLES.length);
    expect(new Set(DEFAULT_ROLES.map((r) => r.priority)).size).toBe(DEFAULT_ROLES.length);
  });

  it("schliessen bei jedem Recht auch dessen Voraussetzungen ein", () => {
    for (const role of DEFAULT_ROLES) {
      if (role.permissions.includes(WILDCARD_PERMISSION)) continue;
      const expanded = new Set(expandRequiredPermissions(role.permissions));
      const missing = [...expanded].filter((p) => !role.permissions.includes(p));
      expect({ role: role.key, missing }).toEqual({ role: role.key, missing: [] });
    }
  });
});

describe("Rechtepruefung", () => {
  it("Platzhalter deckt alles ab", () => {
    expect(hasPermission([WILDCARD_PERMISSION], ALL_PERMISSIONS[0]!)).toBe(true);
    expect(hasAnyPermission(new Set([WILDCARD_PERMISSION]), [ALL_PERMISSIONS[0]!])).toBe(true);
  });

  it("verlangt das konkrete Recht", () => {
    const [a, b] = ALL_PERMISSIONS as [Permission, Permission];
    expect(hasPermission([a], a)).toBe(true);
    expect(hasPermission([a], b)).toBe(false);
    expect(hasAnyPermission([a], [b, a])).toBe(true);
    expect(hasAnyPermission([], [a])).toBe(false);
  });
});

describe("Navigation", () => {
  const items = NAVIGATION.flatMap((section) => section.items);

  it("zeigt nur auf eindeutige Adressen", () => {
    const hrefs = items.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("verlangt nur bekannte Rechte", () => {
    expect(items.filter((i) => !isValidPermission(i.permission)).map((i) => i.href)).toEqual([]);
  });
});
