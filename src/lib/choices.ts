import type { SupabaseClient } from "@supabase/supabase-js";

export type ChoiceOption = { id: string; label: string };
export type ChoiceCategory = { id: string; name: string; allowMultiple: boolean; options: ChoiceOption[] };

// All categories and options for one event, in the order the organizer set.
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

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    allowMultiple: category.allow_multiple,
    options: (options ?? [])
      .filter((option) => option.category_id === category.id)
      .map((option) => ({ id: option.id, label: option.label })),
  }));
}
