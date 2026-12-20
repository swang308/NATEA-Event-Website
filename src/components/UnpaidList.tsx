"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { formatCad } from "@/lib/format";

export type UnpaidPerson = { rsvpId: string; name: string; email: string; amount: number; rsvpDate: string | null };
export type UnpaidListLabels = {
  title: string; hint: string; overdue: string; rsvpOn: string; remove: string; removing: string;
  confirmRemove: string; removed: string; promoted: string; error: string;
};

// The organizer's list of people who RSVP'd but haven't paid, with a Remove button for each.
export function UnpaidList({ eventId, people, overdue, labels }: { eventId: string; people: UnpaidPerson[]; overdue: boolean; labels: UnpaidListLabels }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  async function remove(person: UnpaidPerson) {
    if (!confirm(labels.confirmRemove.replace("{name}", person.name))) return;
    setBusyId(person.rsvpId);
    setMessage("");
    const res = await fetch(`/api/events/${eventId}/rsvps/remove`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rsvpId: person.rsvpId }),
    });
    const data = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok) {
      setIsError(true);
      setMessage(data.error || labels.error);
      return;
    }
    setIsError(false);
    setMessage(`${labels.removed.replace("{name}", person.name)}${data.promoted > 0 ? ` ${labels.promoted.replace("{count}", String(data.promoted))}` : ""}`);
    router.refresh();
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-ink">{labels.title.replace("{count}", String(people.length))}</p>
        {overdue && <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700">{labels.overdue}</span>}
      </div>
      <p className="mt-1 text-xs text-muted">{labels.hint}</p>
      <ul className="mt-3 divide-y divide-line">
        {people.map((person) => (
          <li key={person.rsvpId} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-bold">{person.name}</p>
              <p className="text-xs text-muted">
                {person.email} · {formatCad(person.amount)}{person.rsvpDate ? ` · ${labels.rsvpOn.replace("{date}", person.rsvpDate)}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => remove(person)}
              disabled={busyId !== null}
              className="rounded-full border border-red-300 bg-white px-4 py-1.5 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              {busyId === person.rsvpId ? labels.removing : labels.remove}
            </button>
          </li>
        ))}
      </ul>
      {message && <p role="status" className={`mt-2 text-sm ${isError ? "text-red-600" : "text-green-700"}`}>{message}</p>}
    </div>
  );
}
