import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { getChoiceResults } from "@/lib/choiceResults";

type Props = { params: Promise<{ id: string }> };

// A cell that starts with = + - @ could run as a formula in Excel, so we put a quote in front.
function cell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

// GET — the organizer downloads who picked what as a CSV file (opens in Excel or Google Sheets).
export async function GET(_request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, eventId, user.id));
  if (!allowed) return NextResponse.json({ error: "Only the organizer or a co-host can download this." }, { status: 403 });

  const results = await getChoiceResults(admin, eventId);
  if (!results) return NextResponse.json({ error: "Event not found" }, { status: 404 });

  const header = ["Name", "Guest of", "Answered", ...results.categories.map((category) => category.name), "Notes"];
  const rows = results.people.map((person) => [
    person.name,
    person.guestOf ?? "",
    person.complete ? "Yes" : "No",
    ...results.categories.map((category) => (person.picks[category.id] ?? []).join(" | ")),
    person.note,
  ]);
  // The BOM at the start makes Excel show Chinese characters correctly.
  const csv = "﻿" + [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="event-choices-${eventId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
