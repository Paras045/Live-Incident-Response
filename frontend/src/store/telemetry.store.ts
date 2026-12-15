import { create } from 'zustand';
import type {
  AlertPayload,
  AttitudePayload,
  BatteryPayload,
  DeviceInfo,
  DockPayload,
  FlightStatusPayload,
  GlobalPositionPayload,
  HeartbeatPayload,
  TelemetryAttribute,
  VideoPayload,
} from '@cockpit/protocol';
import { computeDroneFreshness, type FreshnessState, FRESHNESS_THRESHOLDS } from '@cockpit/protocol';

export interface DeviceData {
  heartbeat?: HeartbeatPayload;
  global_position?: GlobalPositionPayload;
  attitude?: AttitudePayload;
  battery?: BatteryPayload;
  flight_status?: FlightStatusPayload;
  video?: VideoPayload;
  dock?: DockPayload;
}

// Track last update timestamps per device per attribute (using simulator timestamp from payload)
export interface DeviceTimestamps {
  [deviceId: string]: {
    [attribute: string]: number; // simulator timestamp from payload
  };
}

export interface RigAlert extends AlertPayload {
  id: string;
  deviceId: string;
}

export type TrackPoint = [lon: number, lat: number, asl: number];

const MAX_ALERTS = 20;
const MAX_TRACK = 2000;

let alertSeq = 0;

export interface TelemetryState {
  devices: DeviceInfo[];
  selectedDeviceId: string | null;
  data: Record<string, DeviceData>;
  timestamps: DeviceTimestamps; // simulator timestamps per attribute
  videoFreshness: Record<string, FreshnessState>;
  serverNow: number; // server time from incident snapshot
  track: Record<string, TrackPoint[]>;
  alerts: RigAlert[];
  /** Bumped by panTo(); the map flies to the device when it sees a new seq. */
  panRequest: { deviceId: string; seq: number } | null;
  setDevices: (devices: DeviceInfo[]) => void;
  select: (deviceId: string) => void;
  panTo: (deviceId: string) => void;
  applyPayload: (deviceId: string, attribute: TelemetryAttribute, payload: unknown) => void;
  pushAlert: (deviceId: string, alert: AlertPayload) => void;
  dismissAlert: (id: string) => void;
  setServerNow: (now: number) => void;
  setVideoFreshness: (deviceId: string, freshness: FreshnessState) => void;
  getFreshness: (deviceId: string, attribute: TelemetryAttribute) => FreshnessState;
  getDroneFreshness: (deviceId: string) => FreshnessState;
  reset: () => void;
}

function extractTimestamp(payload: unknown, attribute: TelemetryAttribute): number | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const p = payload as Record<string, unknown>;
  // global_position has explicit timestamp
  if (attribute === 'global_position' && typeof p.timestamp === 'number') return p.timestamp;
  // battery, flight_status, attitude, heartbeat use device_heartbeat_timestamp from heartbeat or system_time
  if (attribute === 'battery' && typeof p.timestamp === 'number') return p.timestamp;
  if (attribute === 'flight_status' && typeof p.timestamp === 'number') return p.timestamp;
  if (attribute === 'attitude' && typeof p.timestamp === 'number') return p.timestamp;
  if (attribute === 'heartbeat' && typeof p.device_heartbeat_timestamp === 'number') return p.device_heartbeat_timestamp;
  // video has no timestamp
  return undefined;
}

export const useTelemetryStore = create<TelemetryState>((set, get) => ({
  devices: [],
  selectedDeviceId: null,
  panRequest: null,
  data: {},
  timestamps: {},
  videoFreshness: {},
  serverNow: Date.now(),
  track: {},
  alerts: [],

  setDevices(devices) {
    const { selectedDeviceId: current, data, track, timestamps, videoFreshness } = get();
    const ids = new Set(devices.map((d) => d.id));
    const stillThere = current !== null && ids.has(current);
    const firstDrone = devices.find((d) => d.type === 'drone')?.id ?? devices[0]?.id ?? null;
    const prune = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).filter(([id]) => ids.has(id)));
    set({
      devices,
      selectedDeviceId: stillThere ? current : firstDrone,
      data: prune(data),
      track: prune(track),
      timestamps: prune(timestamps),
      videoFreshness: prune(videoFreshness),
    });
  },

  select(deviceId) {
    set({ selectedDeviceId: deviceId });
  },

  panTo(deviceId) {
    set({ panRequest: { deviceId, seq: (get().panRequest?.seq ?? 0) + 1 } });
  },

  applyPayload(deviceId, attribute, payload) {
    if (attribute === 'alerts') {
      get().pushAlert(deviceId, payload as AlertPayload);
      return;
    }
    const ts = extractTimestamp(payload, attribute);
    set((s) => {
      const next: DeviceData = { ...(s.data[deviceId] ?? {}), [attribute]: payload };
      const patch: Partial<TelemetryState> = { data: { ...s.data, [deviceId]: next } };
      if (attribute === 'global_position') {
        const p = (payload as GlobalPositionPayload).position;
        const prev = s.track[deviceId] ?? [];
        const appended = [...prev, [p.longitude, p.latitude, p.elevation] as TrackPoint];
        patch.track = { ...s.track, [deviceId]: appended.length > MAX_TRACK ? appended.slice(-MAX_TRACK) : appended };
      }
      // Track timestamp if available
      if (ts !== undefined) {
        const nextTimestamps = { ...s.timestamps };
        nextTimestamps[deviceId] = { ...(nextTimestamps[deviceId] ?? {}), [attribute]: ts };
        patch.timestamps = nextTimestamps;
      }
      return patch;
    });
  },

  pushAlert(deviceId, alert) {
    set((s) => {
      const entry: RigAlert = { ...alert, deviceId, id: `a-${++alertSeq}` };
      const alerts = [...s.alerts, entry];
      return { alerts: alerts.length > MAX_ALERTS ? alerts.slice(-MAX_ALERTS) : alerts };
    });
  },

  dismissAlert(id) {
    set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) }));
  },

  setServerNow(now: number) {
    set({ serverNow: now });
  },

  setVideoFreshness(deviceId: string, freshness: FreshnessState) {
    if (get().videoFreshness[deviceId] === freshness) return;
    set((s) => ({ videoFreshness: { ...s.videoFreshness, [deviceId]: freshness } }));
  },

  getFreshness(deviceId, attribute) {
    const { timestamps, serverNow } = get();
    const lastUpdate = timestamps[deviceId]?.[attribute];
    return computeDroneFreshness(lastUpdate, serverNow, FRESHNESS_THRESHOLDS);
  },

  getDroneFreshness(deviceId) {
    const { data, timestamps, serverNow } = get();
    const deviceData = data[deviceId];
    if (!deviceData) return 'Unavailable';
    // Use the most recent telemetry attribute timestamp (excluding video)
    const telemetryAttrs: TelemetryAttribute[] = ['heartbeat', 'global_position', 'attitude', 'battery', 'flight_status'];
    let latestTs: number | undefined;
    for (const attr of telemetryAttrs) {
      const ts = timestamps[deviceId]?.[attr];
      if (ts !== undefined && (latestTs === undefined || ts > latestTs)) {
        latestTs = ts;
      }
    }
    return computeDroneFreshness(latestTs, serverNow, FRESHNESS_THRESHOLDS);
  },

  reset() {
    set({ devices: [], selectedDeviceId: null, data: {}, timestamps: {}, videoFreshness: {}, track: {}, alerts: [], panRequest: null, serverNow: Date.now() });
  },
}));
