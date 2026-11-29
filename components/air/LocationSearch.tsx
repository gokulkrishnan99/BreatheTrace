"use client";

import { LocateFixed, MapPin, Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DEMO_CITIES, type DemoCityId, type GeocodeSearchResponse, type GeocodedLocation } from "@/lib/sources";
import type { RegionalStandardId } from "@/lib/standards";

export interface SelectedLocation {
  lat: number;
  lon: number;
  label: string;
  demoCity?: DemoCityId;
}

interface LocationSearchProps {
  mode: "live" | "demo";
  location: SelectedLocation;
  standardId: RegionalStandardId;
  onSelectLocation: (next: SelectedLocation) => void;
  onChangeStandard: (next: RegionalStandardId) => void;
}

const STANDARD_OPTIONS: ReadonlyArray<{ id: RegionalStandardId; label: string }> = [
  { id: "in-naqi", label: "India NAQI (0–500)" },
  { id: "us-aqi", label: "US EPA AQI (0–500)" },
  { id: "eu-aqi", label: "EU EAQI (1–6)" },
];

/**
 * Location selector supporting place search, manual `lat, lon` entry, browser geolocation
 * with denial fallback, regional standard switching, and zero-key Demo Mode city presets.
 */
export function LocationSearch({
  mode,
  location,
  standardId,
  onSelectLocation,
  onChangeStandard,
}: LocationSearchProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeocodedLocation[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setStatusMessage("Enter at least 2 characters or coordinates like 12.97, 77.64.");
      return;
    }

    setSearching(true);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}`);
      const data = (await response.json()) as GeocodeSearchResponse;
      setResults(data.results ?? []);
      if (data.degraded && data.fallbackMessage) {
        setStatusMessage(data.fallbackMessage);
      } else if ((data.results ?? []).length === 0) {
        setStatusMessage('No matching places found. You can also enter "lat, lon" directly.');
      }
    } catch {
      setStatusMessage(
        'Location search failed. Enter manual "lat, lon" coordinates (e.g., 12.97, 77.64) or try Demo Mode.'
      );
    } finally {
      setSearching(false);
    }
  };

  const handleGeolocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatusMessage(
        'Geolocation is unavailable in this browser. Search a city or enter "lat, lon" manually.'
      );
      return;
    }

    setStatusMessage("Requesting browser location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(2));
        const lon = Number(pos.coords.longitude.toFixed(2));
        setResults([]);
        setStatusMessage(`Using rounded area coordinates (${lat.toFixed(2)}, ${lon.toFixed(2)}).`);
        onSelectLocation({
          lat,
          lon,
          label: `My Area (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
        });
      },
      (err) => {
        const denied = err.code === err.PERMISSION_DENIED;
        setStatusMessage(
          denied
            ? 'Location permission was denied. Search any neighbourhood or enter manual "lat, lon" coordinates instead.'
            : 'Could not determine your location automatically. Search a city or enter "lat, lon" manually.'
        );
      },
      { timeout: 6000, maximumAge: 300_000 }
    );
  };

  return (
    <section
      aria-label="Location and standard controls"
      className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        {mode === "demo" ? (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Demo City Preset (Zero Keys)
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Choose demo city">
              {Object.values(DEMO_CITIES).map((city) => {
                const active = location.demoCity === city.id;
                return (
                  <Button
                    key={city.id}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    aria-pressed={active}
                    onClick={() =>
                      onSelectLocation({
                        lat: city.lat,
                        lon: city.lon,
                        label: city.name,
                        demoCity: city.id,
                      })
                    }
                  >
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {city.name}
                  </Button>
                );
              })}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSearch} className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1">
              <label htmlFor="location-query" className="text-xs font-medium text-muted-foreground">
                Search neighbourhood, city, or enter &quot;lat, lon&quot;
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  id="location-query"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g., Indiranagar, Bengaluru or 12.97, 77.64"
                  className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={searching}>
                {searching ? "Searching..." : "Search"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleGeolocation}
                title="Use device location (rounded to ~1 km)"
              >
                <LocateFixed className="h-4 w-4" aria-hidden="true" />
                <span>Near me</span>
              </Button>
            </div>
          </form>
        )}

        <div className="space-y-1 sm:w-56">
          <label htmlFor="standard-select" className="text-xs font-medium text-muted-foreground">
            Regional AQI Standard
          </label>
          <select
            id="standard-select"
            value={standardId}
            onChange={(e) => onChangeStandard(e.target.value as RegionalStandardId)}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {STANDARD_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {statusMessage && (
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {statusMessage}
        </p>
      )}

      {results.length > 0 && (
        <ul
          aria-label="Matching locations"
          className="divide-y divide-border rounded-md border border-border bg-background"
        >
          {results.map((item) => (
            <li key={`${item.lat}-${item.lon}-${item.label}`}>
              <button
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  setResults([]);
                  setStatusMessage(`Selected ${item.label}`);
                  onSelectLocation({
                    lat: item.lat,
                    lon: item.lon,
                    label: item.label,
                  });
                  onChangeStandard(item.defaultStandard);
                }}
              >
                <span>{item.label}</span>
                <span className="text-xs text-muted-foreground">
                  {item.lat.toFixed(2)}, {item.lon.toFixed(2)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
