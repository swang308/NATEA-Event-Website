import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { getEventChoices } from "@/lib/choices";
import { CHOICE_CATEGORY_NAME_MAX, CHOICE_DETAIL_NAME_MAX, CHOICE_OPTION_LABEL_MAX, CHOICE_MAX_CATEGORIES, CHOICE_MAX_OPTIONS, CHOICE_MAX_DETAILS, CHOICE_MAX_DETAIL_VALUES } from "@/lib/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError, rawError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

type ValueInput = { id?: unknown; label?: unknown };
type DetailInput = { id?: unknown; name?: unknown; required?: unknown; values?: unknown };
type OptionInput = { id?: unknown; label?: unknown; details?: unknown };
type CategoryInput = { id?: unknown; name?: unknown; allowMultiple?: unknown; options?: unknown };

type CleanDetail = { id?: string; name: string; required: boolean; values: { id?: string; label: string }[] };
type CleanOption = { id?: string; label: string; details: CleanDetail[] };


// Saves the details (Sugar, Ice...) of one option. Returns an error message, or null when all went well.
// Returned by saveDetails when a row was not created but the database gave no message (shown as "saveFailed").
const SAVE_FAILED = "SAVE_FAILED";

async function saveDetails(
  admin: SupabaseClient,
  optionId: string,
  details: CleanDetail[],
  existingDetails: { id: string; option_id: string }[],
  existingValues: { id: string; detail_id: string }[],
): Promise<string | null> {
  const keptDetailIds = new Set(details.filter((detail) => detail.id).map((detail) => detail.id!));
  const removedDetailIds = existingDetails.filter((detail) => detail.option_id === optionId && !keptDetailIds.has(detail.id)).map((detail) => detail.id);
  if (removedDetailIds.length) {
    const { error } = await admin.from("event_choice_details").delete().in("id", removedDetailIds);
    if (error) return error.message;
  }

  for (let i = 0; i < details.length; i += 1) {
    const detail = details[i];
    let detailId: string;
    if (detail.id) {
      detailId = detail.id;
      const { error } = await admin.from("event_choice_details").update({ name: detail.name, required: detail.required, sort_order: i }).eq("id", detailId);
      if (error) return error.message;
    } else {
      const { data: created, error } = await admin.from("event_choice_details").insert({ option_id: optionId, name: detail.name, required: detail.required, sort_order: i }).select("id").single();
      if (error || !created) return error?.message ?? SAVE_FAILED;
      detailId = created.id;
    }

    const keptValueIds = new Set(detail.values.filter((value) => value.id).map((value) => value.id!));
    const removedValueIds = existingValues.filter((value) => value.detail_id === detailId && !keptValueIds.has(value.id)).map((value) => value.id);
    if (removedValueIds.length) {
      const { error } = await admin.from("event_choice_detail_values").delete().in("id", removedValueIds);
      if (error) return error.message;
    }

    const newValues: { detail_id: string; label: string; sort_order: number }[] = [];
    for (let j = 0; j < detail.values.length; j += 1) {
      const value = detail.values[j];
      if (value.id) {
        const { error } = await admin.from("event_choice_detail_values").update({ label: value.label, sort_order: j }).eq("id", value.id);
        if (error) return error.message;
      } else {
        newValues.push({ detail_id: detailId, label: value.label, sort_order: j });
      }
    }
    if (newValues.length) {
      const { error } = await admin.from("event_choice_detail_values").insert(newValues);
      if (error) return error.message;
    }
  }
  return null;
}

// PUT — the organizer (or an accepted co-host, or an admin) saves the whole choices setup:
// the list of categories, each with its options (and the details of each option), plus the cutoff date.
export async function PUT(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);

  const body = (await request.json().catch(() => null)) as { categories?: CategoryInput[]; cutoffAt?: unknown } | null;
  if (!body || !Array.isArray(body.categories)) return apiError("badRequest");

  const admin = createAdminClient();
  const { data: event } = await admin.from("events").select("id").eq("id", eventId).maybeSingle();
  if (!event) return apiError("eventNotFound", 404);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, eventId, user.id));
  if (!allowed) return apiError("organizerOnly", 403);

  // 1. Check and clean what we received.
  const cleaned: { id?: string; name: string; allowMultiple: boolean; options: CleanOption[] }[] = [];
  for (const category of body.categories) {
    const name = typeof category.name === "string" ? category.name.trim() : "";
    const rawOptions = Array.isArray(category.options) ? (category.options as OptionInput[]) : [];
    const options: CleanOption[] = [];
    const seen = new Set<string>();
    for (const option of rawOptions) {
      const label = typeof option.label === "string" ? option.label.trim() : "";
      if (!label) continue; // empty rows are ignored
      if (label.length > CHOICE_OPTION_LABEL_MAX) return apiError("choiceOptionTooLong", 400, { max: CHOICE_OPTION_LABEL_MAX });
      if (seen.has(label.toLowerCase())) return (name ? apiError("choiceOptionTwice", 400, { category: name, option: label }) : apiError("choiceOptionTwiceNoCategory", 400, { option: label }));
      seen.add(label.toLowerCase());

      const details: CleanDetail[] = [];
      const seenDetails = new Set<string>();
      for (const detail of Array.isArray(option.details) ? (option.details as DetailInput[]) : []) {
        const detailName = typeof detail.name === "string" ? detail.name.trim() : "";
        const values: { id?: string; label: string }[] = [];
        const seenValues = new Set<string>();
        for (const value of Array.isArray(detail.values) ? (detail.values as ValueInput[]) : []) {
          const valueLabel = typeof value.label === "string" ? value.label.trim() : "";
          if (!valueLabel) continue;
          if (valueLabel.length > CHOICE_OPTION_LABEL_MAX) return apiError("choiceValueTooLong", 400, { max: CHOICE_OPTION_LABEL_MAX });
          if (seenValues.has(valueLabel.toLowerCase())) return apiError("choiceValueTwice", 400, { detail: detailName, option: label, value: valueLabel });
          seenValues.add(valueLabel.toLowerCase());
          values.push({ id: typeof value.id === "string" ? value.id : undefined, label: valueLabel });
        }
        if (!detailName && values.length === 0) continue; // an empty detail row is ignored
        if (!detailName || detailName.length > CHOICE_DETAIL_NAME_MAX) return apiError("choiceDetailNeedsName", 400, { option: label, max: CHOICE_DETAIL_NAME_MAX });
        if (values.length === 0) return apiError("choiceDetailNeedsValue", 400, { detail: detailName, option: label });
        if (values.length > CHOICE_MAX_DETAIL_VALUES) return apiError("choiceTooManyValues", 400, { max: CHOICE_MAX_DETAIL_VALUES });
        if (seenDetails.has(detailName.toLowerCase())) return apiError("choiceDetailTwice", 400, { option: label, detail: detailName });
        seenDetails.add(detailName.toLowerCase());
        details.push({ id: typeof detail.id === "string" ? detail.id : undefined, name: detailName, required: detail.required === true, values });
      }
      if (details.length > CHOICE_MAX_DETAILS) return apiError("choiceTooManyDetails", 400, { max: CHOICE_MAX_DETAILS });
      options.push({ id: typeof option.id === "string" ? option.id : undefined, label, details });
    }
    if (!name && options.length === 0) continue; // an empty category row is ignored
    if (!name || name.length > CHOICE_CATEGORY_NAME_MAX) return apiError("choiceCategoryNeedsName", 400, { max: CHOICE_CATEGORY_NAME_MAX });
    if (options.length === 0) return apiError("choiceCategoryNeedsOption", 400, { category: name });
    if (options.length > CHOICE_MAX_OPTIONS) return apiError("choiceTooManyOptions", 400, { category: name, max: CHOICE_MAX_OPTIONS });
    cleaned.push({ id: typeof category.id === "string" ? category.id : undefined, name, allowMultiple: category.allowMultiple === true, options });
  }
  if (cleaned.length > CHOICE_MAX_CATEGORIES) return apiError("choiceTooManyCategories", 400, { max: CHOICE_MAX_CATEGORIES });

  let cutoffAt: string | null = null;
  if (typeof body.cutoffAt === "string" && body.cutoffAt) {
    const date = new Date(body.cutoffAt);
    if (Number.isNaN(date.getTime())) return apiError("choiceCutoffInvalid");
    cutoffAt = date.toISOString();
  }

  // 2. Make sure every id we were given really belongs to this event.
  const { data: existingCategories } = await admin.from("event_choice_categories").select("id").eq("event_id", eventId);
  const existingCategoryIds = new Set((existingCategories ?? []).map((category) => category.id));
  const { data: existingOptions } = existingCategoryIds.size
    ? await admin.from("event_choice_options").select("id, category_id").in("category_id", [...existingCategoryIds])
    : { data: [] as { id: string; category_id: string }[] };
  const optionOwner = new Map((existingOptions ?? []).map((option) => [option.id, option.category_id]));
  const { data: existingDetails } = optionOwner.size
    ? await admin.from("event_choice_details").select("id, option_id").in("option_id", [...optionOwner.keys()])
    : { data: [] as { id: string; option_id: string }[] };
  const detailOwner = new Map((existingDetails ?? []).map((detail) => [detail.id, detail.option_id]));
  const { data: existingValues } = detailOwner.size
    ? await admin.from("event_choice_detail_values").select("id, detail_id").in("detail_id", [...detailOwner.keys()])
    : { data: [] as { id: string; detail_id: string }[] };
  const valueOwner = new Map((existingValues ?? []).map((value) => [value.id, value.detail_id]));

  for (const category of cleaned) {
    if (category.id && !existingCategoryIds.has(category.id)) return apiError("listOutOfDate");
    for (const option of category.options) {
      if (option.id && (!category.id || optionOwner.get(option.id) !== category.id)) return apiError("listOutOfDate");
      for (const detail of option.details) {
        if (detail.id && (!option.id || detailOwner.get(detail.id) !== option.id)) return apiError("listOutOfDate");
        for (const value of detail.values) {
          if (value.id && (!detail.id || valueOwner.get(value.id) !== detail.id)) return apiError("listOutOfDate");
        }
      }
    }
  }

  // 3. Save. Removed categories go first (their options and answers go with them).
  const keptCategoryIds = new Set(cleaned.filter((category) => category.id).map((category) => category.id));
  const removedCategoryIds = [...existingCategoryIds].filter((id) => !keptCategoryIds.has(id));
  if (removedCategoryIds.length) {
    const { error } = await admin.from("event_choice_categories").delete().in("id", removedCategoryIds);
    if (error) return rawError(error.message);
  }

  for (let i = 0; i < cleaned.length; i += 1) {
    const category = cleaned[i];
    let categoryId: string;
    if (category.id) {
      categoryId = category.id;
      const { error } = await admin.from("event_choice_categories").update({ name: category.name, allow_multiple: category.allowMultiple, sort_order: i }).eq("id", categoryId);
      if (error) return rawError(error.message);
    } else {
      const { data: created, error } = await admin.from("event_choice_categories").insert({ event_id: eventId, name: category.name, allow_multiple: category.allowMultiple, sort_order: i }).select("id").single();
      if (error || !created) return error ? rawError(error.message) : apiError("saveFailed");
      categoryId = created.id;
    }

    const keptOptionIds = new Set(category.options.filter((option) => option.id).map((option) => option.id));
    const removedOptionIds = (existingOptions ?? [])
      .filter((option) => option.category_id === categoryId && !keptOptionIds.has(option.id))
      .map((option) => option.id);
    if (removedOptionIds.length) {
      const { error } = await admin.from("event_choice_options").delete().in("id", removedOptionIds);
      if (error) return rawError(error.message);
    }

    for (let j = 0; j < category.options.length; j += 1) {
      const option = category.options[j];
      let optionId: string;
      if (option.id) {
        optionId = option.id;
        const { error } = await admin.from("event_choice_options").update({ label: option.label, sort_order: j }).eq("id", optionId);
        if (error) return rawError(error.message);
      } else {
        const { data: created, error } = await admin.from("event_choice_options").insert({ category_id: categoryId, label: option.label, sort_order: j }).select("id").single();
        if (error || !created) return error ? rawError(error.message) : apiError("saveFailed");
        optionId = created.id;
      }
      const detailsError = await saveDetails(admin, optionId, option.details, existingDetails ?? [], existingValues ?? []);
      if (detailsError) return detailsError === SAVE_FAILED ? apiError("saveFailed") : rawError(detailsError);
    }
  }

  const { error: cutoffError } = await admin.from("events").update({ choices_cutoff_at: cutoffAt }).eq("id", eventId);
  if (cutoffError) return rawError(cutoffError.message);

  return NextResponse.json({ ok: true, categories: await getEventChoices(admin, eventId), cutoffAt });
}
