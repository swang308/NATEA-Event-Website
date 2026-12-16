"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";
import { PHOTO_BUCKET, PHOTO_MAX_SIDE, PHOTO_THUMB_SIDE } from "@/lib/rules";

type MyPhoto = { id: string; url: string | null; thumbUrl?: string | null; status: "uploading" | "pending" | "approved" | "hidden" };

export type PhotoUploaderLabels = {
  title: string; intro: string; remaining: string; choose: string; uploading: string; done: string;
  limitReached: string; tooMany: string; readError: string; error: string; closesOn: string;
  statusPending: string; statusApproved: string; statusHidden: string; statusUploading: string; delete: string; confirmDelete: string;
  closedOn: string;
};

// Draws the photo at a smaller size and turns it into a JPEG.
async function resize(bitmap: ImageBitmap, maxSide: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("no blob");
  return blob;
}

// Makes two copies in the browser, so uploads are fast: the photo (longest side 2000 px)
// and a small preview (480 px) that the gallery grid uses.
async function makeVersions(file: File): Promise<{ full: Blob; thumb: Blob }> {
  const bitmap = await createImageBitmap(file);
  try {
    return { full: await resize(bitmap, PHOTO_MAX_SIDE, 0.85), thumb: await resize(bitmap, PHOTO_THUMB_SIDE, 0.8) };
  } finally {
    bitmap.close();
  }
}

// For attendees after an event: upload up to 10 photos, see their status, and delete their own.
// After uploads close (30 days after the event), people still see their photos and can delete them.
export function PhotoUploader({ eventId, myPhotos, limit, closesOn, closed = false, labels }: { eventId: string; myPhotos: MyPhoto[]; limit: number; closesOn: string; closed?: boolean; labels: PhotoUploaderLabels }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const remaining = Math.max(0, limit - myPhotos.length);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setMessage("");
    const list = Array.from(files);
    if (list.length > remaining) { setIsError(true); setMessage(labels.tooMany.replace("{count}", String(remaining))); return; }

    setBusy(true);
    const supabase = createClient();
    let uploaded = 0;
    for (let i = 0; i < list.length; i += 1) {
      setIsError(false);
      setMessage(labels.uploading.replace("{done}", String(i + 1)).replace("{total}", String(list.length)));
      let versions: { full: Blob; thumb: Blob };
      try {
        versions = await makeVersions(list[i]);
      } catch {
        setIsError(true);
        setMessage(labels.readError.replace("{name}", list[i].name));
        continue;
      }
      const start = await fetch(`/api/events/${eventId}/photos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: "image/jpeg", size: versions.full.size }),
      });
      const ticket = await start.json().catch(() => ({}));
      if (!start.ok) { setIsError(true); setMessage(ticket.error || labels.error); break; }
      const { error } = await supabase.storage.from(PHOTO_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, versions.full, { contentType: "image/jpeg" });
      if (error) { setIsError(true); setMessage(labels.error); break; }
      // The small preview is a bonus: if it fails, the gallery simply uses the full photo.
      if (ticket.thumbPath && ticket.thumbToken) {
        await supabase.storage.from(PHOTO_BUCKET).uploadToSignedUrl(ticket.thumbPath, ticket.thumbToken, versions.thumb, { contentType: "image/jpeg" });
      }
      const finish = await fetch(`/api/photos/${ticket.photoId}/complete`, { method: "POST" });
      if (!finish.ok) { setIsError(true); setMessage(labels.error); break; }
      uploaded += 1;
    }
    setBusy(false);
    if (uploaded > 0) {
      setIsError(false);
      setMessage(labels.done.replace("{count}", String(uploaded)));
      router.refresh();
    }
  }

  async function remove(photoId: string) {
    if (!confirm(labels.confirmDelete)) return;
    const res = await fetch(`/api/photos/${photoId}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else { setIsError(true); setMessage(labels.error); }
  }

  const statusText = (status: MyPhoto["status"]) =>
    status === "approved" ? labels.statusApproved : status === "hidden" ? labels.statusHidden : status === "uploading" ? labels.statusUploading : labels.statusPending;

  return (
    <div className="rounded-2xl border border-line bg-bg2 p-5">
      <h3 className="display text-xl font-extrabold">{labels.title}</h3>
      <p className="mt-1 text-sm text-muted">{labels.intro}</p>
      <p className="mt-1 text-xs text-muted">{(closed ? labels.closedOn : labels.closesOn).replace("{date}", closesOn)}</p>

      {closed ? null : remaining > 0 ? (
        <div className="mt-4 space-y-3">
          <label className={`inline-flex cursor-pointer rounded-full px-5 py-2.5 text-sm font-bold text-white ${busy ? "bg-teal/50" : "bg-teal hover:bg-teal-d"}`}>
            {labels.choose}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple disabled={busy} className="sr-only" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
          </label>
          <p className="text-xs text-muted">{labels.remaining.replace("{count}", String(remaining)).replace("{limit}", String(limit))}</p>
        </div>
      ) : (
        <p className="mt-4 text-sm font-bold text-muted">{labels.limitReached.replace("{limit}", String(limit))}</p>
      )}
      {message && <p role="status" className={`mt-3 text-sm ${isError ? "text-red-600" : "text-green-700"}`}>{message}</p>}

      {myPhotos.length > 0 && (
        <ul className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-5">
          {myPhotos.map((photo) => (
            <li key={photo.id} className="overflow-hidden rounded-xl border border-line bg-white">
              {photo.thumbUrl || photo.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived private storage links
                <img src={(photo.thumbUrl || photo.url)!} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              ) : (
                <div className="aspect-square w-full bg-line" />
              )}
              <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                <span className="truncate text-[11px] text-muted">{statusText(photo.status)}</span>
                <button type="button" onClick={() => remove(photo.id)} className="text-[11px] font-bold text-red-600 underline">{labels.delete}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
