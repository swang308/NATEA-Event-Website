"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

export type RemindUnpaidLabels = {
  button: string; sending: string; confirm: string; sent: string; failed: string; error: string; lastSent: string;
};

// The organizer clicks this to email everyone who RSVP'd but has not paid yet.
export function RemindUnpaidButton({ eventId, count, lastSent, labels }: { eventId: string; count: number; lastSent: string | null; labels: RemindUnpaidLabels }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  async function send() {
    if (!confirm(labels.confirm.replace("{count}", String(count)))) return;
    setBusy(true);
    setMessage("");
    const res = await fetch(`/api/events/${eventId}/payments/remind`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setIsError(true);
      setMessage(data.error || labels.error);
      return;
    }
    setIsError(data.failed > 0);
    setMessage(`${labels.sent.replace("{count}", String(data.sent))}${data.failed > 0 ? ` ${labels.failed.replace("{failed}", String(data.failed))}` : ""}`);
    router.refresh();
  }

  return (
    <div>
      <button type="button" onClick={send} disabled={busy} className="rounded-full bg-teal px-5 py-2 text-sm font-bold text-white disabled:opacity-50">
        {busy ? labels.sending : labels.button.replace("{count}", String(count))}
      </button>
      {lastSent && <p className="mt-2 text-xs text-muted">{labels.lastSent.replace("{date}", lastSent)}</p>}
      {message && <p role="status" className={`mt-2 text-sm ${isError ? "text-red-600" : "text-green-700"}`}>{message}</p>}
    </div>
  );
}
