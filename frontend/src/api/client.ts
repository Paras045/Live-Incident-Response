import { config } from '../config';

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  sessionKey?: string;
  ownerKey?: string;
}

export async function apiFetch<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.sessionKey) headers['x-session-key'] = opts.sessionKey;
  if (opts.ownerKey) headers['x-owner-key'] = opts.ownerKey;
  const res = await fetch(`${config.apiUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  let json: (T & { error?: string }) | undefined;
  try {
    json = (await res.json()) as T & { error?: string };
  } catch {
    json = undefined;
  }
  if (!res.ok) throw new Error(json?.error ?? `request failed (${res.status})`);
  return json as T;
}

// Incident API types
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
  status: 'live' | 'ended';
}

export interface GetIncidentResponse {
  token: string;
  status: 'live' | 'ended';
  ownerId: string;
  participants: Participant[];
  events: IncidentEvent[];
  createdAt: number;
  endedAt?: number;
  incidentArea?: IncidentArea;
  locationUpdateIntervalMs?: number;
  // Feature 4
  markers?: IncidentMarker[];
  messages?: IncidentMessage[];
  photos?: IncidentPhoto[];
  messageAcks?: Record<string, MessageAck[]>;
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

export interface Participant {
  participantId: string;
  name: string;
  role: 'owner' | 'participant';
  sessionKey: string;
  connected: boolean;
  joinedAt: number;
  leftAt?: number;
  lastConnectedAt?: number;
  lastDisconnectedAt?: number;
  // Location sharing (FR-2.2)
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number;
  locationTimestamp?: number;
  locationSharing?: boolean;
  locationUpdateId?: string;
}

export interface IncidentEvent {
  type: 'joined' | 'left' | 'connected' | 'disconnected' | 'ended' | 'location:started' | 'location:updated' | 'location:stopped' | 'area:updated' | 'marker:added' | 'marker:removed' | 'message:sent' | 'message:ack' | 'photo:added' | 'drone:state' | 'drone:battery' | 'drone:telemetry' | 'simulator:event' | 'participant:silent';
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
  flightStatus?: 'standby' | 'taking_off' | 'in_flight' | 'landing';
  battery?: number;
  latitude?: number;
  longitude?: number;
  height?: number;
  heading?: number;
  simulatorEvent?: 'started' | 'stopped' | 'reset' | 'speed_changed';
  speed?: number;
  lastUpdateAgeMs?: number;
}

export interface IncidentArea {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[][];
  label?: string;
  updatedAt?: number;
  updateId?: string;
}

// Feature 4: Markers
export interface IncidentMarker {
  id: string;
  type: 'Point';
  coordinates: [number, number];
  label: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  updateId: string;
}

// Feature 4: Messages
export type MessageRecipient = 'all' | string;
export interface IncidentMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  recipient: MessageRecipient;
  createdAt: number;
  updateId: string;
}

export interface MessageAck {
  messageId: string;
  participantId: string;
  participantName: string;
  type: 'delivered' | 'seen';
  timestamp: number;
}

// Feature 4: Photos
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

// Incident API functions
export async function startIncident(ownerName: string): Promise<StartIncidentResponse> {
  return apiFetch<StartIncidentResponse>('/api/incidents', { method: 'POST', body: { ownerName } });
}

export async function getIncident(token: string, sessionKey?: string, ownerKey?: string): Promise<GetIncidentResponse> {
  return apiFetch<GetIncidentResponse>(`/api/incidents/${token}`, { sessionKey, ownerKey });
}

export async function joinIncident(
  token: string,
  name: string,
  requestId: string,
  sessionKey?: string
): Promise<JoinIncidentResponse> {
  return apiFetch<JoinIncidentResponse>(`/api/incidents/${token}/join`, {
    method: 'POST',
    body: { name, requestId, sessionKey },
  });
}

export async function leaveIncident(token: string, participantId: string, sessionKey: string): Promise<LeaveIncidentResponse> {
  return apiFetch<LeaveIncidentResponse>(`/api/incidents/${token}/leave`, {
    method: 'POST',
    body: { participantId, sessionKey },
  });
}

export async function endIncident(token: string, ownerKey: string): Promise<EndIncidentResponse> {
  return apiFetch<EndIncidentResponse>(`/api/incidents/${token}/end`, {
    method: 'POST',
    body: { ownerKey },
  });
}

// Location API
export interface UpdateLocationRequest {
  latitude: number;
  longitude: number;
  accuracy: number;
  updateId: string;
}

export interface UpdateLocationResponse {
  ok: true;
}

export async function updateLocation(
  token: string,
  latitude: number,
  longitude: number,
  accuracy: number,
  updateId: string,
  sessionKey?: string
): Promise<UpdateLocationResponse> {
  return apiFetch<UpdateLocationResponse>(`/api/incidents/${token}/location`, {
    method: 'POST',
    body: { latitude, longitude, accuracy, updateId },
    sessionKey,
  });
}

// Area API
export interface UpdateAreaRequest {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[][];
  label?: string;
  updateId: string;
}

export interface UpdateAreaResponse {
  ok: true;
}

export async function updateArea(
  token: string,
  type: 'Point' | 'LineString' | 'Polygon',
  coordinates: number[][],
  updateId: string,
  ownerKey?: string,
  label?: string
): Promise<UpdateAreaResponse> {
  return apiFetch<UpdateAreaResponse>(`/api/incidents/${token}/area`, {
    method: 'POST',
    body: { type, coordinates, label, updateId },
    ownerKey,
  });
}

// Feature 4: Marker API
export interface AddMarkerRequest {
  coordinates: [number, number];
  label: string;
  updateId: string;
}

export interface AddMarkerResponse {
  ok: true;
  markerId: string;
}

export async function addMarker(
  token: string,
  coordinates: [number, number],
  label: string,
  updateId: string,
  sessionKey?: string
): Promise<AddMarkerResponse> {
  return apiFetch<AddMarkerResponse>(`/api/incidents/${token}/marker`, {
    method: 'POST',
    body: { coordinates, label, updateId },
    sessionKey,
  });
}

export interface RemoveMarkerRequest {
  updateId?: string;
}

export interface RemoveMarkerResponse {
  ok: true;
}

export async function removeMarker(
  token: string,
  markerId: string,
  sessionKey?: string,
  updateId?: string
): Promise<RemoveMarkerResponse> {
  return apiFetch<RemoveMarkerResponse>(`/api/incidents/${token}/marker/${markerId}`, {
    method: 'DELETE',
    body: { updateId },
    sessionKey,
  });
}

// Feature 4: Message API
export interface SendMessageRequest {
  text: string;
  recipient: MessageRecipient;
  updateId: string;
}

export interface SendMessageResponse {
  ok: true;
  messageId: string;
}

export async function sendMessage(
  token: string,
  text: string,
  recipient: MessageRecipient,
  updateId: string,
  sessionKey?: string
): Promise<SendMessageResponse> {
  return apiFetch<SendMessageResponse>(`/api/incidents/${token}/message`, {
    method: 'POST',
    body: { text, recipient, updateId },
    sessionKey,
  });
}

export interface AckMessageRequest {
  type: 'delivered' | 'seen';
  updateId: string;
}

export interface AckMessageResponse {
  ok: true;
}

export async function ackMessage(
  token: string,
  messageId: string,
  type: 'delivered' | 'seen',
  updateId: string,
  sessionKey?: string
): Promise<AckMessageResponse> {
  return apiFetch<AckMessageResponse>(`/api/incidents/${token}/message/${messageId}/ack`, {
    method: 'POST',
    body: { type, updateId },
    sessionKey,
  });
}

// Feature 4: Photo API
export interface AddPhotoRequest {
  dataUrl: string;
  thumbnailUrl: string;
  latitude?: number;
  longitude?: number;
  label?: string;
  updateId: string;
}

export interface AddPhotoResponse {
  ok: true;
  photoId: string;
}

export async function addPhoto(
  token: string,
  dataUrl: string,
  thumbnailUrl: string,
  updateId: string,
  sessionKey?: string,
  latitude?: number,
  longitude?: number,
  label?: string
): Promise<AddPhotoResponse> {
  return apiFetch<AddPhotoResponse>(`/api/incidents/${token}/photo`, {
    method: 'POST',
    body: { dataUrl, thumbnailUrl, latitude, longitude, label, updateId },
    sessionKey,
  });
}

// Feature 5: History API
export interface GetIncidentHistoryResponse {
  token: string;
  status: 'live' | 'ended';
  ownerId: string;
  participants: Participant[];
  events: IncidentEvent[];
  createdAt: number;
  endedAt?: number;
  serverNow: number;
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  photos: IncidentPhoto[];
  messageAcks: Record<string, MessageAck[]>;
  incidentArea: IncidentArea | null;
}

export async function getIncidentHistory(
  token: string,
  ownerKey?: string,
  sessionKey?: string
): Promise<GetIncidentHistoryResponse> {
  return apiFetch<GetIncidentHistoryResponse>(`/api/incidents/${token}/history`, {
    ownerKey,
    sessionKey,
  });
}
