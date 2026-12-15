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
  EndIncidentRequest,
  EndIncidentResponse,
  LeaveIncidentRequest,
  LeaveIncidentResponse,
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
  EndIncidentRequest,
  EndIncidentResponse,
  LeaveIncidentRequest,
  LeaveIncidentResponse,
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
  };
}

export function generateSessionKey(): string {
  return base64url(randomBytes(32));
}

export function generateParticipantId(): string {
  return randomUUID();
}