"use client";

import { useActionState, useState } from "react";
import { KeyRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { cancelLoginAction, verifyTwoFactorAction } from "@/lib/actions/auth";
import { IDLE_STATE } from "@/lib/actions/types";

interface TwoFactorFormProps {
  /** 0 = der Account will bei jeder Anmeldung gefragt werden. */
  trustDays: number;
}

export function TwoFactorForm({ trustDays }: TwoFactorFormProps) {
  const [state, formAction] = useActionState(verifyTwoFactorAction, IDLE_STATE);
  const [mode, setMode] = useState<"totp" | "recovery">("totp");
  // Vorausgewaehlt, weil der Nutzer die Regel bereits bewusst gesetzt hat.
  // Der Zustand liegt ausserhalb des Formulars, damit ihn der Moduswechsel
  // (key={mode}) nicht zuruecksetzt.
  const [trustDevice, setTrustDevice] = useState(true);

  const isRecovery = mode === "recovery";

  return (
    <div className="space-y-5">
      {state.status === "error" && state.message && (
        <Alert variant="destructive" role="alert">
          {state.message}
        </Alert>
      )}

      {/* key erzwingt Neuaufbau des Feldes beim Moduswechsel */}
      <form action={formAction} className="space-y-5" key={mode}>
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="trustDevice" value={trustDevice ? "1" : "0"} />

        <div className="space-y-1.5">
          <Label htmlFor="code">{isRecovery ? "Recovery-Code" : "Authenticator-Code"}</Label>
          <Input
            id="code"
            name="code"
            autoFocus
            autoComplete="one-time-code"
            inputMode={isRecovery ? "text" : "numeric"}
            placeholder={isRecovery ? "XXXX-XXXX-XXXX" : "123456"}
            maxLength={isRecovery ? 20 : 6}
            required
            className={isRecovery ? "font-mono tracking-widest" : "text-center font-mono text-lg tracking-[0.5em]"}
          />
          <p className="text-xs text-[var(--color-subtle)]">
            {isRecovery
              ? "Gib einen deiner Recovery-Codes ein."
              : "Sechsstelliger Code aus deiner Authenticator-App."}
          </p>
        </div>

        {trustDays > 0 && (
          <div className="flex items-start gap-2.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5">
            <Checkbox
              id="trust-device"
              checked={trustDevice}
              onCheckedChange={(checked) => setTrustDevice(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label htmlFor="trust-device" className="cursor-pointer font-medium">
                Diesem Gerät {trustDays} Tage vertrauen
              </Label>
              <p className="text-xs text-[var(--color-subtle)]">Nur auf privaten Geräten aktivieren.</p>
            </div>
          </div>
        )}

        <SubmitButton className="w-full" pendingLabel="Prüfen…">
          Bestätigen
        </SubmitButton>
      </form>

      <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-5 text-sm sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto justify-start p-0"
          onClick={() => setMode(isRecovery ? "totp" : "recovery")}
        >
          <KeyRound />
          {isRecovery ? "Authenticator-Code verwenden" : "Recovery-Code verwenden"}
        </Button>

        <form action={cancelLoginAction}>
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="h-auto p-0 text-[var(--color-muted-foreground)]"
          >
            Abbrechen
          </Button>
        </form>
      </div>
    </div>
  );
}
