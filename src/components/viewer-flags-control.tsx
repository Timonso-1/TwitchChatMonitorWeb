"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Eye, ShieldCheck, Tag, X, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActionToast } from "@/components/ui/toast";
import { removeViewerFlagAction, setViewerFlagAction } from "@/lib/actions/viewer-flags";
import { IDLE_STATE } from "@/lib/actions/types";
import { VIEWER_FLAGS, sortViewerFlags, viewerFlagDefinition } from "@/lib/viewer-flags";

const ICON_MAP: Record<string, LucideIcon> = { Eye, ShieldCheck, Ban };

export interface ViewerFlagState {
  id: number;
  flag: string;
  note: string | null;
  createdByName: string | null;
}

interface ViewerFlagsControlProps {
  viewerUserId: string;
  flags: ViewerFlagState[];
  canManage: boolean;
}

/**
 * Markierungen setzen und entfernen.
 *
 * Ohne Schreibrecht bleibt die Anzeige rein lesend – die Abzeichen sollen auch
 * dann sichtbar sein, weil sie erklären, warum ein Zuschauer in Listen
 * hervorgehoben ist.
 */
export function ViewerFlagsControl({ viewerUserId, flags, canManage }: ViewerFlagsControlProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const [setState, setFlagAction] = useActionState(setViewerFlagAction, IDLE_STATE);
  const [removeState, removeFlagAction] = useActionState(removeViewerFlagAction, IDLE_STATE);

  const router = useRouter();

  useActionToast(setState, () => {
    setMenuOpen(false);
    router.refresh();
  });

  useActionToast(removeState, () => {
    router.refresh();
  });

  const byFlag = new Map(flags.map((entry) => [entry.flag, entry]));
  const sorted = sortViewerFlags(flags.map((entry) => entry.flag));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {sorted.map((flag) => {
        const entry = byFlag.get(flag)!;
        const definition = viewerFlagDefinition(flag);
        const Icon = definition ? ICON_MAP[definition.icon] : undefined;

        const badge = (
          <Badge
            variant={definition?.badge ?? "muted"}
            title={entry.createdByName ? `Gesetzt von ${entry.createdByName}` : undefined}
          >
            {Icon && <Icon className="mr-1 inline size-3" />}
            {definition?.label ?? flag}
            {entry.note && <span className="ml-1 opacity-70">· {entry.note}</span>}
          </Badge>
        );

        if (!canManage) return <span key={flag}>{badge}</span>;

        return (
          <span key={flag} className="inline-flex items-center">
            {badge}
            <form action={removeFlagAction} className="inline">
              <input type="hidden" name="id" value={entry.id} />
              <button
                type="submit"
                aria-label={`Markierung ${definition?.label ?? flag} entfernen`}
                className="ml-0.5 rounded p-0.5 text-[var(--color-subtle)] transition-colors hover:text-[var(--color-destructive)]"
              >
                <X className="size-3" />
              </button>
            </form>
          </span>
        );
      })}

      {canManage && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs">
              <Tag className="size-3" />
              Markieren
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Markierung setzen</DropdownMenuLabel>
            <DropdownMenuSeparator />

            {VIEWER_FLAGS.map((definition) => {
              const Icon = ICON_MAP[definition.icon];
              const alreadySet = byFlag.has(definition.value);

              return (
                // Form muss aussen bleiben; onSelect preventDefault hält das Menü
                // offen, sonst unmountet Radix die Form vor dem Submit.
                <form key={definition.value} action={setFlagAction} className="w-full">
                  <input type="hidden" name="viewerUserId" value={viewerUserId} />
                  <input type="hidden" name="flag" value={definition.value} />

                  <DropdownMenuItem asChild disabled={alreadySet} onSelect={(event) => event.preventDefault()}>
                    <button type="submit" disabled={alreadySet} className="flex w-full items-start gap-2 text-left">
                      {Icon && <Icon className="mt-0.5 size-4 shrink-0" />}
                      <span className="min-w-0">
                        <span className="block text-sm">{definition.label}</span>
                        <span className="block text-xs text-[var(--color-subtle)]">{definition.description}</span>
                      </span>
                    </button>
                  </DropdownMenuItem>
                </form>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
