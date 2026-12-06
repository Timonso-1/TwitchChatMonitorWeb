"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Star } from "lucide-react";
import { toggleSavedViewAction } from "@/lib/actions/saved-views";
import { cn } from "@/lib/utils";

interface SavedViewsStarProps {
  /** Vorschlag fuer den Namen, meist der letzte Eintrag der Brotkrumen. */
  suggestedName: string;
  savedHrefs: readonly string[];
}

/**
 * Stern in der Kopfzeile: merkt die aktuelle Seite samt Filtern vor oder
 * entfernt sie wieder. Die Adresse stammt aus dem Browser, wird aber in der
 * Aktion erneut geprueft.
 */
function StarButton({ suggestedName, savedHrefs }: SavedViewsStarProps) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const href = search ? `${pathname}?${search}` : pathname;
  const saved = savedHrefs.includes(href);

  return (
    <form action={toggleSavedViewAction}>
      <input type="hidden" name="href" value={href} />
      <input type="hidden" name="name" value={suggestedName} />
      <button
        type="submit"
        aria-pressed={saved}
        title={saved ? "Aus „Meine Ansichten“ entfernen" : "Diese Ansicht merken"}
        className="flex size-9 items-center justify-center rounded-md text-[var(--color-muted-foreground)] transition-colors hover:bg-[var(--color-accent)] hover:text-[var(--color-foreground)]"
      >
        <Star className={cn("size-4", saved && "fill-[var(--color-warning)] text-[var(--color-warning)]")} />
        <span className="sr-only">{saved ? "Ansicht entfernen" : "Ansicht merken"}</span>
      </button>
    </form>
  );
}

export function SavedViewsStar(props: SavedViewsStarProps) {
  return (
    <Suspense fallback={null}>
      <StarButton {...props} />
    </Suspense>
  );
}
