import type { SupabaseClient } from "@supabase/supabase-js";

export type ChoiceDetailValue = { id: string; label: string };
export type ChoiceDetail = { id: string; name: string; required: boolean; values: ChoiceDetailValue[] };
export type ChoiceOption = { id: string; label: string; details: ChoiceDetail[] };
export type ChoiceCategory = { id: string; name: string; allowMultiple: boolean; options: ChoiceOption[] };

// Wipes the picks and notes of one RSVP, so a person who RSVPs again (for example after a refund) starts fresh.
export async function clearChoicesForRsvp(admin: SupabaseClient, rsvpId: string) {
  await admin.from("event_choice_answers").delete().eq("rsvp_id", rsvpId); // their detail picks go with them
  await admin.from("event_choice_notes").delete().eq("rsvp_id", rsvpId);
}

// All categories, options and option details for one event, in the order the organizer set.
export async function getEventChoices(admin: SupabaseClient, eventId: string): Promise<ChoiceCategory[]> {
  const { data: categories } = await admin
    .from("event_choice_categories")
    .select("id, name, allow_multiple")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (!categories?.length) return [];

  const { data: options } = await admin
    .from("event_choice_options")
    .select("id, category_id, label")
    .in("category_id", categories.map((category) => category.id))
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  const optionIds = (options ?? []).map((option) => option.id);
  const { data: details } = optionIds.length
    ? await admin
        .from("event_choice_details")
        .select("id, option_id, name, required")
        .in("option_id", optionIds)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
    : { data: [] as { id: string; option_id: string; name: string; required: boolean }[] };

  const detailIds = (details ?? []).map((detail) => detail.id);
  const { data: values } = detailIds.length
    ? await admin
        .from("event_choice_detail_values")
        .select("id, detail_id, label")
        .in("detail_id", detailIds)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
    : { data: [] as { id: string; detail_id: string; label: string }[] };

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    allowMultiple: category.allow_multiple,
    options: (options ?? [])
      .filter((option) => option.category_id === category.id)
      .map((option) => ({
        id: option.id,
        label: option.label,
        details: (details ?? [])
          .filter((detail) => detail.option_id === option.id)
          .map((detail) => ({
            id: detail.id,
            name: detail.name,
            required: detail.required,
            values: (values ?? [])
              .filter((value) => value.detail_id === detail.id)
              .map((value) => ({ id: value.id, label: value.label })),
          })),
      })),
  }));
}
