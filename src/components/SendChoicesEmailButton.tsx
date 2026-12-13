"use client";

import { useRouter } from "@/i18n/navigation";
import { useState } from "react";

// The organizer clicks this to email the choices form to people who have not answered yet.
export type SendChoicesLabels = {
  confirmFirst: string; confirmRemind: string; send: string; remind: string; sending: string;
  lastEmailed: string; sent: string; failed: string; error: string;
};

export function SendChoicesEmailButton({ eventId, count, lastSent, labels }: { eventId: string; count: number; lastSent: string | null; labels: SendChoicesLabels }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  async function send() {
    if (!confirm((lastSent ? labels.confirmRemind : labels.confirmFirst).replace("{count}", String(count)))) return;
    setBusy(true);
    setMessage("");
    const res = await fetch(`/api/events/${eventId}/choices/send`, { method: "POST" });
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
      <button type="button" onClick={send} disabled={busy} className="rounded-full bg-teal px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
        {busy ? labels.sending : lastSent ? labels.remind : labels.send}
      </button>
      {lastSent && <p className="mt-2 text-xs text-muted">{labels.lastEmailed.replace("{date}", lastSent)}</p>}
      {message && <p role="status" className={`mt-2 text-sm ${isError ? "text-red-600" : "text-green-700"}`}>{message}</p>}
    </div>
  );
}
