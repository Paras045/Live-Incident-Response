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
}

export interface IncidentEvent {
  type: 'joined' | 'left' | 'connected' | 'disconnected' | 'ended';
  participantId: string;
  participantName: string;
  timestamp: number;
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
