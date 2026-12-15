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
  type: 'joined' | 'left' | 'connected' | 'disconnected' | 'ended' | 'location:started' | 'location:updated' | 'location:stopped' | 'area:updated';
  participantId: string;
  participantName: string;
  timestamp: number;
}

export interface IncidentArea {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[][];
  label?: string;
  updatedAt?: number;
  updateId?: string;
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
