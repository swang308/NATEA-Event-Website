"use client";

import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";

export type GalleryPhoto = {
  id: string;
  thumbUrl: string | null;
  url: string | null;
  byName: string | null;
  // Shown under the photo in the viewer, for example "Secret Santa · Dec 19, 2026"
  caption: string;
};
export type GalleryGroup = { key: string; title?: string; subtitle?: string; href?: string; photos: GalleryPhoto[] };
export type PhotoViewerLabels = { by: string; member: string; counter: string; close: string; previous: string; next: string; download: string; open: string };

// iPhone Photos style: a tight grid of small previews. Tapping one opens it full screen on the same page,
// where you swipe (or use the arrow keys) to see the next or previous photo. Esc or ✕ closes it.
// mosaic: like the iPhone "Days" view, some photos are big (the first photo, then every 7th, alternating left and right).
// The next or previous photo number, staying inside the list (null = viewer closed).
function stepIndex(value: number | null, step: number, total: number): number | null {
  return value === null ? value : Math.min(total - 1, Math.max(0, value + step));
}

// Used for "All photos" and the album pages. Events with fewer than 5 photos stay as an even grid, so there are no empty holes.
export function PhotoGrid({ groups, labels, mosaic = false }: { groups: GalleryGroup[]; labels: PhotoViewerLabels; mosaic?: boolean }) {
  const visibleGroups = groups.map((group) => ({ ...group, photos: group.photos.filter((photo) => photo.url) }));
  const all = visibleGroups.flatMap((group) => group.photos);
  const [index, setIndex] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const current = index === null ? null : all[index] ?? null;
  const total = all.length;

  // Step to the next or previous photo.
  const go = (step: number) => setIndex((value) => stepIndex(value, step, total));

  // While the viewer is open: keyboard (← → Esc), no page scrolling behind it, and the next photos load early.
  useEffect(() => {
    if (index === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIndex(null);
      else if (event.key === "ArrowRight") setIndex((value) => stepIndex(value, 1, total));
      else if (event.key === "ArrowLeft") setIndex((value) => stepIndex(value, -1, total));
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    for (const near of [index - 1, index + 1]) {
      const photo = all[near];
      if (photo?.url) {
        const image = new Image();
        image.src = photo.url;
      }
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [index, total, all]);

  function onTouchStart(event: React.TouchEvent) {
    const touch = event.touches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  }
  function onTouchEnd(event: React.TouchEvent) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) setIndex(null); // swipe down to close, like on iPhone
  }

  async function download() {
    if (!current?.url || index === null) return;
    try {
      const response = await fetch(current.url);
      const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `natea-photo-${index + 1}.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      window.open(current.url, "_blank", "noopener");
    }
  }

  // Where each group's photos start in the full list (so the viewer can swipe across all groups).
  const groupStarts = visibleGroups.map((_, i) => visibleGroups.slice(0, i).reduce((count, group) => count + group.photos.length, 0));

  return (
    <div className="space-y-8">
      {visibleGroups.map((group, groupIndex) => {
        const start = groupStarts[groupIndex];
        if (group.photos.length === 0) return null;
        const useMosaic = mosaic && group.photos.length >= 5;
        return (
          <section key={group.key}>
            {group.title && (
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="display text-xl font-extrabold">
                  {group.href ? <Link href={group.href} className="hover:text-purple">{group.title}</Link> : group.title}
                </h2>
                {group.subtitle && <p className="text-sm text-muted">{group.subtitle}</p>}
              </div>
            )}
            <ul className={useMosaic ? "grid grid-flow-dense grid-cols-3 gap-0.5 sm:grid-cols-4 lg:grid-cols-6" : "grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6"}>
              {group.photos.map((photo, i) => {
                const big = useMosaic && i % 7 === 0;
                const onRight = big && Math.floor(i / 7) % 2 === 1;
                return (
                <li key={photo.id} className={big ? (onRight ? "col-span-2 row-span-2 col-start-2 sm:col-start-3 lg:col-start-5" : "col-span-2 row-span-2") : undefined}>
                  <button
                    type="button"
                    onClick={() => setIndex(start + i)}
                    aria-label={labels.open}
                    className="group block aspect-square w-full overflow-hidden bg-line focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private storage links */}
                    <img
                      src={(big ? photo.url : photo.thumbUrl || photo.url)!}
                      alt={labels.by.replace("{name}", photo.byName ?? labels.member)}
                      loading="lazy"
                      className="h-full w-full object-cover transition group-hover:opacity-90"
                    />
                  </button>
                </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {current && index !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={labels.by.replace("{name}", current.byName ?? labels.member)}
          className="fixed inset-0 z-[100] flex flex-col bg-black text-white"
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <div className="flex items-center justify-between px-3 py-3 text-sm">
            <button ref={closeRef} type="button" onClick={() => setIndex(null)} aria-label={labels.close} className="grid h-11 w-11 place-items-center rounded-full text-2xl hover:bg-white/10">
              ✕
            </button>
            <span className="tabular-nums text-white/80">{labels.counter.replace("{current}", String(index + 1)).replace("{total}", String(total))}</span>
            <button type="button" onClick={download} aria-label={labels.download} title={labels.download} className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/10">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" />
              </svg>
            </button>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private storage links */}
            <img
              key={current.id}
              src={current.url!}
              alt={labels.by.replace("{name}", current.byName ?? labels.member)}
              draggable={false}
              className="max-h-full max-w-full select-none object-contain"
            />
            {index > 0 && (
              <button type="button" onClick={() => go(-1)} aria-label={labels.previous} className="absolute left-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-3xl hover:bg-white/20 sm:grid">
                ‹
              </button>
            )}
            {index < total - 1 && (
              <button type="button" onClick={() => go(1)} aria-label={labels.next} className="absolute right-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-3xl hover:bg-white/20 sm:grid">
                ›
              </button>
            )}
          </div>

          <div className="px-4 pb-6 pt-3">
            <p className="font-bold">{labels.by.replace("{name}", current.byName ?? labels.member)}</p>
            <p className="mt-0.5 text-sm text-white/70">{current.caption}</p>
          </div>
        </div>
      )}
    </div>
  );
}
