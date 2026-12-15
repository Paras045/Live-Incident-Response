// Global type declarations for test hooks
import type { FreshnessState } from '@cockpit/protocol';

declare global {
  interface Window {
    __incidentState: IncidentStateSnapshot | undefined;
  }
}

export interface IncidentStateSnapshot {
  timestamp: number;
  selectedDroneId: string | null;
  drones: Array<{
    id: string;
    label: string;
    position: { lat: number; lon: number; height: number };
    freshness: FreshnessState;
    ageSeconds: number | null;
    batteryPercent: number | null;
    flightStatus: string | null;
    videoFreshness: FreshnessState;
    unknownTelemetryFields: string[];
  }>;
  participants: Array<{
    id: string;
    label: string;
    position: { lat: number; lon: number };
    freshness: FreshnessState;
    ageSeconds: number | null;
  }>;
  area: {
    type: 'Point' | 'LineString' | 'Polygon';
    coordinates: number[][];
    label?: string;
    freshness: FreshnessState;
    ageSeconds: number | null;
  } | null;
}