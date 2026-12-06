"use client";

import { Check } from "lucide-react";
import { PASSWORD_RULES } from "@/lib/auth/password-policy";
import { cn } from "@/lib/utils";

interface PasswordRequirementsProps {
  /**
   * Aktuelle Eingabe. Fehlt sie, bleibt die Liste eine reine Aufzählung –
   * so lässt sich die Komponente auch dort einsetzen, wo kein Feld
   * mitgelesen wird.
   */
  value?: string;
}

export function PasswordRequirements({ value }: PasswordRequirementsProps) {
  return (
    <ul className="space-y-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-muted-foreground)]">
      {PASSWORD_RULES.map((rule) => {
        // Bei leerem Feld nichts abhaken: ein Haken an "Höchstens 128 Zeichen"
        // waere zwar formal richtig, wuerde aber Fortschritt vortaeuschen.
        const met = Boolean(value) && rule.test(value!);

        return (
          <li key={rule.id} className="flex items-center gap-2">
            {met ? (
              <Check className="size-3 shrink-0 text-[var(--color-success)]" aria-hidden />
            ) : (
              <span className="size-1 shrink-0 rounded-full bg-[var(--color-muted-foreground)]" aria-hidden />
            )}

            <span className={cn(met && "text-[var(--color-success)] line-through decoration-1")}>{rule.label}</span>

            {/* Für Screenreader, die den Haken nicht vorlesen. */}
            <span className="sr-only">{met ? "erfüllt" : "offen"}</span>
          </li>
        );
      })}
    </ul>
  );
}
