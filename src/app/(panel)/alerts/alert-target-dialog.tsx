"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Switch } from "@/components/ui/switch";
import { createAlertTargetAction, updateAlertTargetAction } from "@/lib/actions/alerts";
import { IDLE_STATE } from "@/lib/actions/types";
import { ALERT_KINDS } from "@/lib/alert-targets";
import { TERM_SEVERITIES } from "@/lib/watchlist";

export interface AlertTargetFormData {
  id: number;
  name: string;
  kind: string;
  url: string;
  minSeverity: string;
  channelUuid: string | null;
  active: boolean;
}

interface AlertTargetDialogProps {
  mode: "create" | "edit";
  target?: AlertTargetFormData;
  channels: Array<{ uuid: string; name: string }>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function AlertTargetDialog({ mode, target, channels, open, onOpenChange }: AlertTargetDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;

  const setOpen = (next: boolean) => {
    if (isControlled) onOpenChange?.(next);
    else setInternalOpen(next);
  };

  const [state, formAction] = useActionState(
    mode === "create" ? createAlertTargetAction : updateAlertTargetAction,
    IDLE_STATE,
  );

  const router = useRouter();

  // Schliessen erst nach erfolgreicher Antwort: Ein Validierungsfehler soll
  // im Formular stehen bleiben, nicht mit dem Dialog verschwinden.
  useEffect(() => {
    if (state.status === "success") {
      setOpen(false);
      router.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const content = (
    <DialogContent className="sm:max-w-lg">
      <form action={formAction} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Alarmziel anlegen" : "Alarmziel bearbeiten"}</DialogTitle>
          <DialogDescription>
            Treffer des Wortfilters werden an diese Adresse gemeldet — unabhängig davon, ob das Panel offen ist.
          </DialogDescription>
        </DialogHeader>

        {mode === "edit" && target && <input type="hidden" name="id" value={target.id} />}

        {state.status === "error" && state.message && <Alert variant="destructive">{state.message}</Alert>}

        <div className="space-y-1.5">
          <Label htmlFor="alert-name">Name</Label>
          <Input
            id="alert-name"
            name="name"
            defaultValue={target?.name}
            placeholder="z. B. Mod-Kanal auf Discord"
            required
          />
          {state.fieldErrors?.name && (
            <p className="text-xs text-[var(--color-destructive)]">{state.fieldErrors.name[0]}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="alert-kind">Art</Label>
          <Select id="alert-kind" name="kind" defaultValue={target?.kind ?? "discord"}>
            {ALERT_KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label} — {kind.hint}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="alert-url">Adresse</Label>
          <Input
            id="alert-url"
            name="url"
            type="url"
            defaultValue={target?.url}
            placeholder="https://discord.com/api/webhooks/…"
            required
          />
          <p className="text-xs text-[var(--color-subtle)]">
            Nur HTTPS. Die Adresse enthält bei Discord das Zugriffstoken und taucht deshalb nicht im Audit-Log auf.
          </p>
          {state.fieldErrors?.url && (
            <p className="text-xs text-[var(--color-destructive)]">{state.fieldErrors.url[0]}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="alert-severity">Meldet ab Stufe</Label>
            <Select id="alert-severity" name="minSeverity" defaultValue={target?.minSeverity ?? "critical"}>
              {TERM_SEVERITIES.map((severity) => (
                <option key={severity.value} value={severity.value}>
                  {severity.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="alert-channel">Channel</Label>
            <Select id="alert-channel" name="channelUuid" defaultValue={target?.channelUuid ?? ""}>
              <option value="">Alle Channels</option>
              {channels.map((channel) => (
                <option key={channel.uuid} value={channel.uuid}>
                  {channel.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-md border border-[var(--color-border)] px-3 py-2.5">
          <div>
            <p className="text-sm font-medium">Aktiv</p>
            <p className="text-xs text-[var(--color-subtle)]">Inaktive Ziele bekommen keine Meldungen.</p>
          </div>
          <Switch name="active" defaultChecked={target?.active ?? true} />
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Abbrechen
          </Button>
          <SubmitButton>{mode === "create" ? "Anlegen" : "Speichern"}</SubmitButton>
        </DialogFooter>
      </form>
    </DialogContent>
  );

  if (isControlled) {
    return (
      <Dialog open={isOpen} onOpenChange={setOpen}>
        {content}
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus />
          Ziel anlegen
        </Button>
      </DialogTrigger>
      {content}
    </Dialog>
  );
}
