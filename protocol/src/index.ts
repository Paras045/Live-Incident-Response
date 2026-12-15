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
  | 'ended';

export type ParticipantRole = 'owner' | 'participant';

export interface IncidentEvent {
  type: IncidentEventType;
  participantId: string;
  participantName: string;
  timestamp: number;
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
  ERROR: 'error',
} as const;

export type IncidentSocketEvent =
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_JOINED; data: Participant }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_LEFT; data: { participantId: string; name: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_CONNECTED; data: { participantId: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_DISCONNECTED; data: { participantId: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.INCIDENT_ENDED; data: { endedAt: number } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST; data: Participant[] }
  | { event: typeof INCIDENT_SOCKET_EVENTS.ERROR; data: { code: string; message: string } };
