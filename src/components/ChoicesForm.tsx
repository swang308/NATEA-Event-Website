"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { CHOICE_NOTE_MAX } from "@/lib/rules";

type Detail = { id: string; name: string; required: boolean; values: { id: string; label: string }[] };
type Category = { id: string; name: string; allowMultiple: boolean; options: { id: string; label: string; details: Detail[] }[] };
type PersonKey = "attendee" | "guest";
// selected: category id -> picked option ids. details: option id -> detail id -> chosen value id.
type PersonState = { selected: Record<string, string[]>; details: Record<string, Record<string, string>>; note: string };

type Labels = {
  forYou: string;
  pickOne: string;
  pickMany: string;
  notes: string;
  save: string;
  saving: string;
  saved: string;
  missing: string;
  missingDetail: string;
  optional: string;
  choose: string;
  error: string;
};

// The attendee's form: one question per category, for them and (if they have one) their guest.
export function ChoicesForm({
  eventId,
  categories,
  guestTitle,
  initial,
  readOnly,
  labels,
}: {
  eventId: string;
  categories: Category[];
  guestTitle: string | null;
  initial: Record<PersonKey, PersonState>;
  readOnly: boolean;
  labels: Labels;
}) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  const persons: { key: PersonKey; title: string }[] = [
    { key: "attendee", title: labels.forYou },
    ...(guestTitle ? [{ key: "guest" as const, title: guestTitle }] : []),
  ];

  function pick(person: PersonKey, category: Category, optionId: string) {
    setState((current) => {
      const chosen = current[person].selected[category.id] ?? [];
      const next = category.allowMultiple
        ? chosen.includes(optionId) ? chosen.filter((id) => id !== optionId) : [...chosen, optionId]
        : [optionId];
      return { ...current, [person]: { ...current[person], selected: { ...current[person].selected, [category.id]: next } } };
    });
  }

  function chooseDetail(person: PersonKey, optionId: string, detailId: string, valueId: string) {
    setState((current) => ({
      ...current,
      [person]: { ...current[person], details: { ...current[person].details, [optionId]: { ...current[person].details[optionId], [detailId]: valueId } } },
    }));
  }

  async function save() {
    setMessage("");
    for (const person of persons) {
      for (const category of categories) {
        if (!(state[person.key].selected[category.id]?.length)) {
          setIsError(true);
          setMessage(labels.missing);
          return;
        }
        // A required detail (for example Sugar) must be chosen for every picked option.
        for (const optionId of state[person.key].selected[category.id]) {
          const option = category.options.find((item) => item.id === optionId);
          if (option?.details.some((detail) => detail.required && !state[person.key].details[optionId]?.[detail.id])) {
            setIsError(true);
            setMessage(labels.missingDetail);
            return;
          }
        }
      }
    }
    setBusy(true);
    const res = await fetch(`/api/events/${eventId}/choices/answers`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: Object.fromEntries(persons.map((person) => [person.key, state[person.key].selected])),
        notes: Object.fromEntries(persons.map((person) => [person.key, state[person.key].note])),
        details: Object.fromEntries(persons.map((person) => [person.key, state[person.key].details])),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setIsError(!res.ok);
    setMessage(res.ok ? labels.saved : data.error || labels.error);
    // After a successful save, show the message for a moment, then go back to My events.
    if (res.ok) {
      setBusy(true);
      setTimeout(() => router.push("/my-events"), 1500);
    }
  }

  return (
    <div className="mt-8 space-y-8">
      {persons.map((person) => (
        <section key={person.key} className="rounded-2xl border border-line bg-bg2 p-5">
          <h2 className="display text-xl font-extrabold">{person.title}</h2>
          <div className="mt-4 space-y-5">
            {categories.map((category) => {
              const chosen = state[person.key].selected[category.id] ?? [];
              return (
                <fieldset key={category.id} disabled={readOnly || busy}>
                  <legend className="font-bold">
                    {category.name}{" "}
                    <span className="text-sm font-normal text-muted">({category.allowMultiple ? labels.pickMany : labels.pickOne})</span>
                  </legend>
                  <div className="mt-2 grid gap-2">
                    {category.options.map((option) => (
                      <div key={option.id} className="rounded-xl border border-line bg-card px-4 py-2.5">
                        <label className="flex cursor-pointer items-center gap-3">
                          <input
                            type={category.allowMultiple ? "checkbox" : "radio"}
                            name={`${person.key}-${category.id}`}
                            checked={chosen.includes(option.id)}
                            onChange={() => pick(person.key, category, option.id)}
                          />
                          <span>{option.label}</span>
                        </label>
                        {chosen.includes(option.id) && option.details.length > 0 && (
                          <div className="mt-3 grid gap-3 sm:ml-7 sm:grid-cols-2">
                            {option.details.map((detail) => (
                              <div key={detail.id}>
                                <label htmlFor={`${person.key}-${option.id}-${detail.id}`} className="text-sm font-bold">
                                  {detail.name}
                                  {!detail.required && <span className="font-normal text-muted"> ({labels.optional})</span>}
                                </label>
                                <select
                                  id={`${person.key}-${option.id}-${detail.id}`}
                                  value={state[person.key].details[option.id]?.[detail.id] ?? ""}
                                  onChange={(e) => chooseDetail(person.key, option.id, detail.id, e.target.value)}
                                  className="mt-1 w-full rounded-full border border-line bg-white px-3 py-2 text-sm"
                                >
                                  <option value="">{labels.choose}</option>
                                  {detail.values.map((value) => (
                                    <option key={value.id} value={value.id}>{value.label}</option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </fieldset>
              );
            })}
            <div>
              <label className="text-sm font-bold" htmlFor={`note-${person.key}`}>{labels.notes}</label>
              <textarea
                id={`note-${person.key}`}
                value={state[person.key].note}
                onChange={(e) => setState((current) => ({ ...current, [person.key]: { ...current[person.key], note: e.target.value } }))}
                maxLength={CHOICE_NOTE_MAX}
                rows={2}
                disabled={readOnly || busy}
                className="mt-2 w-full rounded-xl border border-line bg-card px-4 py-2"
              />
            </div>
          </div>
        </section>
      ))}

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={busy} className="rounded-full bg-teal px-6 py-3 font-bold text-white disabled:opacity-50">
            {busy ? labels.saving : labels.save}
          </button>
          {message && <p role="status" className={`text-sm ${isError ? "text-red-600" : "text-green-700"}`}>{message}</p>}
        </div>
      )}
    </div>
  );
}
