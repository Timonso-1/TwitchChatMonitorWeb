import { Ban, Eye, ShieldCheck, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { sortViewerFlags, viewerFlagDefinition } from "@/lib/viewer-flags";

const ICON_MAP: Record<string, LucideIcon> = { Eye, ShieldCheck, Ban };

interface ViewerFlagBadgesProps {
  flags: readonly string[];
  /** Ohne Beschriftung – für enge Listenzeilen. */
  iconOnly?: boolean;
}

/**
 * Markierungen eines Zuschauers als Abzeichen.
 *
 * Liegt als eigene Komponente vor, weil die Markierungen an vier Stellen
 * auftauchen: Zuschauerliste, Zuschauerprofil, Risiko- und Spam-Ranking.
 */
export function ViewerFlagBadges({ flags, iconOnly }: ViewerFlagBadgesProps) {
  if (flags.length === 0) return null;

  return (
    <>
      {sortViewerFlags(flags).map((flag) => {
        const definition = viewerFlagDefinition(flag);
        // Unbekannte Werte können aus einer älteren Version stammen –
        // lieber roh anzeigen als verschlucken.
        if (!definition) {
          return (
            <Badge key={flag} variant="muted">
              {flag}
            </Badge>
          );
        }

        const Icon = ICON_MAP[definition.icon];

        return (
          <Badge key={flag} variant={definition.badge} title={definition.description}>
            {Icon && <Icon className="mr-1 inline size-3" />}
            {iconOnly ? "" : definition.label}
          </Badge>
        );
      })}
    </>
  );
}
