"use client";

import { useState } from "react";

type Category = { id: string; name: string; allowMultiple: boolean; options: { id: string; label: string }[] };
type PersonKey = "attendee" | "guest";
type PersonState = { selected: Record<string, string[]>; note: string };

type Labels = {
  forYou: string;
  pickOne: string;
  pickMany: string;
  notes: string;
  save: string;
  saving: string;
  saved: string;
  missing: string;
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

  async function save() {
    setMessage("");
    for (const person of persons) {
      for (const category of categories) {
        if (!(state[person.key].selected[category.id]?.length)) {
          setIsError(true);
          setMessage(labels.missing);
          return;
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
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setIsError(!res.ok);
    setMessage(res.ok ? labels.saved : data.error || labels.error);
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
                      <label key={option.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-card px-4 py-2.5">
                        <input
                          type={category.allowMultiple ? "checkbox" : "radio"}
                          name={`${person.key}-${category.id}`}
                          checked={chosen.includes(option.id)}
                          onChange={() => pick(person.key, category, option.id)}
                        />
                        <span>{option.label}</span>
                      </label>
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
                maxLength={500}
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
