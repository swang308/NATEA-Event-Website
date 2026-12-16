import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { PhotoGrid, type PhotoViewerLabels } from "@/components/PhotoGrid";
import { getAdminClient } from "@/lib/photos";
import { loadAlbums } from "@/lib/gallery";
import { TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ view?: string }> };

export const instant = false;

// The public gallery, like the iPhone Photos app:
// "Albums" shows one album per event (newest first); "All photos" shows every photo, grouped by event.
export default async function GalleryPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { view } = await searchParams;
  await connection();
  setRequestLocale(locale);
  const t = await getTranslations("Gallery");
  const albums = await loadAlbums(getAdminClient());
  const showAll = view === "all";
  const dateFormat = new Intl.DateTimeFormat(locale === "zh-TW" ? "zh-TW" : "en-CA", { timeZone: TIME_ZONE, dateStyle: "medium" });
  const tab = (active: boolean) => `flex-1 rounded-lg px-4 py-1.5 text-center text-sm font-bold transition ${active ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`;

  return (
    <main className="min-h-screen bg-bg2 py-10">
      <div className="container">
        <p className="text-xs font-bold uppercase tracking-widest text-teal-d">{t("eyebrow")}</p>
        <h1 className="display mt-2 text-4xl font-extrabold">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t("description")}</p>

        <div className="mt-6 flex w-full max-w-xs rounded-xl bg-line/70 p-1">
          <Link href="/gallery" className={tab(!showAll)} aria-current={!showAll ? "page" : undefined}>{t("tabAlbums")}</Link>
          <Link href={{ pathname: "/gallery", query: { view: "all" } }} className={tab(showAll)} aria-current={showAll ? "page" : undefined}>{t("tabAll")}</Link>
        </div>

        {albums.length === 0 ? (
          <p className="mt-10 rounded-2xl border border-dashed border-line bg-card p-10 text-center text-muted">{t("empty")}</p>
        ) : showAll ? (
          <div className="mt-8">
            <PhotoGrid
              groups={albums.map((album) => ({
                key: album.id,
                title: album.title,
                subtitle: dateFormat.format(new Date(album.startsAt)),
                href: `/gallery/${album.id}`,
                // The album cover comes first, so it is the big photo at the start of the mosaic.
                photos: [...(album.cover ? [album.cover] : []), ...album.photos.filter((photo) => photo.id !== album.cover?.id)].map((photo) => ({
                  id: photo.id,
                  thumbUrl: photo.thumbUrl,
                  url: photo.url,
                  byName: photo.byName,
                  caption: `${album.title} · ${dateFormat.format(new Date(album.startsAt))}`,
                })),
              }))}
              labels={t.raw("viewer") as PhotoViewerLabels}
              mosaic
            />
          </div>
        ) : (
          <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            {albums.map((album) => (
              <li key={album.id}>
                <Link href={`/gallery/${album.id}`} className="group block">
                  <div className="aspect-square overflow-hidden rounded-xl bg-line">
                    {album.cover?.thumbUrl && (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived private storage links
                      <img src={album.cover.thumbUrl} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.02]" />
                    )}
                  </div>
                  <p className="mt-2 truncate font-bold">{album.title}</p>
                  <p className="text-sm text-muted">{t("photoCount", { count: album.photos.length })} · {dateFormat.format(new Date(album.startsAt))}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
