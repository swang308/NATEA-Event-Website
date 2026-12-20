"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

type ReviewPhoto = { id: string; url: string | null; thumbUrl: string | null; byName: string | null; status: "pending" | "approved" | "hidden" };
export type AdminPhotoLabels = { member: string; show: string; hide: string; delete: string; confirmDelete: string; by: string; error: string; statusPending: string; statusApproved: string; statusHidden: string; setCover: string; cover: string };

// Admins choose which photos appear in the public gallery.
// The album cover is the photo an admin chose, or else the first photo in the gallery.
export function AdminPhotoReview({ photos, coverId, labels }: { photos: ReviewPhoto[]; coverId: string | null; labels: AdminPhotoLabels }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function act(photoId: string, action: "approved" | "hidden" | "delete" | "cover") {
    if (action === "delete" && !confirm(labels.confirmDelete)) return;
    setBusyId(photoId);
    setError("");
    const res = action === "cover"
      ? await fetch(`/api/photos/${photoId}/cover`, { method: "POST" })
      : await fetch(`/api/photos/${photoId}`, action === "delete"
        ? { method: "DELETE" }
        : { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: action }) });
    setBusyId(null);
    if (!res.ok) { const data = await res.json().catch(() => ({})); setError(data.error || labels.error); return; }
    router.refresh();
  }

  const approved = photos.filter((photo) => photo.status === "approved");
  const effectiveCover = approved.find((photo) => photo.id === coverId)?.id ?? approved[0]?.id ?? null;

  const badge = (status: ReviewPhoto["status"]) =>
    status === "approved" ? ["bg-green-50 text-green-800", labels.statusApproved] : status === "hidden" ? ["bg-chip text-muted", labels.statusHidden] : ["bg-amber-50 text-amber-900", labels.statusPending];

  return (
    <div>
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {photos.map((photo) => {
          const [tone, text] = badge(photo.status);
          return (
            <li key={photo.id} className="overflow-hidden rounded-xl border border-line bg-card">
              {photo.url ? (
                <a href={photo.url} target="_blank" rel="noreferrer" className="relative block">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private storage links */}
                  <img src={(photo.thumbUrl || photo.url)!} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                  {photo.id === effectiveCover && <span className="absolute left-2 top-2 rounded-full bg-purple px-2 py-0.5 text-[11px] font-bold text-white">{labels.cover}</span>}
                </a>
              ) : <div className="aspect-square w-full bg-line" />}
              <div className="space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted">{labels.by.replace("{name}", photo.byName ?? labels.member)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>{text}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {photo.status !== "approved" && (
                    <button type="button" disabled={busyId === photo.id} onClick={() => act(photo.id, "approved")} className="rounded-full bg-teal px-3 py-1 text-xs font-bold text-white disabled:opacity-50">{labels.show}</button>
                  )}
                  {photo.status !== "hidden" && (
                    <button type="button" disabled={busyId === photo.id} onClick={() => act(photo.id, "hidden")} className="rounded-full border border-line px-3 py-1 text-xs font-bold disabled:opacity-50">{labels.hide}</button>
                  )}
                  {photo.status === "approved" && photo.id !== effectiveCover && (
                    <button type="button" disabled={busyId === photo.id} onClick={() => act(photo.id, "cover")} className="rounded-full border border-purple px-3 py-1 text-xs font-bold text-purple disabled:opacity-50">{labels.setCover}</button>
                  )}
                  <button type="button" disabled={busyId === photo.id} onClick={() => act(photo.id, "delete")} className="text-xs font-bold text-red-600 underline disabled:opacity-50">{labels.delete}</button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
