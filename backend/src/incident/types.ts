import type {
  Incident,
  Participant,
  IncidentEvent,
  IncidentStatus,
  IncidentEventType,
  ParticipantRole,
  StartIncidentRequest,
  StartIncidentResponse,
  JoinIncidentRequest,
  JoinIncidentResponse,
  GetIncidentResponse,
  GetIncidentHistoryResponse,
  EndIncidentRequest,
  EndIncidentResponse,
  LeaveIncidentRequest,
  LeaveIncidentResponse,
  // Feature 4
  IncidentMarker,
  IncidentMessage,
  IncidentPhoto,
  MessageAck,
  MessageRecipient,
  // Feature 5
  DroneStateEvent,
  DroneBatteryEvent,
  SimulatorEvent,
  ParticipantSilentEvent,
} from '@cockpit/protocol';
import { createHash, randomBytes, randomUUID } from 'crypto';

export type {
  Incident,
  Participant,
  IncidentEvent,
  IncidentStatus,
  IncidentEventType,
  ParticipantRole,
  StartIncidentRequest,
  StartIncidentResponse,
  JoinIncidentRequest,
  JoinIncidentResponse,
  GetIncidentResponse,
  GetIncidentHistoryResponse,
  EndIncidentRequest,
  EndIncidentResponse,
  LeaveIncidentRequest,
  LeaveIncidentResponse,
  // Feature 4
  IncidentMarker,
  IncidentMessage,
  IncidentPhoto,
  MessageAck,
  MessageRecipient,
  // Feature 5
  DroneStateEvent,
  DroneBatteryEvent,
  SimulatorEvent,
  ParticipantSilentEvent,
};

export interface StoredParticipant extends Participant {
  socketId?: string;
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number;
  locationSharing?: boolean;
  locationUpdateId?: string;
  locationLastUpdated?: number;
}

export interface StoredIncident extends Incident {
  participants: Map<string, StoredParticipant>;
  // Feature 4: Ensure these are Maps (not plain objects) for server storage
  markers: Map<string, IncidentMarker>;
  messages: Map<string, IncidentMessage>;
  photos: Map<string, IncidentPhoto>;
  messageAcks: Map<string, MessageAck[]>;
}

// Feature 4: API Request/Response types
export interface AddMarkerRequest {
  coordinates: [number, number];
  label: string;
  updateId: string;
}

export interface AddMarkerResponse {
  ok: true;
  markerId: string;
}

export interface RemoveMarkerRequest {
  updateId?: string;
}

export interface RemoveMarkerResponse {
  ok: true;
}

export interface SendMessageRequest {
  text: string;
  recipient: MessageRecipient;
  updateId: string;
}

export interface SendMessageResponse {
  ok: true;
  messageId: string;
}

export interface AckMessageRequest {
  type: 'delivered' | 'seen';
  updateId: string;
}

export interface AckMessageResponse {
  ok: true;
}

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

function base64url(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

export function createIncident(ownerName: string): StoredIncident {
  const token = base64url(randomBytes(32));
  const ownerKey = base64url(randomBytes(32));
  const participantId = randomUUID();
  const sessionKey = base64url(randomBytes(32));
  const now = Date.now();

  const owner: StoredParticipant = {
    participantId,
    name: ownerName,
    role: 'owner',
    sessionKey,
    connected: true,
    joinedAt: now,
    lastConnectedAt: now,
  };

  return {
    token,
    ownerKey,
    status: 'live',
    ownerId: participantId,
    participants: new Map([[participantId, owner]]),
    events: [
      {
        type: 'joined',
        participantId,
        participantName: ownerName,
        timestamp: now,
      },
      {
        type: 'connected',
        participantId,
        participantName: ownerName,
        timestamp: now,
      },
    ],
    createdAt: now,
    processedRequestIds: new Set(),
    // Feature 4: Initialize empty maps
    markers: new Map(),
    messages: new Map(),
    photos: new Map(),
    messageAcks: new Map(),
  };
}

export function generateSessionKey(): string {
  return base64url(randomBytes(32));
}

export function generateParticipantId(): string {
  return randomUUID();
}