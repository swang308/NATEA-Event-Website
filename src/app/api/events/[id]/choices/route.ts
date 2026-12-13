import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { getEventChoices } from "@/lib/choices";

type Props = { params: Promise<{ id: string }> };

type OptionInput = { id?: unknown; label?: unknown };
type CategoryInput = { id?: unknown; name?: unknown; allowMultiple?: unknown; options?: unknown };

const MAX_CATEGORIES = 20;
const MAX_OPTIONS = 50;

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createSupabaseClient(url, serviceKey);
}

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// PUT — the organizer (or an accepted co-host, or an admin) saves the whole choices setup:
// the list of categories, each with its options, plus the cutoff date.
export async function PUT(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Not signed in", 401);

  const body = (await request.json().catch(() => null)) as { categories?: CategoryInput[]; cutoffAt?: unknown } | null;
  if (!body || !Array.isArray(body.categories)) return fail("Missing categories.");

  const admin = getAdminClient();
  const { data: event } = await admin.from("events").select("id").eq("id", eventId).maybeSingle();
  if (!event) return fail("Event not found", 404);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, eventId, user.id));
  if (!allowed) return fail("Only the organizer or a co-host can change this.", 403);

  // 1. Check and clean what we received.
  const cleaned: { id?: string; name: string; allowMultiple: boolean; options: { id?: string; label: string }[] }[] = [];
  for (const category of body.categories) {
    const name = typeof category.name === "string" ? category.name.trim() : "";
    const rawOptions = Array.isArray(category.options) ? (category.options as OptionInput[]) : [];
    const options: { id?: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const option of rawOptions) {
      const label = typeof option.label === "string" ? option.label.trim() : "";
      if (!label) continue; // empty rows are ignored
      if (label.length > 100) return fail("Each option can be up to 100 characters.");
      if (seen.has(label.toLowerCase())) return fail(`"${name || "A category"}" has "${label}" twice.`);
      seen.add(label.toLowerCase());
      options.push({ id: typeof option.id === "string" ? option.id : undefined, label });
    }
    if (!name && options.length === 0) continue; // an empty category row is ignored
    if (!name || name.length > 100) return fail("Every category needs a name (up to 100 characters).");
    if (options.length === 0) return fail(`"${name}" needs at least one option.`);
    if (options.length > MAX_OPTIONS) return fail(`"${name}" can have up to ${MAX_OPTIONS} options.`);
    cleaned.push({ id: typeof category.id === "string" ? category.id : undefined, name, allowMultiple: category.allowMultiple === true, options });
  }
  if (cleaned.length > MAX_CATEGORIES) return fail(`You can have up to ${MAX_CATEGORIES} categories.`);

  let cutoffAt: string | null = null;
  if (typeof body.cutoffAt === "string" && body.cutoffAt) {
    const date = new Date(body.cutoffAt);
    if (Number.isNaN(date.getTime())) return fail("The cutoff date is not valid.");
    cutoffAt = date.toISOString();
  }

  // 2. Make sure every id we were given really belongs to this event.
  const { data: existingCategories } = await admin.from("event_choice_categories").select("id").eq("event_id", eventId);
  const existingCategoryIds = new Set((existingCategories ?? []).map((category) => category.id));
  const { data: existingOptions } = existingCategoryIds.size
    ? await admin.from("event_choice_options").select("id, category_id").in("category_id", [...existingCategoryIds])
    : { data: [] as { id: string; category_id: string }[] };
  const optionOwner = new Map((existingOptions ?? []).map((option) => [option.id, option.category_id]));
  for (const category of cleaned) {
    if (category.id && !existingCategoryIds.has(category.id)) return fail("This list is out of date. Please reload the page.");
    for (const option of category.options) {
      if (option.id && (!category.id || optionOwner.get(option.id) !== category.id)) return fail("This list is out of date. Please reload the page.");
    }
  }

  // 3. Save. Removed categories go first (their options and answers go with them).
  const keptCategoryIds = new Set(cleaned.filter((category) => category.id).map((category) => category.id!));
  const removedCategoryIds = [...existingCategoryIds].filter((id) => !keptCategoryIds.has(id));
  if (removedCategoryIds.length) {
    const { error } = await admin.from("event_choice_categories").delete().in("id", removedCategoryIds);
    if (error) return fail(error.message);
  }

  for (let i = 0; i < cleaned.length; i += 1) {
    const category = cleaned[i];
    let categoryId: string;
    if (category.id) {
      categoryId = category.id;
      const { error } = await admin.from("event_choice_categories").update({ name: category.name, allow_multiple: category.allowMultiple, sort_order: i }).eq("id", categoryId);
      if (error) return fail(error.message);
    } else {
      const { data: created, error } = await admin.from("event_choice_categories").insert({ event_id: eventId, name: category.name, allow_multiple: category.allowMultiple, sort_order: i }).select("id").single();
      if (error || !created) return fail(error?.message ?? "Could not save the category.");
      categoryId = created.id;
    }

    const keptOptionIds = new Set(category.options.filter((option) => option.id).map((option) => option.id!));
    const removedOptionIds = (existingOptions ?? [])
      .filter((option) => option.category_id === categoryId && !keptOptionIds.has(option.id))
      .map((option) => option.id);
    if (removedOptionIds.length) {
      const { error } = await admin.from("event_choice_options").delete().in("id", removedOptionIds);
      if (error) return fail(error.message);
    }

    const newOptions: { category_id: string; label: string; sort_order: number }[] = [];
    for (let j = 0; j < category.options.length; j += 1) {
      const option = category.options[j];
      if (option.id) {
        const { error } = await admin.from("event_choice_options").update({ label: option.label, sort_order: j }).eq("id", option.id);
        if (error) return fail(error.message);
      } else {
        newOptions.push({ category_id: categoryId, label: option.label, sort_order: j });
      }
    }
    if (newOptions.length) {
      const { error } = await admin.from("event_choice_options").insert(newOptions);
      if (error) return fail(error.message);
    }
  }

  const { error: cutoffError } = await admin.from("events").update({ choices_cutoff_at: cutoffAt }).eq("id", eventId);
  if (cutoffError) return fail(cutoffError.message);

  return NextResponse.json({ ok: true, categories: await getEventChoices(admin, eventId), cutoffAt });
}
