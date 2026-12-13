"use client";

import { useRouter } from "@/i18n/navigation";
import { useState } from "react";

// The organizer clicks this to email the choices form to people who have not answered yet.
export function SendChoicesEmailButton({ eventId, count, lastSent }: { eventId: string; count: number; lastSent: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  async function send() {
    const first = lastSent ? "Send a reminder email" : "Send the form email";
    if (!confirm(`${first} to ${count} ${count === 1 ? "person" : "people"} who haven't answered yet?`)) return;
    setBusy(true);
    setMessage("");
    const res = await fetch(`/api/events/${eventId}/choices/send`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setIsError(true);
      setMessage(data.error || "Could not send the emails.");
      return;
    }
    setIsError(data.failed > 0);
    setMessage(`Sent ${data.sent} ${data.sent === 1 ? "email" : "emails"}${data.failed > 0 ? `, ${data.failed} failed. Try again in a moment.` : "."}`);
    router.refresh();
  }

  return (
    <div>
      <button type="button" onClick={send} disabled={busy} className="rounded-full bg-teal px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
        {busy ? "Sending…" : lastSent ? "Send reminder email" : "Send form email"}
      </button>
      {lastSent && <p className="mt-2 text-xs text-muted">Last emailed: {lastSent}</p>}
      {message && <p role="status" className={`mt-2 text-sm ${isError ? "text-red-600" : "text-green-700"}`}>{message}</p>}
    </div>
  );
}
