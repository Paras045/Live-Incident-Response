export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults only: one drone, or every drone when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

// ===== Incident Lifecycle Types =====

export type IncidentStatus = 'live' | 'ended';

export type IncidentEventType =
  | 'joined'
  | 'left'
  | 'connected'
  | 'disconnected'
  | 'ended'
  | 'location:started'
  | 'location:updated'
  | 'location:stopped'
  | 'area:updated'
  // Feature 4: Markers + Photos + Chat
  | 'marker:added'
  | 'marker:removed'
  | 'message:sent'
  | 'message:ack'
  | 'photo:added'
  // Feature 5: Drone & Simulator events for full history
  | 'drone:state'
  | 'drone:battery'
  | 'drone:telemetry'
  | 'simulator:event'
  | 'participant:silent';

export type ParticipantRole = 'owner' | 'participant';

// Feature 4: Marker (point only)
export interface IncidentMarker {
  id: string;
  type: 'Point';
  coordinates: [number, number]; // [lon, lat]
  label: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  updateId: string;
}

// Feature 4: Message
export type MessageRecipient = 'all' | string; // 'all' or participantId
export interface IncidentMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  recipient: MessageRecipient;
  createdAt: number;
  updateId: string;
}

// Feature 4: Message Acknowledgement
export interface MessageAck {
  messageId: string;
  participantId: string;
  participantName: string;
  type: 'delivered' | 'seen';
  timestamp: number;
}

// Feature 4: Photo (compressed base64 dataUrl)
export interface IncidentPhoto {
  id: string;
  authorId: string;
  authorName: string;
  dataUrl: string;
  thumbnailUrl: string;
  latitude?: number;
  longitude?: number;
  label?: string;
  createdAt: number;
  updateId: string;
}

export interface IncidentEvent {
  type: IncidentEventType;
  participantId: string;
  participantName: string;
  timestamp: number;
  // Feature 4 payloads
  markerId?: string;
  messageId?: string;
  ackType?: 'delivered' | 'seen';
  photoId?: string;
  // Feature 5 payloads
  droneId?: string;
  flightStatus?: import('./index').FlightStatus;
  battery?: number;
  latitude?: number;
  longitude?: number;
  height?: number;
  heading?: number;
  simulatorEvent?: 'started' | 'stopped' | 'reset' | 'speed_changed';
  speed?: number;
}

export interface DroneStateEvent {
  type: 'drone:state';
  participantId: 'system';
  participantName: 'System';
  timestamp: number;
  droneId: string;
  flightStatus: FlightStatus;
  battery: number;
  latitude?: number;
  longitude?: number;
  height?: number;
  heading?: number;
}

export interface DroneBatteryEvent {
  type: 'drone:battery';
  participantId: 'system';
  participantName: 'System';
  timestamp: number;
  droneId: string;
  battery: number;
  latitude?: number;
  longitude?: number;
}

export interface SimulatorEvent {
  type: 'simulator:event';
  participantId: 'system';
  participantName: 'System';
  timestamp: number;
  event: 'started' | 'stopped' | 'reset' | 'speed_changed';
  speed?: number;
}

export interface ParticipantSilentEvent {
  type: 'participant:silent';
  participantId: string;
  participantName: string;
  timestamp: number;
  lastUpdateAgeMs: number;
}

export interface Participant {
  participantId: string;
  name: string;
  role: ParticipantRole;
  sessionKey: string;
  connected: boolean;
  joinedAt: number;
  leftAt?: number;
  lastConnectedAt?: number;
  lastDisconnectedAt?: number;
  // Location sharing (FR-2.2)
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number;      // meters
  locationTimestamp?: number;     // server time of last update
  locationSharing?: boolean;      // actively sharing
  locationUpdateId?: string;      // for idempotency
}

export interface Incident {
  token: string;
  ownerKey: string;
  status: IncidentStatus;
  ownerId: string; // participantId of owner
  participants: Map<string, Participant>; // keyed by participantId
  events: IncidentEvent[];
  createdAt: number;
  endedAt?: number;
  // Idempotency: map of requestId -> participantId for deduplication
  processedRequestIds: Set<string>;
  // Incident area (FR-2.4)
  incidentArea?: {
    type: 'Point' | 'LineString' | 'Polygon';
    coordinates: number[][]; // [lon, lat] per point
    label?: string;
    updatedAt?: number;       // server time
    updateId?: string;        // for idempotency
  };
  // Feature 4: Markers, Messages, Photos
  markers: Map<string, IncidentMarker>;        // keyed by marker id
  messages: Map<string, IncidentMessage>;      // keyed by message id
  photos: Map<string, IncidentPhoto>;          // keyed by photo id
  messageAcks: Map<string, MessageAck[]>;      // keyed by message id -> acks[]
  // Config
  locationUpdateIntervalMs?: number; // default 10000, test 1000
}

export interface StartIncidentRequest {
  ownerName: string;
}

export interface StartIncidentResponse {
  token: string;
  ownerKey: string;
  participantId: string;
  sessionKey: string;
}

export interface JoinIncidentRequest {
  name: string;
  requestId: string;
  sessionKey?: string;
}

export interface JoinIncidentResponse {
  participantId: string;
  sessionKey: string;
  token: string;
  status: IncidentStatus;
}

export interface GetIncidentResponse {
  token: string;
  status: IncidentStatus;
  ownerId: string;
  participants: Participant[];
  events: IncidentEvent[];
  createdAt: number;
  endedAt?: number;
  // Feature 4
  markers?: IncidentMarker[];
  messages?: IncidentMessage[];
  photos?: IncidentPhoto[];
  messageAcks?: Record<string, MessageAck[]>;
}

export interface GetIncidentHistoryResponse {
  token: string;
  status: IncidentStatus;
  ownerId: string;
  participants: Participant[];
  events: IncidentEvent[];
  createdAt: number;
  endedAt?: number;
  serverNow: number;
  // Feature 4 & 5: Full data for review
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  photos: IncidentPhoto[];
  messageAcks: Record<string, MessageAck[]>;
  incidentArea: {
    type: 'Point' | 'LineString' | 'Polygon';
    coordinates: number[][];
    label?: string;
    updatedAt?: number;
    updateId?: string;
  } | null;
}

export interface EndIncidentRequest {
  ownerKey: string;
}

export interface EndIncidentResponse {
  ok: true;
}

export interface LeaveIncidentRequest {
  participantId: string;
  sessionKey: string;
}

export interface LeaveIncidentResponse {
  ok: true;
}

// Socket events for incident namespace
export const INCIDENT_SOCKET_EVENTS = {
  PARTICIPANT_JOINED: 'participant:joined',
  PARTICIPANT_LEFT: 'participant:left',
  PARTICIPANT_CONNECTED: 'participant:connected',
  PARTICIPANT_DISCONNECTED: 'participant:disconnected',
  INCIDENT_ENDED: 'incident:ended',
  PARTICIPANT_LIST: 'participant:list',
  PARTICIPANT_MOVED: 'participant:moved',
  INCIDENT_AREA: 'incident:area',
  INCIDENT_SNAPSHOT: 'incident:snapshot',
  ERROR: 'error',
  // Feature 4
  MARKER_ADDED: 'marker:added',
  MARKER_REMOVED: 'marker:removed',
  MESSAGE_SENT: 'message:sent',
  MESSAGE_ACK: 'message:ack',
  PHOTO_ADDED: 'photo:added',
} as const;

export type IncidentSocketEvent =
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_JOINED; data: Participant }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_LEFT; data: { participantId: string; name: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_CONNECTED; data: { participantId: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_DISCONNECTED; data: { participantId: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.INCIDENT_ENDED; data: { endedAt: number } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST; data: Participant[] }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_MOVED; data: { participantId: string; latitude: number; longitude: number; accuracy: number; locationTimestamp: number; locationUpdateId?: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.INCIDENT_AREA; data: { type: 'Point' | 'LineString' | 'Polygon'; coordinates: number[][]; label?: string; updatedAt: number; updateId?: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.INCIDENT_SNAPSHOT; data: {
      serverNow: number;
      incidentArea: { type: 'Point' | 'LineString' | 'Polygon'; coordinates: number[][]; label?: string; updatedAt: number; updateId?: string } | null;
      participants: Array<Participant & { latitude?: number; longitude?: number; locationAccuracy?: number; locationSharing?: boolean; locationUpdateId?: string; locationLastUpdated?: number }>;
      markers: IncidentMarker[];
      messages: IncidentMessage[];
      photos: IncidentPhoto[];
      messageAcks: Record<string, MessageAck[]>;
    } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.ERROR; data: { code: string; message: string } }
  // Feature 4
  | { event: typeof INCIDENT_SOCKET_EVENTS.MARKER_ADDED; data: IncidentMarker }
  | { event: typeof INCIDENT_SOCKET_EVENTS.MARKER_REMOVED; data: { markerId: string; authorId: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.MESSAGE_SENT; data: IncidentMessage }
  | { event: typeof INCIDENT_SOCKET_EVENTS.MESSAGE_ACK; data: MessageAck }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PHOTO_ADDED; data: IncidentPhoto };

// ===== Freshness (NFR 8.1) =====
// Single threshold config used for both participants and drones.
// Input: last update age in ms (server time - lastUpdateMs)
// Output: FreshnessState

export type FreshnessState = 'Live' | 'Delayed' | 'Stale' | 'Disconnected' | 'Unavailable';

export const FRESHNESS_THRESHOLDS = {
  live: 5000,      // < 5s
  delayed: 15000,  // < 15s
  stale: 60000,    // < 60s
  // >= 60s = Disconnected, no data = Unavailable
} as const;

export const LOW_BATTERY_THRESHOLD = 20; // percent

export interface FreshnessThresholds {
  live: number;
  delayed: number;
  stale: number;
}

/** Compute freshness state from last update age. Pure function. */
export function computeFreshness(
  lastUpdateMs: number | undefined,
  nowMs: number,
  thresholds: FreshnessThresholds = FRESHNESS_THRESHOLDS
): FreshnessState {
  if (lastUpdateMs === undefined || lastUpdateMs === null) return 'Unavailable';
  const age = nowMs - lastUpdateMs;
  if (age < thresholds.live) return 'Live';
  if (age < thresholds.delayed) return 'Delayed';
  if (age < thresholds.stale) return 'Stale';
  return 'Disconnected';
}

/** Helper: compute freshness for a drone attribute (uses simulator timestamp). */
export function computeDroneFreshness(
  lastPayloadTimestamp: number | undefined,
  nowMs: number,
  thresholds: FreshnessThresholds = FRESHNESS_THRESHOLDS
): FreshnessState {
  return computeFreshness(lastPayloadTimestamp, nowMs, thresholds);
}

/** Helper: compute freshness for a participant location. */
export function computeParticipantFreshness(
  locationTimestamp: number | undefined,
  nowMs: number,
  thresholds: FreshnessThresholds = FRESHNESS_THRESHOLDS
): FreshnessState {
  return computeFreshness(locationTimestamp, nowMs, thresholds);
}
