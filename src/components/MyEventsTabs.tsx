"use client";

import { useState, type ReactNode } from "react";

export type MyEventsTab = "going" | "organizing" | "payments";
type TabInfo = { id: MyEventsTab; label: string; badge?: { text: string; tone: "plain" | "warn" } };

// Tabs for the My events page. All panels stay on the page (only one is shown),
// so buttons inside them keep their state when you switch tabs. The chosen tab is kept in the address (?tab=...).
export function MyEventsTabs({
  tabs,
  initialTab,
  going,
  organizing,
  payments,
}: {
  tabs: TabInfo[];
  initialTab: MyEventsTab;
  going: ReactNode;
  organizing: ReactNode;
  payments: ReactNode;
}) {
  const [active, setActive] = useState<MyEventsTab>(initialTab);
  const panels: Record<MyEventsTab, ReactNode> = { going, organizing, payments };

  function choose(id: MyEventsTab) {
    setActive(id);
    const url = new URL(window.location.href);
    if (id === "going") url.searchParams.delete("tab");
    else url.searchParams.set("tab", id);
    window.history.replaceState(null, "", url.toString());
  }

  return (
    <div className="mt-10">
      <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none]">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`my-events-tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`my-events-panel-${tab.id}`}
            onClick={() => choose(tab.id)}
            className={`-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-bold transition ${active === tab.id ? "border-purple text-purple" : "border-transparent text-muted hover:text-ink"}`}
          >
            {tab.label}
            {tab.badge && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tab.badge.tone === "warn" ? "bg-amber-100 text-amber-900" : "bg-chip text-muted"}`}>{tab.badge.text}</span>
            )}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div key={tab.id} role="tabpanel" id={`my-events-panel-${tab.id}`} aria-labelledby={`my-events-tab-${tab.id}`} hidden={active !== tab.id} className="mt-6">
          {panels[tab.id]}
        </div>
      ))}
    </div>
  );
}
