"use client";

import { useEffect, useRef, useState } from "react";
import { googleMapsSearchUrl } from "@/lib/site";

type Props = {
  label: string;
  name: string;
  mapLabel: string;
  placeholder: string;
  initialValue?: string;
  mapSetup?: string;
  loadErrorText: string;
};

// The small part of the Google Maps script this file uses.
type PlaceResult = { formattedAddress?: string; displayName?: string; fetchFields: (options: { fields: string[] }) => Promise<unknown> };
// Newer Google versions send "gmp-select" with a placePrediction; older ones send "gmp-placeselect" with a place.
type PlaceSelectEvent = Event & { place?: PlaceResult; placePrediction?: { toPlace: () => PlaceResult } };
type PlaceAutocompleteElement = HTMLElement & { value: string };

declare global {
  interface Window {
    google?: { maps?: { importLibrary?: (name: string) => Promise<unknown> } };
    __nateaMapsLoading?: Promise<void>;
    __nateaMapsReady?: () => void;
  }
}

// Loads Google Maps once. Google calls __nateaMapsReady when it is ready to use
// (the script finishing its download is too early: importLibrary may not exist yet).
function loadMapsScript(apiKey: string): Promise<void> {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (window.__nateaMapsLoading) return window.__nateaMapsLoading;
  window.__nateaMapsLoading = new Promise((resolve, reject) => {
    window.__nateaMapsReady = () => resolve();
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&loading=async&libraries=places&callback=__nateaMapsReady`;
    script.async = true;
    script.onerror = () => {
      window.__nateaMapsLoading = undefined; // allow a retry on the next page
      reject(new Error("Google Maps failed to load"));
    };
    document.head.appendChild(script);
  });
  return window.__nateaMapsLoading;
}

export function LocationInput({ label, name, mapLabel, placeholder, initialValue = "", mapSetup, loadErrorText }: Props) {
  const [address, setAddress] = useState(initialValue);
  const [loadError, setLoadError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

  useEffect(() => {
    const container = containerRef.current;
    if (!apiKey || !container) return;
    loadMapsScript(apiKey)
      .then(async () => {
        const importLibrary = window.google?.maps?.importLibrary;
        if (!importLibrary) throw new Error("Google Maps loaded without importLibrary");
        await importLibrary("places");
        container.innerHTML = "";
        const element = document.createElement("gmp-place-autocomplete") as PlaceAutocompleteElement;
        element.setAttribute("placeholder", placeholder);
        if (initialValue) element.value = initialValue;
        const usePlace = async (event: Event) => {
          const picked = event as PlaceSelectEvent;
          const place = picked.place ?? picked.placePrediction?.toPlace();
          if (!place) return;
          await place.fetchFields({ fields: ["formattedAddress", "displayName"] });
          const selected = place.formattedAddress || place.displayName || "";
          if (selected) setAddress(selected);
        };
        element.addEventListener("gmp-select", usePlace);
        element.addEventListener("gmp-placeselect", usePlace);
        element.addEventListener("input", () => {
          // User typed without picking a suggestion — keep the typed text
          if (element.value) setAddress(element.value);
        });
        container.appendChild(element);
      })
      .catch((error) => {
        // Show the real reason in the browser console (for example a key or API setting in Google Cloud).
        console.error("Google address search could not load:", error);
        setLoadError(true);
      });
    return () => {
      container.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  // No API key or load failed — plain editable input, typing always works
  if (!apiKey || loadError) {
    return (
      <div key="typed">
        <label className="block text-sm font-bold" htmlFor={name}>{label}</label>
        <input id={name} name={name} required defaultValue={initialValue} onChange={(event) => setAddress(event.target.value)} placeholder={placeholder} autoComplete="off" className="mt-2 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal" />
        {mapSetup && <p className="mt-2 text-xs text-muted">{mapSetup}</p>}
        {loadError && <p className="mt-2 text-xs text-red-700">{loadErrorText}</p>}
        {address && <a href={googleMapsSearchUrl(address)} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-sm font-bold text-purple">{mapLabel} ↗</a>}
      </div>
    );
  }

  return (
    <div key="search">
      <label className="block text-sm font-bold" htmlFor={name}>{label}</label>
      {/* Hidden input carries the address into the form submit */}
      <input type="hidden" name={name} value={address} readOnly />
      <div ref={containerRef} className="mt-2 [&_gmp-place-autocomplete]:w-full" />
      {address && <a href={googleMapsSearchUrl(address)} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-sm font-bold text-purple">{mapLabel} ↗</a>}
    </div>
  );
}