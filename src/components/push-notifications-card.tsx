"use client";

import { useEffect, useState, useTransition } from "react";
import { BellRing } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { sendTestPushAction, subscribePushAction, unsubscribePushAction } from "@/lib/actions/push";
import type { ActionState } from "@/lib/actions/types";

interface PushNotificationsCardProps {
  /** Oeffentlicher VAPID-Schluessel; `null`, wenn der Server Web Push nicht eingerichtet hat. */
  vapidPublicKey: string | null;
}

/** Der Browser erwartet den Schluessel als Bytefolge, nicht als base64url-Text. */
function toKeyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), "=");
  const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

type Support = "checking" | "unsupported" | "denied" | "ready";

/**
 * Schaltet Browser-Benachrichtigungen fuer kritische Wortfilter-Treffer ein
 * oder aus. Der Zustand gilt je Browser: Ob dieser Browser angemeldet ist,
 * weiss nur er selbst (`pushManager.getSubscription`).
 */
export function PushNotificationsCard({ vapidPublicKey }: PushNotificationsCardProps) {
  const [support, setSupport] = useState<Support>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [result, setResult] = useState<ActionState | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setSupport("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setSupport("denied");
      return;
    }

    setSupport("ready");
    void navigator.serviceWorker
      .getRegistration("/sw.js")
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setSubscribed(Boolean(subscription)))
      .catch(() => setSubscribed(false));
  }, []);

  function enable() {
    if (!vapidPublicKey) return;

    startTransition(async () => {
      try {
        if ((await Notification.requestPermission()) !== "granted") {
          setSupport("denied");
          return;
        }

        const registration = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;

        const subscription =
          (await registration.pushManager.getSubscription()) ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: toKeyBytes(vapidPublicKey),
          }));

        const response = await subscribePushAction(JSON.stringify(subscription.toJSON()));
        setResult(response);
        if (response.status === "success") setSubscribed(true);
        else await subscription.unsubscribe();
      } catch {
        setResult({ status: "error", message: "Die Benachrichtigungen konnten nicht eingerichtet werden." });
      }
    });
  }

  function disable() {
    startTransition(async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration("/sw.js");
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
          await unsubscribePushAction(subscription.endpoint);
          await subscription.unsubscribe();
        }
        setSubscribed(false);
        setResult({ status: "success", message: "Benachrichtigungen sind aus." });
      } catch {
        setResult({ status: "error", message: "Die Benachrichtigungen konnten nicht beendet werden." });
      }
    });
  }

  function sendTest() {
    startTransition(async () => setResult(await sendTestPushAction()));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4 text-[var(--color-muted-foreground)]" />
          Browser-Benachrichtigungen
        </CardTitle>
        <CardDescription>
          Meldet kritische Wortfilter-Treffer in diesem Browser, auch wenn das Panel nicht geöffnet ist. Die
          Nachricht selbst steht nicht in der Meldung.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {!vapidPublicKey ? (
          <Alert variant="info">Auf diesem Server ist Web Push nicht eingerichtet (VAPID-Schlüssel fehlen).</Alert>
        ) : support === "unsupported" ? (
          <Alert variant="info">Dieser Browser unterstützt keine Benachrichtigungen.</Alert>
        ) : support === "denied" ? (
          <Alert variant="warning">
            Benachrichtigungen sind für diese Seite blockiert. Erlaube sie in den Einstellungen des Browsers.
          </Alert>
        ) : (
          <div className="flex flex-wrap gap-2">
            {subscribed ? (
              <>
                <Button variant="outline" size="sm" onClick={sendTest} disabled={pending}>
                  Testmeldung senden
                </Button>
                <Button variant="ghost" size="sm" onClick={disable} disabled={pending}>
                  Ausschalten
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={enable} disabled={pending || support === "checking"}>
                In diesem Browser einschalten
              </Button>
            )}
          </div>
        )}

        {result?.message && (
          <p
            role="status"
            className={result.status === "error" ? "text-sm text-[var(--color-destructive)]" : "text-sm text-[var(--color-muted-foreground)]"}
          >
            {result.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
