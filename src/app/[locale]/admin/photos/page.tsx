import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { NateaLogo } from "@/components/NateaLogo";
import { AdminPhotoReview, type AdminPhotoLabels } from "@/components/AdminPhotoReview";
import { getAdminClient, loadPhotos } from "@/lib/photos";

type Props = { params: Promise<{ locale: string }> };

export const instant = false;

// Admins choose which uploaded photos are shown in the public gallery. Photos waiting for review come first.
export default async function AdminPhotosPage({ params }: Props) {
  const { locale } = await params;
  await connection();
  setRequestLocale(locale);
  const t = await getTranslations("Gallery.admin");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/${locale}/login`);
  const admin = getAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect(`/${locale}`);

  const photos = await loadPhotos(admin, { statuses: ["pending", "approved", "hidden"] });
  const eventIds = [...new Set(photos.map((photo) => photo.eventId))];
  const { data: events } = eventIds.length
    ? await admin.from("events").select("id, title, starts_at").in("id", eventIds).order("starts_at", { ascending: false })
    : { data: [] as { id: string; title: string; starts_at: string }[] };
  const order = { pending: 0, approved: 1, hidden: 2, uploading: 3 } as const;
  const pendingCount = photos.filter((photo) => photo.status === "pending").length;

  return (
    <main className="min-h-screen bg-bg2 py-10">
      <div className="container">
        <Link href="/" className="flex items-center gap-3"><NateaLogo /><span className="display text-xl font-extrabold tracking-tight">NATEA</span></Link>
        <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="display text-4xl font-extrabold">{t("title")}</h1>
            <p className="mt-2 text-muted">{t("description", { count: pendingCount })}</p>
          </div>
          <div className="flex gap-2">
            <Link href="/gallery" className="rounded-full border border-purple px-5 py-2.5 text-sm font-bold text-purple">{t("viewGallery")}</Link>
            <Link href="/admin/events" className="rounded-full border border-line bg-white px-5 py-2.5 text-sm font-bold">{t("backToAdmin")}</Link>
          </div>
        </div>
        {photos.length === 0 ? (
          <p className="mt-8 rounded-2xl border border-dashed border-line bg-card p-8 text-muted">{t("empty")}</p>
        ) : (
          <div className="mt-8 space-y-10">
            {(events ?? []).map((event) => (
              <section key={event.id}>
                <h2 className="display text-2xl font-extrabold">{event.title}</h2>
                <div className="mt-4">
                  <AdminPhotoReview
                    photos={photos
                      .filter((photo) => photo.eventId === event.id && photo.status !== "uploading")
                      .sort((a, b) => order[a.status] - order[b.status])
                      .map((photo) => ({ id: photo.id, url: photo.url, byName: photo.byName, status: photo.status as "pending" | "approved" | "hidden" }))}
                    labels={t.raw("review") as AdminPhotoLabels}
                  />
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
