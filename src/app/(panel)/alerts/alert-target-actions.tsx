"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Pencil, Send, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SubmitButton } from "@/components/ui/submit-button";
import { useActionToast } from "@/components/ui/toast";
import { AlertTargetDialog, type AlertTargetFormData } from "./alert-target-dialog";
import { deleteAlertTargetAction, testAlertTargetAction } from "@/lib/actions/alerts";
import { IDLE_STATE } from "@/lib/actions/types";

interface AlertTargetActionsProps {
  target: AlertTargetFormData;
  channels: Array<{ uuid: string; name: string }>;
}

export function AlertTargetActions({ target, channels }: AlertTargetActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const [testState, testAction] = useActionState(testAlertTargetAction, IDLE_STATE);
  const [deleteState, deleteFormAction] = useActionState(deleteAlertTargetAction, IDLE_STATE);

  const router = useRouter();

  // Der Testversand ist der eigentliche Zweck dieser Seite – sein Ergebnis
  // muss sichtbar werden, auch wenn es im Dropdown keinen Platz dafür gibt.
  useActionToast(testState, () => {
    setMenuOpen(false);
    router.refresh();
  });

  useActionToast(deleteState, () => {
    setDeleteOpen(false);
    router.refresh();
  });

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon">
            <MoreHorizontal />
            <span className="sr-only">Aktionen für {target.name}</span>
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>
            <Pencil />
            Bearbeiten
          </DropdownMenuItem>

          {/* Form muss aussen bleiben; onSelect preventDefault hält das Menü
              offen, sonst unmountet Radix die Form vor dem Server-Action-Submit. */}
          <form action={testAction} className="w-full">
            <input type="hidden" name="id" value={target.id} />
            <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
              <button type="submit" className="flex w-full items-center gap-2">
                <Send />
                Testmeldung schicken
              </button>
            </DropdownMenuItem>
          </form>

          <DropdownMenuSeparator />

          <DropdownMenuItem destructive onSelect={() => setDeleteOpen(true)}>
            <Trash2 />
            Entfernen
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertTargetDialog
        mode="edit"
        target={target}
        channels={channels}
        open={editOpen}
        onOpenChange={setEditOpen}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <form action={deleteFormAction} className="space-y-4">
            <input type="hidden" name="id" value={target.id} />

            <DialogHeader>
              <DialogTitle>Alarmziel entfernen</DialogTitle>
              <DialogDescription>
                „{target.name}“ bekommt danach keine Meldungen mehr. Das Zustellprotokoll bleibt erhalten.
              </DialogDescription>
            </DialogHeader>

            {deleteState.status === "error" && deleteState.message && (
              <Alert variant="destructive">{deleteState.message}</Alert>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDeleteOpen(false)}>
                Abbrechen
              </Button>
              <SubmitButton variant="destructive">Entfernen</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
