import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { PhotoGrid, type PhotoViewerLabels } from "@/components/PhotoGrid";
import { getAdminClient } from "@/lib/photos";
import { loadAlbums } from "@/lib/gallery";
import { TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ locale: string; eventId: string }> };

export const instant = false;

// One event's album: a tight photo grid. Tapping a photo opens the full-screen viewer.
export default async function GalleryAlbumPage({ params }: Props) {
  const { locale, eventId } = await params;
  await connection();
  setRequestLocale(locale);
  const t = await getTranslations("Gallery");
  const [album] = await loadAlbums(getAdminClient(), eventId);
  const dateFormat = new Intl.DateTimeFormat(locale === "zh-TW" ? "zh-TW" : "en-CA", { timeZone: TIME_ZONE, dateStyle: "medium" });

  return (
    <main className="min-h-screen bg-bg2 py-10">
      <div className="container">
        <Link href="/gallery" className="text-sm font-bold text-purple">‹ {t("title")}</Link>
        {!album ? (
          <p className="mt-8 rounded-2xl border border-dashed border-line bg-card p-10 text-center text-muted">{t("albumEmpty")}</p>
        ) : (
          <>
            <h1 className="display mt-4 text-3xl font-extrabold">{album.title}</h1>
            <p className="mt-1 text-sm text-muted">
              {dateFormat.format(new Date(album.startsAt))} · {t("photoCount", { count: album.photos.length })} ·{" "}
              <Link href={`/events/${album.id}`} className="font-bold text-purple underline">{t("eventPage")}</Link>
            </p>
            <div className="mt-6">
              <PhotoGrid
                groups={[{
                  key: album.id,
                  // The album cover comes first, so it is the big photo at the start of the mosaic.
                  photos: [...(album.cover ? [album.cover] : []), ...album.photos.filter((photo) => photo.id !== album.cover?.id)].map((photo) => ({
                    id: photo.id,
                    thumbUrl: photo.thumbUrl,
                    url: photo.url,
                    byName: photo.byName,
                    caption: `${album.title} · ${dateFormat.format(new Date(album.startsAt))}`,
                  })),
                }]}
                labels={t.raw("viewer") as PhotoViewerLabels}
                mosaic
              />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
