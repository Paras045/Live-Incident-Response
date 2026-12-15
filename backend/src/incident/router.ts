import { Router, type Router as ExpressRouter } from 'express';
import type { Server as SocketIOServer, Namespace } from 'socket.io';
import type {
  StartIncidentRequest,
  StartIncidentResponse,
  JoinIncidentRequest,
  JoinIncidentResponse,
  GetIncidentResponse,
  EndIncidentRequest,
  EndIncidentResponse,
  LeaveIncidentRequest,
  LeaveIncidentResponse,
  Incident,
  Participant,
  IncidentEvent,
  IncidentStatus,
} from '@cockpit/protocol';
import { incidentStore } from './store.js';
import type { StoredParticipant } from './types.js';
import {
  INCIDENT_SOCKET_EVENTS,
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
        .then((r) => { res.json(r); })
        .catch((e) => {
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
      }));

      const response: GetIncidentResponse = {
        token: incident.token,
        status: incident.status,
        ownerId: incident.ownerId,
        participants,
        events: incident.events,
        createdAt: incident.createdAt,
        endedAt: incident.endedAt,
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
          nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_JOINED, toProtocolParticipant(participant));
        } else {
          console.log('[router] Namespace not found for token:', token);
        }
      } else {
        // For reconnect, broadcast participant:connected
        const nsp = getIncidentNamespace(io, token);
        if (nsp) {
          nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_CONNECTED, { participantId: participant.participantId });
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
        nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LEFT, { participantId: body.participantId });
        nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_DISCONNECTED, { participantId: body.participantId });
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
        nsp.emit(INCIDENT_SOCKET_EVENTS.INCIDENT_ENDED, { endedAt: incident.endedAt });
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
        nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_MOVED, {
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
        nsp.emit(INCIDENT_SOCKET_EVENTS.INCIDENT_AREA, {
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

  return router;
}