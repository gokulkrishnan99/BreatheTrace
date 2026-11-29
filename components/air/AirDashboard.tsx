"use client";

import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { AssistantPanel } from "@/components/chat/AssistantPanel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DEFAULT_HEALTH_PROFILE,
  HEALTH_PROFILE_STORAGE_KEY,
  parseHealthProfile,
  type HealthProfile,
} from "@/lib/health-profile";
import { DEMO_CITIES, type CurrentAirResponse, type ForecastResponse } from "@/lib/sources";
import type { RegionalStandardId } from "@/lib/standards";
import { CurrentAirCard } from "./CurrentAirCard";
import { ForecastChart } from "./ForecastChart";
import { HealthProfileDrawer } from "./HealthProfileDrawer";
import { LocationSearch, type SelectedLocation } from "./LocationSearch";

interface AirDashboardProps {
  mode: "live" | "demo";
  initialAir?: CurrentAirResponse;
  initialForecast?: ForecastResponse;
}

/**
 * Interactive dashboard orchestrating location search, local-only health profile,
 * current air card, 48h forecast chart, and designed loading/error/stale/demo states.
 */
export function AirDashboard({ mode, initialAir, initialForecast }: AirDashboardProps) {
  const [location, setLocation] = useState<SelectedLocation>({
    lat: DEMO_CITIES.bengaluru.lat,
    lon: DEMO_CITIES.bengaluru.lon,
    label: DEMO_CITIES.bengaluru.name,
    demoCity: "bengaluru",
  });
  const [standardId, setStandardId] = useState<RegionalStandardId>("in-naqi");
  const [profile, setProfile] = useState<HealthProfile>(DEFAULT_HEALTH_PROFILE);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(HEALTH_PROFILE_STORAGE_KEY);
      if (saved) {
        setProfile(parseHealthProfile(JSON.parse(saved)));
      }
    } catch {
      setProfile(DEFAULT_HEALTH_PROFILE);
    }
  }, []);

  const handleProfileChange = (next: HealthProfile) => {
    setProfile(next);
    try {
      window.localStorage.setItem(HEALTH_PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors cleanly
    }
  };

  const queryParams = new URLSearchParams({
    lat: String(location.lat),
    lon: String(location.lon),
    standard: standardId,
    mode,
    demoCity: location.demoCity ?? "bengaluru",
  }).toString();

  const isInitialDemoState =
    mode === "demo" &&
    location.demoCity === "bengaluru" &&
    standardId === "in-naqi";

  const airQuery = useQuery<CurrentAirResponse>({
    queryKey: ["air", mode, location.lat, location.lon, location.demoCity, standardId],
    queryFn: async () => {
      const res = await fetch(`/api/air?${queryParams}`);
      if (!res.ok) {
        throw new Error(`Air request failed with status ${res.status}`);
      }
      return (await res.json()) as CurrentAirResponse;
    },
    ...(isInitialDemoState && initialAir ? { initialData: initialAir } : {}),
  });

  const forecastQuery = useQuery<ForecastResponse>({
    queryKey: ["forecast", mode, location.lat, location.lon, location.demoCity, standardId],
    queryFn: async () => {
      const res = await fetch(`/api/forecast?${queryParams}`);
      if (!res.ok) {
        throw new Error(`Forecast request failed with status ${res.status}`);
      }
      return (await res.json()) as ForecastResponse;
    },
    ...(isInitialDemoState && initialForecast ? { initialData: initialForecast } : {}),
  });

  const airData = airQuery.data;
  const forecastData = forecastQuery.data;

  return (
    <div className="space-y-6">
      <LocationSearch
        mode={mode}
        location={location}
        standardId={standardId}
        onSelectLocation={setLocation}
        onChangeStandard={setStandardId}
      />

      <HealthProfileDrawer profile={profile} onChange={handleProfileChange} />

      {airData && (
        <DemoBanner
          isDemo={airData.isDemo}
          demoNotice={airData.demoNotice}
          dataOrigin={airData.dataOrigin}
          freshness={airData.freshness}
          fallbackWarning={airData.fallbackWarning}
        />
      )}

      {airQuery.isPending && !airData && (
        <Card aria-busy="true" aria-live="polite">
          <CardContent className="space-y-3 p-6">
            <div className="h-6 w-48 animate-pulse rounded bg-muted" />
            <div className="h-12 w-32 animate-pulse rounded bg-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      )}

      {airQuery.isError && !airData && (
        <Card role="alert">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="space-y-1">
              <p className="font-semibold">Unable to load current air quality data</p>
              <p className="text-sm text-muted-foreground">
                Check your connection, try manual coordinates, or switch to Demo Mode.
              </p>
            </div>
            <Button type="button" onClick={() => void airQuery.refetch()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {airData && (
        <CurrentAirCard
          data={airData}
          locationLabel={airData.location.label ?? location.label}
          profile={profile}
        />
      )}

      {forecastQuery.isPending && !forecastData && (
        <Card aria-busy="true">
          <CardContent className="p-6">
            <div className="h-64 w-full animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      )}

      {forecastQuery.isError && !forecastData && (
        <Card role="alert">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
            <p className="text-sm text-muted-foreground">
              48-hour forecast could not be loaded right now.
            </p>
            <Button type="button" variant="outline" onClick={() => void forecastQuery.refetch()}>
              Retry forecast
            </Button>
          </CardContent>
        </Card>
      )}

      {forecastData && <ForecastChart data={forecastData} />}

      <AssistantPanel
        lat={location.lat}
        lon={location.lon}
        label={airData?.location.label ?? location.label}
        standardId={standardId}
        mode={mode}
        demoCity={location.demoCity}
      />
    </div>
  );
}
