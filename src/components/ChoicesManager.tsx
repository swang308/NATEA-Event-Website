"use client";

import { useRef, useState } from "react";

// A detail is a dropdown under an option, for example "Sugar" with the choices 70%, 50%, no sugar.
// The organizer types the choices one per line in a text box.
type Detail = { key: string; id?: string; name: string; required: boolean; valuesText: string; saved: { id: string; label: string }[] };
type Option = { key: string; id?: string; label: string; details: Detail[] };
type Category = { key: string; id?: string; name: string; allowMultiple: boolean; options: Option[] };

type SavedDetail = { id: string; name: string; required: boolean; values: { id: string; label: string }[] };
type SavedCategory = { id: string; name: string; allowMultiple: boolean; options: { id: string; label: string; details: SavedDetail[] }[] };

// The organizer builds a form for paid attendees: categories (Food, Drink, T-shirt size...) with options.
export function ChoicesManager({
  eventId,
  initialCategories,
  initialCutoff,
}: {
  eventId: string;
  initialCategories: SavedCategory[];
  // "YYYY-MM-DDTHH:mm" in Toronto time, or "" when there is no cutoff yet
  initialCutoff: string;
}) {
  const counter = useRef(0);
  const newKey = () => `new-${counter.current++}`;
  const toState = (list: SavedCategory[]): Category[] =>
    list.map((category) => ({
      key: category.id,
      id: category.id,
      name: category.name,
      allowMultiple: category.allowMultiple,
      options: category.options.map((option) => ({
        key: option.id,
        id: option.id,
        label: option.label,
        details: option.details.map((detail) => ({
          key: detail.id,
          id: detail.id,
          name: detail.name,
          required: detail.required,
          valuesText: detail.values.map((value) => value.label).join("\n"),
          saved: detail.values,
        })),
      })),
    }));

  const [categories, setCategories] = useState<Category[]>(() => toState(initialCategories));
  const [cutoff, setCutoff] = useState(initialCutoff);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  function updateCategory(key: string, change: Partial<Category>) {
    setCategories((list) => list.map((category) => (category.key === key ? { ...category, ...change } : category)));
  }
  function updateOption(categoryKey: string, optionKey: string, label: string) {
    setCategories((list) => list.map((category) => category.key !== categoryKey ? category : {
      ...category,
      options: category.options.map((option) => (option.key === optionKey ? { ...option, label } : option)),
    }));
  }
  function updateOptionDetails(categoryKey: string, optionKey: string, change: (details: Detail[]) => Detail[]) {
    setCategories((list) => list.map((category) => category.key !== categoryKey ? category : {
      ...category,
      options: category.options.map((option) => (option.key === optionKey ? { ...option, details: change(option.details) } : option)),
    }));
  }
  function addDetail(categoryKey: string, optionKey: string) {
    updateOptionDetails(categoryKey, optionKey, (details) => [...details, { key: newKey(), name: "", required: false, valuesText: "", saved: [] }]);
  }
  function changeDetail(categoryKey: string, optionKey: string, detailKey: string, change: Partial<Detail>) {
    updateOptionDetails(categoryKey, optionKey, (details) => details.map((detail) => (detail.key === detailKey ? { ...detail, ...change } : detail)));
  }
  function removeDetail(categoryKey: string, optionKey: string, detailKey: string) {
    if (!confirm("Remove this detail? People's picks for it will be deleted too.")) return;
    updateOptionDetails(categoryKey, optionKey, (details) => details.filter((detail) => detail.key !== detailKey));
  }
  function addCategory() {
    setCategories((list) => [...list, { key: newKey(), name: "", allowMultiple: false, options: [{ key: newKey(), label: "", details: [] }, { key: newKey(), label: "", details: [] }] }]);
  }
  function removeCategory(key: string) {
    if (!confirm("Remove this category? People's picks for it will be deleted too.")) return;
    setCategories((list) => list.filter((category) => category.key !== key));
  }
  function addOption(categoryKey: string) {
    setCategories((list) => list.map((category) => category.key !== categoryKey ? category : { ...category, options: [...category.options, { key: newKey(), label: "", details: [] }] }));
  }
  function removeOption(categoryKey: string, optionKey: string) {
    setCategories((list) => list.map((category) => category.key !== categoryKey ? category : { ...category, options: category.options.filter((option) => option.key !== optionKey) }));
  }

  async function save() {
    setBusy(true);
    setMessage("");
    const res = await fetch(`/api/events/${eventId}/choices`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categories: categories.map((category) => ({
          id: category.id,
          name: category.name,
          allowMultiple: category.allowMultiple,
          options: category.options.map((option) => ({
            id: option.id,
            label: option.label,
            details: option.details.map((detail) => ({
              id: detail.id,
              name: detail.name,
              required: detail.required,
              // A line that matches a saved choice keeps its id, so people's earlier picks stay.
              values: detail.valuesText
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean)
                .map((label) => ({ id: detail.saved.find((value) => value.label.toLowerCase() === label.toLowerCase())?.id, label })),
            })),
          })),
        })),
        cutoffAt: cutoff ? new Date(cutoff).toISOString() : null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setIsError(true);
      setMessage(data.error || "Could not save.");
      return;
    }
    setCategories(toState(data.categories as SavedCategory[]));
    setIsError(false);
    setMessage("Saved.");
  }

  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="display text-2xl font-extrabold">Choices form (food, drink, anything)</h2>
      <p className="mt-2 text-sm text-muted">
        People who have paid (or have a free spot) get a form with these questions. Leave this empty if you don&apos;t need it. A detail is a dropdown under an option (for example Sugar or Ice). Removing an option, a detail, or one of its choices also removes the picks people made for it.
      </p>

      <div className="mt-5 space-y-5">
        {categories.map((category) => (
          <div key={category.key} className="rounded-2xl border border-line bg-bg2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={category.name}
                onChange={(e) => updateCategory(category.key, { name: e.target.value })}
                placeholder="Category, e.g. Food"
                maxLength={100}
                aria-label="Category name"
                className="min-w-0 flex-1 rounded-full border border-line bg-card px-4 py-2 font-bold"
              />
              <select
                value={category.allowMultiple ? "many" : "one"}
                onChange={(e) => updateCategory(category.key, { allowMultiple: e.target.value === "many" })}
                aria-label="How many can people pick"
                className="rounded-full border border-line bg-card px-3 py-2 text-sm"
              >
                <option value="one">Pick one</option>
                <option value="many">Pick one or more</option>
              </select>
              <button type="button" onClick={() => removeCategory(category.key)} className="text-sm text-red-600 underline">
                Remove category
              </button>
            </div>

            <ul className="mt-3 space-y-2">
              {category.options.map((option) => (
                <li key={option.key} className="rounded-xl border border-line bg-card p-3">
                  <div className="flex items-center gap-2">
                    <input
                      value={option.label}
                      onChange={(e) => updateOption(category.key, option.key, e.target.value)}
                      placeholder="Option, e.g. Vegetarian"
                      maxLength={100}
                      aria-label="Option"
                      className="min-w-0 flex-1 rounded-full border border-line bg-white px-4 py-2"
                    />
                    <button type="button" onClick={() => removeOption(category.key, option.key)} className="text-sm text-red-600 underline">
                      Remove
                    </button>
                  </div>

                  {option.details.length > 0 && (
                    <div className="mt-3 space-y-3 border-l-2 border-line pl-3">
                      {option.details.map((detail) => (
                        <div key={detail.key}>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              value={detail.name}
                              onChange={(e) => changeDetail(category.key, option.key, detail.key, { name: e.target.value })}
                              placeholder="Detail, e.g. Sugar"
                              maxLength={50}
                              aria-label="Detail name"
                              className="min-w-0 flex-1 rounded-full border border-line bg-white px-4 py-1.5 text-sm"
                            />
                            <select
                              value={detail.required ? "required" : "optional"}
                              onChange={(e) => changeDetail(category.key, option.key, detail.key, { required: e.target.value === "required" })}
                              aria-label="Is this detail required"
                              className="rounded-full border border-line bg-white px-3 py-1.5 text-sm"
                            >
                              <option value="optional">Optional</option>
                              <option value="required">Required</option>
                            </select>
                            <button type="button" onClick={() => removeDetail(category.key, option.key, detail.key)} className="text-sm text-red-600 underline">
                              Remove detail
                            </button>
                          </div>
                          <textarea
                            value={detail.valuesText}
                            onChange={(e) => changeDetail(category.key, option.key, detail.key, { valuesText: e.target.value })}
                            placeholder={"One choice per line, e.g.\n70%\n50%\nNo sugar"}
                            rows={4}
                            aria-label="Detail choices, one per line"
                            className="mt-2 w-full rounded-xl border border-line bg-white px-4 py-2 text-sm"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  <button type="button" onClick={() => addDetail(category.key, option.key)} className="mt-2 text-sm font-bold text-teal underline">
                    + Add detail (dropdown)
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => addOption(category.key)} className="mt-3 text-sm font-bold text-teal underline">
              + Add option
            </button>
          </div>
        ))}
      </div>

      <button type="button" onClick={addCategory} className="mt-4 rounded-full border border-line px-5 py-2 font-bold">
        + Add category
      </button>

      <div className="mt-6">
        <label htmlFor="choices-cutoff" className="text-sm font-bold">People can change their picks until (Toronto time)</label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            id="choices-cutoff"
            type="datetime-local"
            value={cutoff}
            onChange={(e) => setCutoff(e.target.value)}
            className="rounded-full border border-line px-4 py-2"
          />
          {cutoff && (
            <button type="button" onClick={() => setCutoff("")} className="text-sm underline">
              Clear
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-muted">Leave empty for no cutoff.</p>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <button type="button" onClick={save} disabled={busy} className="rounded-full bg-teal px-6 py-2.5 font-bold text-white disabled:opacity-50">
          {busy ? "Saving…" : "Save choices"}
        </button>
        {message && <p className={`text-sm ${isError ? "text-red-600" : "text-muted"}`}>{message}</p>}
      </div>
    </section>
  );
}
