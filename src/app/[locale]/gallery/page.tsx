import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { PhotoGrid } from "@/components/PhotoGrid";
import { getAdminClient, loadPhotos } from "@/lib/photos";
import { TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ locale: string }> };

export const instant = false;

// The public gallery: photos chosen by admins, grouped by event, newest event first.
export default async function GalleryPage({ params }: Props) {
  const { locale } = await params;
  await connection();
  setRequestLocale(locale);
  const t = await getTranslations("Gallery");
  const admin = getAdminClient();

  const photos = await loadPhotos(admin, { statuses: ["approved"] });
  const eventIds = [...new Set(photos.map((photo) => photo.eventId))];
  const { data: events } = eventIds.length
    ? await admin.from("events").select("id, title, starts_at").in("id", eventIds).eq("status", "published").order("starts_at", { ascending: false })
    : { data: [] as { id: string; title: string; starts_at: string }[] };
  const dateFormat = new Intl.DateTimeFormat(locale === "zh-TW" ? "zh-TW" : "en-CA", { timeZone: TIME_ZONE, dateStyle: "long" });

  return (
    <main className="min-h-screen bg-bg2 py-10">
      <div className="container">
        <p className="text-xs font-bold uppercase tracking-widest text-teal-d">{t("eyebrow")}</p>
        <h1 className="display mt-2 text-4xl font-extrabold">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t("description")}</p>
        {!events?.length ? (
          <p className="mt-10 rounded-2xl border border-dashed border-line bg-card p-10 text-center text-muted">{t("empty")}</p>
        ) : (
          <div className="mt-10 space-y-12">
            {events.map((event) => (
              <section key={event.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="display text-2xl font-extrabold">{event.title}</h2>
                  <Link href={`/events/${event.id}`} className="text-sm font-bold text-purple underline">{dateFormat.format(new Date(event.starts_at))}</Link>
                </div>
                <div className="mt-4">
                  <PhotoGrid photos={photos.filter((photo) => photo.eventId === event.id)} byLabel={t("by")} />
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
