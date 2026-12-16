import { Router, type Router as ExpressRouter } from 'express';
import type { Server as SocketIOServer, Namespace } from 'socket.io';
import type {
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
  Incident,
  Participant,
  IncidentEvent,
  IncidentStatus,
  // Feature 4
  IncidentMarker,
  IncidentMessage,
  IncidentPhoto,
  MessageAck,
  INCIDENT_SOCKET_EVENTS,
} from '@cockpit/protocol';
import { INCIDENT_SOCKET_EVENTS as INCIDENT_SOCKET_EVENTS_VAL } from '@cockpit/protocol';
import { incidentStore } from './store.js';
import type { StoredParticipant, StoredIncident } from './types.js';
import { randomUUID } from 'crypto';
import { isBugActive } from '../control/bugs.js';
import {
  type Participant as ProtocolParticipant,
} from '@cockpit/protocol';

// Request/Response types for location and area
interface UpdateLocationRequest {
  latitude: number;
  longitude: number;
  accuracy: number;
  updateId: string;
}

interface UpdateLocationResponse {
  ok: true;
}

interface UpdateAreaRequest {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[][];
  label?: string;
  updateId: string;
}

interface UpdateAreaResponse {
  ok: true;
}

// Feature 4: Marker, Message, Photo, Ack request/response types
interface AddMarkerRequest {
  coordinates: [number, number];
  label: string;
  updateId: string;
}

interface AddMarkerResponse {
  ok: true;
  markerId: string;
}

interface SendMessageRequest {
  text: string;
  recipient: 'all' | string;
  updateId: string;
}

interface SendMessageResponse {
  ok: true;
  messageId: string;
}

interface AckMessageRequest {
  type: 'delivered' | 'seen';
  updateId: string;
}

interface AckMessageResponse {
  ok: true;
}

interface AddPhotoRequest {
  dataUrl: string;
  thumbnailUrl: string;
  latitude?: number;
  longitude?: number;
  label?: string;
  updateId: string;
}

interface AddPhotoResponse {
  ok: true;
  photoId: string;
}

function getIncidentNamespace(io: SocketIOServer, token: string): Namespace | undefined {
  // Find the namespace for this incident
  const nsp = io.of(`/incident/${token}`);
  console.log('[router] getIncidentNamespace:', token, 'namespace:', nsp.name, 'connected sockets:', nsp.sockets.size);
  return nsp;
}

function toProtocolParticipant(p: any): ProtocolParticipant {
  return {
    participantId: p.participantId,
    name: p.name,
    role: p.role,
    sessionKey: p.sessionKey,
    connected: p.connected,
    joinedAt: p.joinedAt,
    leftAt: p.leftAt,
    lastConnectedAt: p.lastConnectedAt,
    lastDisconnectedAt: p.lastDisconnectedAt,
    // Location fields
    latitude: p.latitude,
    longitude: p.longitude,
    locationAccuracy: p.locationAccuracy,
    locationTimestamp: p.locationTimestamp,
    locationSharing: p.locationSharing,
    locationUpdateId: p.locationUpdateId,
  };
}

export function createIncidentRouter(io: SocketIOServer): ExpressRouter {
  const router = Router();

  function proxy<T>(res: import('express').Response, fn: () => Promise<T> | T): void {
    try {
      const result = fn();
      Promise.resolve(result)
        .then((r) => { if (!res.headersSent) res.json(r); })
        .catch((e) => {
          if (res.headersSent) return;
          const message = (e as Error).message;
          // Map specific error messages to HTTP status codes
          if (message === 'NOT_FOUND') { res.status(404).json({ error: 'Not found' }); return; }
          if (message === 'UNAUTHORIZED') { res.status(401).json({ error: 'Unauthorized' }); return; }
          if (message === 'FORBIDDEN') { res.status(403).json({ error: 'Forbidden' }); return; }
          if (message === 'GONE') { res.status(410).json({ error: 'Gone' }); return; }
          if (message === 'JOIN_FAILED') { res.status(500).json({ error: 'Join failed' }); return; }
          res.status(502).json({ error: message });
        });
    } catch (e) {
      if (res.headersSent) return;
      const message = (e as Error).message;
      if (message === 'NOT_FOUND') { res.status(404).json({ error: 'Not found' }); return; }
      if (message === 'UNAUTHORIZED') { res.status(401).json({ error: 'Unauthorized' }); return; }
      if (message === 'FORBIDDEN') { res.status(403).json({ error: 'Forbidden' }); return; }
      if (message === 'GONE') { res.status(410).json({ error: 'Gone' }); return; }
      if (message === 'JOIN_FAILED') { res.status(500).json({ error: 'Join failed' }); return; }
      res.status(502).json({ error: message });
    }
  }

  /** Extract sessionKey from Authorization header (Bearer) or x-session-key header. */
  function getSessionKey(req: import('express').Request): string | undefined {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return req.headers['x-session-key'] as string | undefined;
  }

  /** Extract ownerKey from x-owner-key header. */
  function getOwnerKey(req: import('express').Request): string | undefined {
    return req.headers['x-owner-key'] as string | undefined;
  }

  /** POST /api/incidents - Start a new incident */
  router.post('/', (req, res) => {
    const body = req.body as StartIncidentRequest;
    if (!body?.ownerName || typeof body.ownerName !== 'string' || body.ownerName.trim().length === 0) {
      return res.status(400).json({ error: 'ownerName is required' });
    }
    proxy(res, () => {
      const incident = incidentStore.start(body.ownerName.trim());
      const owner = incident.participants.get(incident.ownerId);
      const response: StartIncidentResponse = {
        token: incident.token,
        ownerKey: incident.ownerKey,
        participantId: incident.ownerId,
        sessionKey: owner?.sessionKey ?? '',
      };
      return response;
    });
  });

  /** GET /api/incidents/:token - Get incident data (requires sessionKey or ownerKey) */
  router.get('/:token', (req, res) => {
    const { token } = req.params;
    console.log('[router GET] Headers:', { sessionKey: req.headers['x-session-key'], ownerKey: req.headers['x-owner-key'] });
    const sessionKey = getSessionKey(req);
    const ownerKey = getOwnerKey(req);
    console.log('[router GET] Extracted:', { sessionKey, ownerKey });

    proxy(res, async () => {
      const incident = incidentStore.get(token);
      if (!incident) {
        throw new Error('NOT_FOUND');
      }

      // If ownerKey provided but doesn't match this incident, return FORBIDDEN
      if (ownerKey && incident.ownerKey !== ownerKey) {
        throw new Error('FORBIDDEN');
      }

      const authResult = incidentStore.getWithAuth(token, sessionKey, ownerKey);
      if (!authResult) {
        if (incident.status === 'ended') {
          throw new Error('GONE'); // 410 - ended, requires ownerKey
        }
        throw new Error('UNAUTHORIZED'); // 401 - live, requires sessionKey or ownerKey
      }

      const participants: Participant[] = Array.from(incident.participants.values()).map((p) => ({
        participantId: p.participantId,
        name: p.name,
        role: p.role,
        sessionKey: p.sessionKey,
        connected: p.connected,
        joinedAt: p.joinedAt,
        leftAt: p.leftAt,
        lastConnectedAt: p.lastConnectedAt,
        lastDisconnectedAt: p.lastDisconnectedAt,
        // Location fields
        latitude: p.latitude,
        longitude: p.longitude,
        locationAccuracy: p.locationAccuracy,
        locationTimestamp: p.locationTimestamp,
        locationSharing: p.locationSharing,
        locationUpdateId: p.locationUpdateId,
      }));

      // Feature 4: Include markers, messages, photos, messageAcks
      const markers: IncidentMarker[] = Array.from(incident.markers.values());
      const messages: IncidentMessage[] = Array.from(incident.messages.values());
      const photos: IncidentPhoto[] = Array.from(incident.photos.values());
      const messageAcks: Record<string, MessageAck[]> = {};
      for (const [messageId, acks] of incident.messageAcks.entries()) {
        messageAcks[messageId] = acks;
      }

      const response: GetIncidentResponse = {
        token: incident.token,
        status: incident.status,
        ownerId: incident.ownerId,
        participants,
        events: incident.events,
        createdAt: incident.createdAt,
        endedAt: incident.endedAt,
        // Feature 4
        markers,
        messages,
        photos,
        messageAcks,
      };
      return response;
    });
  });

  /** GET /api/incidents/:token/history - Get full incident history for review (ownerKey for ended, sessionKey/ownerKey for live) */
  router.get('/:token/history', (req, res) => {
    const { token } = req.params;
    const sessionKey = getSessionKey(req);
    const ownerKey = getOwnerKey(req);

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');

      // For ended incidents, require ownerKey
      if (incident.status === 'ended') {
        if (!ownerKey || incident.ownerKey !== ownerKey) {
          throw new Error('FORBIDDEN'); // ownerKey required for review
        }
      } else {
        // For live incidents, require sessionKey or ownerKey
        const authResult = incidentStore.getWithAuth(token, sessionKey, ownerKey);
        if (!authResult) {
          throw new Error('UNAUTHORIZED');
        }
      }

      const participants: Participant[] = Array.from(incident.participants.values()).map((p) => ({
        participantId: p.participantId,
        name: p.name,
        role: p.role,
        sessionKey: p.sessionKey,
        connected: p.connected,
        joinedAt: p.joinedAt,
        leftAt: p.leftAt,
        lastConnectedAt: p.lastConnectedAt,
        lastDisconnectedAt: p.lastDisconnectedAt,
        latitude: p.latitude,
        longitude: p.longitude,
        locationAccuracy: p.locationAccuracy,
        locationTimestamp: p.locationTimestamp,
        locationSharing: p.locationSharing,
        locationUpdateId: p.locationUpdateId,
      }));

      const markers: IncidentMarker[] = Array.from(incident.markers.values());
      const messages: IncidentMessage[] = Array.from(incident.messages.values());
      const photos: IncidentPhoto[] = Array.from(incident.photos.values());
      const messageAcks: Record<string, MessageAck[]> = {};
      for (const [messageId, acks] of incident.messageAcks.entries()) {
        messageAcks[messageId] = acks;
      }

      const response: GetIncidentHistoryResponse = {
        token: incident.token,
        status: incident.status,
        ownerId: incident.ownerId,
        participants,
        events: incident.events,
        createdAt: incident.createdAt,
        endedAt: incident.endedAt,
        serverNow: Date.now(),
        markers,
        messages,
        photos,
        messageAcks,
        incidentArea: incident.incidentArea ?? null,
      };
      return response;
    });
  });

  /** GET /api/incidents - List all incidents (no auth required) */
  router.get('/', (req, res) => {
    proxy(res, () => {
      const incidents = incidentStore.getAll();
      const response = {
        incidents: incidents.map((incident) => ({
          token: incident.token,
          status: incident.status,
          ownerId: incident.ownerId,
          createdAt: incident.createdAt,
          endedAt: incident.endedAt,
          participantCount: incident.participants.size,
          // Feature 4: Include summary of markers, messages, photos
          markers: Array.from(incident.markers.values()).map((m) => ({
            id: m.id,
            label: m.label,
            authorId: m.authorId,
            createdAt: m.createdAt,
          })),
          messages: Array.from(incident.messages.values()).map((m) => ({
            id: m.id,
            authorId: m.authorId,
            recipient: m.recipient,
            createdAt: m.createdAt,
          })),
          photos: Array.from(incident.photos.values()).map((p) => ({
            id: p.id,
            authorId: p.authorId,
            label: p.label,
            createdAt: p.createdAt,
          })),
        })),
      };
      return response;
    });
  });

  /** GET /api/incidents/:token/public - Get public incident info (no auth required) */
  router.get('/:token/public', (req, res) => {
    const { token } = req.params;

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) {
        throw new Error('NOT_FOUND');
      }

      // Return only public info - no participants, events, or sensitive data
      const response = {
        token: incident.token,
        status: incident.status,
        ownerId: incident.ownerId,
        createdAt: incident.createdAt,
      };
      return response;
    });
  });

  /** POST /api/incidents/:token/join - Join an incident */
  router.post('/:token/join', (req, res) => {
    const { token } = req.params;
    const body = req.body as JoinIncidentRequest;

    if (!body?.name || typeof body.name !== 'string' || body.name.trim().length === 0) {
      return res.status(400).json({ error: 'name is required' });
    }
    if (!body?.requestId || typeof body.requestId !== 'string') {
      return res.status(400).json({ error: 'requestId is required' });
    }

    proxy(res, () => {
      const result = incidentStore.join(token, body.name.trim(), body.requestId, body.sessionKey);
      if (!result) {
        const incident = incidentStore.get(token);
        if (!incident) throw new Error('NOT_FOUND');
        if (incident.status !== 'live') throw new Error('GONE');
        throw new Error('JOIN_FAILED');
      }

      const { incident: updatedIncident, participant, isReconnect } = result;
      const response: JoinIncidentResponse = {
        participantId: participant.participantId,
        sessionKey: participant.sessionKey,
        token: updatedIncident.token,
        status: updatedIncident.status,
      };
      // Add a custom header to indicate reconnect
      if (isReconnect) {
        res.setHeader('x-reconnect', 'true');
      }

      // Broadcast participant:joined to all sockets in the incident namespace (unless reconnect)
      if (!isReconnect) {
        console.log('[router] Broadcasting PARTICIPANT_JOINED:', participant.participantId);
        const nsp = getIncidentNamespace(io, token);
        if (nsp) {
          nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.PARTICIPANT_JOINED, toProtocolParticipant(participant));
        } else {
          console.log('[router] Namespace not found for token:', token);
        }
      } else {
        // For reconnect, broadcast participant:connected
        const nsp = getIncidentNamespace(io, token);
        if (nsp) {
          nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.PARTICIPANT_CONNECTED, { participantId: participant.participantId });
        }
      }

      return response;
    });
  });

  /** POST /api/incidents/:token/leave - Leave an incident */
  router.post('/:token/leave', (req, res) => {
    const { token } = req.params;
    const body = req.body as LeaveIncidentRequest;

    if (!body?.participantId || !body?.sessionKey) {
      return res.status(400).json({ error: 'participantId and sessionKey are required' });
    }

    proxy(res, () => {
      const incident = incidentStore.leave(token, body.participantId, body.sessionKey);
      if (!incident) {
        const existing = incidentStore.get(token);
        if (!existing) throw new Error('NOT_FOUND');
        throw new Error('UNAUTHORIZED');
      }

      // Broadcast participant:left and participant:disconnected
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.PARTICIPANT_LEFT, { participantId: body.participantId });
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.PARTICIPANT_DISCONNECTED, { participantId: body.participantId });
      }

      const response: LeaveIncidentResponse = { ok: true };
      return response;
    });
  });

  /** POST /api/incidents/:token/end - End an incident (owner only) */
  router.post('/:token/end', (req, res) => {
    const { token } = req.params;
    const body = req.body as EndIncidentRequest;

    if (!body?.ownerKey) {
      return res.status(400).json({ error: 'ownerKey is required' });
    }

    proxy(res, async () => {
      const incident = await incidentStore.end(token, body.ownerKey);
      if (!incident) {
        const existing = incidentStore.get(token);
        if (!existing) throw new Error('NOT_FOUND');
        throw new Error('FORBIDDEN'); // wrong ownerKey
      }

      // Broadcast incident:ended to all sockets in the incident namespace
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.INCIDENT_ENDED, { endedAt: incident.endedAt });
        // Disconnect all sockets in this namespace
        nsp.disconnectSockets(true);
      }

      const response: EndIncidentResponse = { ok: true };
      return response;
    });
  });

  /** POST /api/incidents/:token/location - Update participant location */
  router.post('/:token/location', (req, res) => {
    const { token } = req.params;
    const sessionKey = getSessionKey(req);
    const body = req.body as UpdateLocationRequest;

    if (!sessionKey) {
      return res.status(401).json({ error: 'sessionKey required' });
    }
    if (
      typeof body?.latitude !== 'number' ||
      typeof body?.longitude !== 'number' ||
      typeof body?.accuracy !== 'number' ||
      typeof body?.updateId !== 'string'
    ) {
      return res.status(400).json({ error: 'latitude, longitude, accuracy, updateId required' });
    }
    if (body.latitude < -90 || body.latitude > 90 || body.longitude < -180 || body.longitude > 180) {
      return res.status(400).json({ error: 'invalid coordinates' });
    }
    if (body.accuracy < 0) {
      return res.status(400).json({ error: 'accuracy must be non-negative' });
    }

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.status !== 'live') throw new Error('GONE');

      // Find participant by sessionKey
      let participant: StoredParticipant | undefined;
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          participant = p;
          break;
        }
      }
      if (!participant) throw new Error('UNAUTHORIZED');

      // Idempotency: check updateId
      if (participant.locationUpdateId === body.updateId) {
        return { ok: true } as UpdateLocationResponse;
      }

      const now = Date.now();
      const wasSharing = participant.locationSharing ?? false;
      participant.latitude = body.latitude;
      participant.longitude = body.longitude;
      participant.locationAccuracy = body.accuracy;
      participant.locationTimestamp = now;
      participant.locationSharing = true;
      participant.locationUpdateId = body.updateId;

      // Event log
      incident.events.push({
        type: wasSharing ? 'location:updated' : 'location:started',
        participantId: participant.participantId,
        participantName: participant.name,
        timestamp: now,
      });

      // Broadcast to all sockets
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.PARTICIPANT_MOVED, {
          participantId: participant.participantId,
          latitude: participant.latitude,
          longitude: participant.longitude,
          accuracy: participant.locationAccuracy,
          locationTimestamp: participant.locationTimestamp,
          locationUpdateId: participant.locationUpdateId,
        });
      }

      return { ok: true } as UpdateLocationResponse;
    });
  });

  /** POST /api/incidents/:token/area - Update incident area (owner only) */
  router.post('/:token/area', (req, res) => {
    const { token } = req.params;
    const ownerKey = getOwnerKey(req);
    const body = req.body as UpdateAreaRequest;

    if (!ownerKey) {
      return res.status(401).json({ error: 'ownerKey required' });
    }
    if (
      !body?.type ||
      !['Point', 'LineString', 'Polygon'].includes(body.type) ||
      !Array.isArray(body.coordinates) ||
      typeof body?.updateId !== 'string'
    ) {
      return res.status(400).json({ error: 'type, coordinates, updateId required' });
    }
    // Validate coordinates
    for (const coord of body.coordinates) {
      if (!Array.isArray(coord) || coord.length !== 2 ||
          typeof coord[0] !== 'number' || typeof coord[1] !== 'number' ||
          coord[0] < -180 || coord[0] > 180 || coord[1] < -90 || coord[1] > 90) {
        return res.status(400).json({ error: 'invalid coordinates format' });
      }
    }
    // Minimum points per type
    if (body.type === 'Point' && body.coordinates.length !== 1) {
      return res.status(400).json({ error: 'Point requires exactly 1 coordinate' });
    }
    if (body.type === 'LineString' && body.coordinates.length < 2) {
      return res.status(400).json({ error: 'LineString requires at least 2 coordinates' });
    }
    if (body.type === 'Polygon' && body.coordinates.length < 4) {
      return res.status(400).json({ error: 'Polygon requires at least 4 coordinates (closed ring)' });
    }

    proxy(res, async () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.ownerKey !== ownerKey) throw new Error('FORBIDDEN');
      if (incident.status !== 'live') throw new Error('GONE');

      // Idempotency: check updateId
      if (incident.incidentArea?.updateId === body.updateId) {
        return { ok: true } as UpdateAreaResponse;
      }

      const now = Date.now();
      incident.incidentArea = {
        type: body.type,
        coordinates: body.coordinates,
        label: body.label,
        updatedAt: now,
        updateId: body.updateId,
      };

      // Event log
      incident.events.push({
        type: 'area:updated',
        participantId: incident.ownerId,
        participantName: 'owner',
        timestamp: now,
      });

      // Broadcast to all sockets
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.INCIDENT_AREA, {
          type: incident.incidentArea.type,
          coordinates: incident.incidentArea.coordinates,
          label: incident.incidentArea.label,
          updatedAt: incident.incidentArea.updatedAt,
          updateId: incident.incidentArea.updateId,
        });
      }

      return { ok: true } as UpdateAreaResponse;
    });
  });

  // ===== Feature 4: Markers =====

  /** POST /api/incidents/:token/marker - Add a point marker */
  router.post('/:token/marker', (req, res) => {
    const { token } = req.params;
    const sessionKey = getSessionKey(req);
    const body = req.body as AddMarkerRequest;

    if (!sessionKey) {
      return res.status(401).json({ error: 'sessionKey required' });
    }
    if (
      !Array.isArray(body?.coordinates) ||
      body.coordinates.length !== 2 ||
      typeof body.coordinates[0] !== 'number' ||
      typeof body.coordinates[1] !== 'number' ||
      typeof body?.label !== 'string' ||
      body.label.trim().length === 0 ||
      body.label.length > 50 ||
      typeof body?.updateId !== 'string'
    ) {
      return res.status(400).json({ error: 'coordinates [lon,lat], label (1-50 chars), updateId required' });
    }
    if (body.coordinates[0] < -180 || body.coordinates[0] > 180 || body.coordinates[1] < -90 || body.coordinates[1] > 90) {
      return res.status(400).json({ error: 'invalid coordinates' });
    }

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.status !== 'live') throw new Error('GONE');

      // Find participant by sessionKey
      let participant: StoredParticipant | undefined;
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          participant = p;
          break;
        }
      }
      if (!participant) throw new Error('UNAUTHORIZED');

      // Idempotency: check updateId
      if (incident.processedRequestIds.has(body.updateId)) {
        // Find existing marker with this updateId
        for (const m of incident.markers.values()) {
          if (m.updateId === body.updateId) {
            return { ok: true, markerId: m.id } as AddMarkerResponse;
          }
        }
      }

      const now = Date.now();
      const markerId = randomUUID();
      const marker: IncidentMarker = {
        id: markerId,
        type: 'Point',
        coordinates: body.coordinates,
        label: body.label.trim(),
        authorId: participant.participantId,
        authorName: participant.name,
        createdAt: now,
        updateId: body.updateId,
      };

      incident.markers.set(markerId, marker);
      incident.processedRequestIds.add(body.updateId);

      // Event log
      const authorId = isBugActive('BUG_HISTORY_WRONG_AUTHOR') ? incident.ownerId : participant.participantId;
      const authorName = isBugActive('BUG_HISTORY_WRONG_AUTHOR') ? (incident.participants.get(incident.ownerId)?.name ?? 'owner') : participant.name;

      incident.events.push({
        type: 'marker:added',
        participantId: authorId,
        participantName: authorName,
        timestamp: now,
        markerId,
      });

      // Broadcast to all sockets
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.MARKER_ADDED, marker);
      }

      return { ok: true, markerId } as AddMarkerResponse;
    });
  });

  /** DELETE /api/incidents/:token/marker/:markerId - Remove a marker (author only) */
  router.delete('/:token/marker/:markerId', (req, res) => {
    const { token, markerId } = req.params;
    const sessionKey = getSessionKey(req);
    const body = req.body as { updateId?: string }; // optional for idempotency

    if (!sessionKey) {
      return res.status(401).json({ error: 'sessionKey required' });
    }

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.status !== 'live') throw new Error('GONE');

      // Find participant by sessionKey
      let participant: StoredParticipant | undefined;
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          participant = p;
          break;
        }
      }
      if (!participant) throw new Error('UNAUTHORIZED');

      const marker = incident.markers.get(markerId);
      if (!marker) throw new Error('NOT_FOUND');

      // Only author can delete
      if (marker.authorId !== participant.participantId) {
        throw new Error('FORBIDDEN');
      }

      // Idempotency (optional): check updateId if provided
      if (body?.updateId && incident.processedRequestIds.has(body.updateId)) {
        if (!incident.markers.has(markerId)) {
          return { ok: true } as { ok: true };
        }
      }

      incident.markers.delete(markerId);
      if (body?.updateId) incident.processedRequestIds.add(body.updateId);

      const now = Date.now();

      // Event log
      incident.events.push({
        type: 'marker:removed',
        participantId: participant.participantId,
        participantName: participant.name,
        timestamp: now,
        markerId,
      });

      // Broadcast to all sockets
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.MARKER_REMOVED, { markerId, authorId: participant.participantId });
      }

      return { ok: true };
    });
  });

  // ===== Feature 4: Messages =====

  /** POST /api/incidents/:token/message - Send a message */
  router.post('/:token/message', (req, res) => {
    const { token } = req.params;
    const sessionKey = getSessionKey(req);
    const body = req.body as SendMessageRequest;

    if (!sessionKey) {
      return res.status(401).json({ error: 'sessionKey required' });
    }
    if (
      typeof body?.text !== 'string' ||
      body.text.trim().length === 0 ||
      body.text.length > 280 ||
      (body.recipient !== 'all' && typeof body.recipient !== 'string') ||
      typeof body?.updateId !== 'string'
    ) {
      return res.status(400).json({ error: 'text (1-280 chars), recipient (all|participantId), updateId required' });
    }

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.status !== 'live') throw new Error('GONE');

      // Find participant by sessionKey
      let participant: StoredParticipant | undefined;
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          participant = p;
          break;
        }
      }
      if (!participant) throw new Error('UNAUTHORIZED');

      // Validate recipient if not 'all'
      if (body.recipient !== 'all') {
        const recipient = incident.participants.get(body.recipient);
        if (!recipient) {
          throw new Error('NOT_FOUND');
        }
      }

      // Idempotency: check updateId
      if (incident.processedRequestIds.has(body.updateId)) {
        for (const m of incident.messages.values()) {
          if (m.updateId === body.updateId) {
            return { ok: true, messageId: m.id } as SendMessageResponse;
          }
        }
      }

      const now = Date.now();
      const messageId = randomUUID();
      const message: IncidentMessage = {
        id: messageId,
        authorId: participant.participantId,
        authorName: participant.name,
        text: body.text.trim(),
        recipient: body.recipient,
        createdAt: now,
        updateId: body.updateId,
      };

      incident.messages.set(messageId, message);
      incident.processedRequestIds.add(body.updateId);

      // Event log
      const authorId = isBugActive('BUG_HISTORY_WRONG_AUTHOR') ? incident.ownerId : participant.participantId;
      const authorName = isBugActive('BUG_HISTORY_WRONG_AUTHOR') ? (incident.participants.get(incident.ownerId)?.name ?? 'owner') : participant.name;

      incident.events.push({
        type: 'message:sent',
        participantId: authorId,
        participantName: authorName,
        timestamp: now,
        messageId,
      });

      // Broadcast to all sockets (if 'all') or to sender + recipient rooms
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        if (body.recipient === 'all') {
          nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.MESSAGE_SENT, message);
        } else {
          // Send to sender's room and recipient's room
          nsp.to(`participant:${participant.participantId}`).emit(INCIDENT_SOCKET_EVENTS_VAL.MESSAGE_SENT, message);
          nsp.to(`participant:${body.recipient}`).emit(INCIDENT_SOCKET_EVENTS_VAL.MESSAGE_SENT, message);
        }
      }

      return { ok: true, messageId } as SendMessageResponse;
    });
  });

  /** POST /api/incidents/:token/message/:messageId/ack - Acknowledge message (delivered/seen) */
  router.post('/:token/message/:messageId/ack', (req, res) => {
    const { token, messageId } = req.params;
    const sessionKey = getSessionKey(req);
    const body = req.body as AckMessageRequest;

    if (!sessionKey) {
      return res.status(401).json({ error: 'sessionKey required' });
    }
    if (!['delivered', 'seen'].includes(body?.type) || typeof body?.updateId !== 'string') {
      return res.status(400).json({ error: "type (delivered|seen), updateId required" });
    }

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.status !== 'live') throw new Error('GONE');

      // Find participant by sessionKey
      let participant: StoredParticipant | undefined;
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          participant = p;
          break;
        }
      }
      if (!participant) throw new Error('UNAUTHORIZED');

      const message = incident.messages.get(messageId);
      if (!message) throw new Error('NOT_FOUND');

      // Validate participant is the recipient (or message is 'all')
      if (message.recipient !== 'all' && message.recipient !== participant.participantId) {
        throw new Error('FORBIDDEN');
      }

      // Idempotency: composite key messageId:participantId:type
      const dedupKey = `${messageId}:${participant.participantId}:${body.type}`;
      if (incident.processedRequestIds.has(body.updateId)) {
        // Check if ack already exists
        const acks = incident.messageAcks.get(messageId) ?? [];
        if (acks.some(a => a.participantId === participant.participantId && a.type === body.type)) {
          return { ok: true } as AckMessageResponse;
        }
      }

      const now = Date.now();
      const ack: MessageAck = {
        messageId,
        participantId: participant.participantId,
        participantName: participant.name,
        type: body.type,
        timestamp: now,
      };

      // Add to acks
      const existingAcks = incident.messageAcks.get(messageId) ?? [];
      existingAcks.push(ack);
      incident.messageAcks.set(messageId, existingAcks);
      incident.processedRequestIds.add(body.updateId);

      // Event log
      incident.events.push({
        type: 'message:ack',
        participantId: participant.participantId,
        participantName: participant.name,
        timestamp: now,
        messageId,
        ackType: body.type,
      });

      // Broadcast to all sockets
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.MESSAGE_ACK, ack);
      }

      return { ok: true } as AckMessageResponse;
    });
  });

  // ===== Feature 4: Photos =====

  /** POST /api/incidents/:token/photo - Add a photo */
  router.post('/:token/photo', (req, res) => {
    const { token } = req.params;
    const sessionKey = getSessionKey(req);
    const body = req.body as AddPhotoRequest;

    if (!sessionKey) {
      return res.status(401).json({ error: 'sessionKey required' });
    }
    if (
      typeof body?.dataUrl !== 'string' ||
      !body.dataUrl.startsWith('data:') ||
      typeof body?.thumbnailUrl !== 'string' ||
      !body.thumbnailUrl.startsWith('data:') ||
      typeof body?.updateId !== 'string'
    ) {
      return res.status(400).json({ error: 'dataUrl (base64), thumbnailUrl (base64), updateId required' });
    }
    // Optional coordinate validation
    if (body.latitude !== undefined && (body.latitude < -90 || body.latitude > 90)) {
      return res.status(400).json({ error: 'invalid latitude' });
    }
    if (body.longitude !== undefined && (body.longitude < -180 || body.longitude > 180)) {
      return res.status(400).json({ error: 'invalid longitude' });
    }
    // Size check (base64 is ~33% larger than binary)
    if (body.dataUrl.length > 2_700_000) { // ~2MB binary
      return res.status(400).json({ error: 'photo too large (max 2MB)' });
    }

    proxy(res, () => {
      const incident = incidentStore.get(token);
      if (!incident) throw new Error('NOT_FOUND');
      if (incident.status !== 'live') throw new Error('GONE');

      // Find participant by sessionKey
      let participant: StoredParticipant | undefined;
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          participant = p;
          break;
        }
      }
      if (!participant) throw new Error('UNAUTHORIZED');

      // Idempotency: check updateId
      if (incident.processedRequestIds.has(body.updateId)) {
        for (const p of incident.photos.values()) {
          if (p.updateId === body.updateId) {
            return { ok: true, photoId: p.id } as AddPhotoResponse;
          }
        }
      }

      const now = Date.now();
      const photoId = randomUUID();
      const photo: IncidentPhoto = {
        id: photoId,
        authorId: participant.participantId,
        authorName: participant.name,
        dataUrl: body.dataUrl,
        thumbnailUrl: body.thumbnailUrl,
        latitude: body.latitude,
        longitude: body.longitude,
        label: body.label?.trim(),
        createdAt: now,
        updateId: body.updateId,
      };

      incident.photos.set(photoId, photo);
      incident.processedRequestIds.add(body.updateId);

      // Event log
      const authorId = isBugActive('BUG_HISTORY_WRONG_AUTHOR') ? incident.ownerId : participant.participantId;
      const authorName = isBugActive('BUG_HISTORY_WRONG_AUTHOR') ? (incident.participants.get(incident.ownerId)?.name ?? 'owner') : participant.name;

      incident.events.push({
        type: 'photo:added',
        participantId: authorId,
        participantName: authorName,
        timestamp: now,
        photoId,
      });

      // Broadcast to all sockets
      const nsp = getIncidentNamespace(io, token);
      if (nsp) {
        nsp.emit(INCIDENT_SOCKET_EVENTS_VAL.PHOTO_ADDED, photo);
      }

      return { ok: true, photoId } as AddPhotoResponse;
    });
  });

  // Update GET /api/incidents/:token to include markers, messages, photos
  // (This replaces the existing GET handler)
  // Note: The existing GET handler is above, we need to modify it instead of replacing

  return router;
}