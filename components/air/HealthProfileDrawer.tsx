"use client";

import { SlidersHorizontal, Shield } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_HEALTH_PROFILE,
  type ActivityLevel,
  type AgeBand,
  type HealthCondition,
  type HealthProfile,
} from "@/lib/health-profile";

interface HealthProfileDrawerProps {
  profile: HealthProfile;
  onChange: (next: HealthProfile) => void;
}

/**
 * Local-only personal health context editor persisted exclusively in browser storage.
 */
export function HealthProfileDrawer({ profile, onChange }: HealthProfileDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
    <section
      aria-label="Local personal guidance profile"
      className="rounded-lg border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
          <span className="font-medium">Personal Health Profile (Local Only)</span>
          <span className="text-xs text-muted-foreground">
            · {profile.ageBand.replace("_", " ")} · {profile.condition.replace("_", " ")} ·{" "}
            {profile.activity.replace("_", " ")}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          {open ? "Close profile" : "Tailor guidance"}
        </Button>
      </div>

      {open && (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            Stored locally in your browser (<code>localStorage</code>) only — never sent to
            BreatheTrace servers or included in public reports.
          </p>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="hp-age" className="text-xs font-medium text-muted-foreground">
                Age band
              </label>
              <select
                id="hp-age"
                value={profile.ageBand}
                onChange={(e) => onChange({ ...profile, ageBand: e.target.value as AgeBand })}
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
              >
                <option value="child">Child / Student</option>
                <option value="adult">Adult</option>
                <option value="older_adult">Older adult (65+)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="hp-condition" className="text-xs font-medium text-muted-foreground">
                Sensitivity context
              </label>
              <select
                id="hp-condition"
                value={profile.condition}
                onChange={(e) =>
                  onChange({ ...profile, condition: e.target.value as HealthCondition })
                }
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
              >
                <option value="none">None / General public</option>
                <option value="asthma_respiratory">Asthma or respiratory condition</option>
                <option value="heart_condition">Cardiovascular condition</option>
                <option value="pregnant">Pregnant</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="hp-activity" className="text-xs font-medium text-muted-foreground">
                Planned activity
              </label>
              <select
                id="hp-activity"
                value={profile.activity}
                onChange={(e) =>
                  onChange({ ...profile, activity: e.target.value as ActivityLevel })
                }
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm"
              >
                <option value="indoor_light">Mostly indoors</option>
                <option value="commute_walk">Commute / Light walk</option>
                <option value="outdoor_exercise">Outdoor exercise / Cycling</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onChange(DEFAULT_HEALTH_PROFILE)}
            >
              Reset defaults
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
