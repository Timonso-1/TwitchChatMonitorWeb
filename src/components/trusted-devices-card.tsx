"use client";

import { useActionState } from "react";
import { Laptop, ShieldOff } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { SessionDevice } from "@/components/session-device";
import {
  revokeAllTrustedDevicesAction,
  revokeTrustedDeviceAction,
  updateTrustPolicyAction,
} from "@/lib/actions/auth";
import { IDLE_STATE } from "@/lib/actions/types";
import { type TrustDays, trustDaysLabel } from "@/lib/auth/trust-policy";
import type { TrustedDeviceItem } from "@/lib/auth/trusted-devices";
import { formatIpAddress } from "@/lib/user-agent";
import { formatRelative } from "@/lib/utils";

interface TrustedDevicesCardProps {
  /** Aktuell gespeicherte Regel des Accounts. */
  trustDays: number;
  /** Vom Server berechnet - die Obergrenze steht in der Umgebung. */
  trustOptions: TrustDays[];
  devices: TrustedDeviceItem[];
}

export function TrustedDevicesCard({ trustDays, trustOptions, devices }: TrustedDevicesCardProps) {
  const [state, formAction] = useActionState(updateTrustPolicyAction, IDLE_STATE);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Laptop className="size-4 text-[var(--color-muted-foreground)]" />
          Vertraute Geräte
        </CardTitle>
        <CardDescription>
          An einem vertrauten Gerät genügt für die gewählte Dauer das Passwort. Auf fremden Rechnern wird
          weiterhin nach dem Code gefragt.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {state.status === "error" && state.message && <Alert variant="destructive">{state.message}</Alert>}
        {state.status === "success" && state.message && <Alert variant="success">{state.message}</Alert>}

        <form action={formAction} className="space-y-2">
          <Label htmlFor="trust-days">2FA-Abfrage</Label>
          <Select id="trust-days" name="trustDays" defaultValue={String(trustDays)}>
            {trustOptions.map((days) => (
              <option key={days} value={days}>
                {trustDaysLabel(days)}
              </option>
            ))}
          </Select>
          <SubmitButton size="sm" variant="outline" className="w-full" pendingLabel="Speichern…">
            Speichern
          </SubmitButton>
        </form>

        {devices.length === 0 ? (
          <p className="border-t border-[var(--color-border)] pt-4 text-sm text-[var(--color-muted-foreground)]">
            Kein Gerät gemerkt.
          </p>
        ) : (
          <div className="space-y-2 border-t border-[var(--color-border)] pt-4">
            {devices.map((device) => (
              <div
                key={device.id}
                className="flex items-center justify-between gap-3 rounded-md border border-[var(--color-border)] px-3 py-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <SessionDevice userAgent={device.userAgent} />
                    {device.isCurrent && (
                      <span className="text-xs text-[var(--color-subtle)]">dieses Gerät</span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {formatIpAddress(device.ipAddress)} · läuft {formatRelative(device.expiresAt)} ab
                  </p>
                </div>

                <form action={revokeTrustedDeviceAction}>
                  <input type="hidden" name="deviceId" value={device.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Entziehen
                  </Button>
                </form>
              </div>
            ))}

            <form action={revokeAllTrustedDevicesAction}>
              <Button type="submit" variant="outline" size="sm" className="w-full">
                <ShieldOff />
                Allen Geräten entziehen
              </Button>
            </form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
