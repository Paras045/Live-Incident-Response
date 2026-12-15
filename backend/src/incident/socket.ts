import type { Namespace, Socket, Server as SocketIOServer } from 'socket.io';
import type { StoredIncident, StoredParticipant } from './types.js';
import { incidentStore } from './store.js';
import {
  INCIDENT_SOCKET_EVENTS,
  type Participant,
  // Feature 4
  type IncidentMarker,
  type IncidentMessage,
  type IncidentPhoto,
  type MessageAck,
} from '@cockpit/protocol';

interface IncidentSocketAuth {
  token: string;
  sessionKey?: string;
  ownerKey?: string;
}

interface IncidentNamespace extends Namespace {
  incidentToken: string;
}

function sendParticipantList(ns: Namespace, incident: StoredIncident): void {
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
  console.log('[incident-socket] Emitting participant:list', { count: participants.length, event: INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST });
  ns.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, participants);
}

function sendSnapshot(ns: Namespace, incident: StoredIncident): void {
  const serverNow = Date.now();

  // Build participants with location data
  const participants = Array.from(incident.participants.values()).map((p) => ({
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
    locationSharing: p.locationSharing,
    locationUpdateId: p.locationUpdateId,
    locationLastUpdated: p.locationLastUpdated,
  }));

  // Build incident area
  const incidentArea = incident.incidentArea ?? null;

  // Feature 4: Build markers, messages, photos, messageAcks
  const markers: IncidentMarker[] = Array.from(incident.markers.values());
  const messages: IncidentMessage[] = Array.from(incident.messages.values());
  const photos: IncidentPhoto[] = Array.from(incident.photos.values());
  const messageAcks: Record<string, MessageAck[]> = {};
  for (const [messageId, acks] of incident.messageAcks.entries()) {
    messageAcks[messageId] = acks;
  }

  console.log('[incident-socket] Emitting incident:snapshot', {
    participantCount: participants.length,
    hasArea: !!incidentArea,
    markersCount: markers.length,
    messagesCount: messages.length,
    photosCount: photos.length,
    serverNow,
  });

  ns.emit(INCIDENT_SOCKET_EVENTS.INCIDENT_SNAPSHOT, {
    serverNow,
    incidentArea,
    participants,
    markers,
    messages,
    photos,
    messageAcks,
  });

  // Also emit participant:list for backward compatibility with existing clients/tests
  const basicParticipants = participants.map((p) => ({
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
  ns.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, basicParticipants);
}

function sendError(socket: Socket, code: string, message: string): void {
  socket.emit(INCIDENT_SOCKET_EVENTS.ERROR, { code, message });
}

/** Attach incident dynamic namespaces to an existing socket.io server. */
export function attachIncidentSocket(io: SocketIOServer): void {
  // Get the dynamic namespace router once and chain handlers
  const incidentNS = io.of(/^\/incident\/([^/]+)$/);

  // Middleware to extract token from namespace
  // socket.nsp.name is like '/incident/abc123'
  incidentNS.use((socket, next) => {
    // Extract token from namespace name: '/incident/abc123' -> 'abc123'
    const namespaceName = socket.nsp.name;
    const match = namespaceName.match(/^\/incident\/([^/]+)$/);
    if (!match) {
      console.log('[incident-middleware] No token match for namespace:', namespaceName);
      return next(new Error('NOT_FOUND'));
    }
    const token = match[1];
    console.log('[incident-middleware] Token:', token, 'namespace:', namespaceName);

    // Check if incident exists and is live
    const incident = incidentStore.get(token);
    if (!incident) {
      console.log('[incident-middleware] No incident found, NOT_FOUND');
      return next(new Error('NOT_FOUND'));
    }
    if (incident.status === 'ended') {
      console.log('[incident-middleware] Incident ended, GONE');
      return next(new Error('GONE'));
    }

    // Auth can come from handshake.auth or query
    const auth = (socket.handshake.auth ?? {}) as IncidentSocketAuth;
    const sessionKey = auth.sessionKey || socket.handshake.query.sessionKey;
    const ownerKey = auth.ownerKey || socket.handshake.query.ownerKey;
    console.log('[incident-middleware] Auth attempt:', { sessionKey: !!sessionKey, ownerKey: !!ownerKey });

    const authResult = incidentStore.getWithAuth(token, sessionKey as string, ownerKey as string);
    if (!authResult) {
      console.log('[incident-middleware] Invalid auth for live incident, UNAUTHORIZED');
      return next(new Error('UNAUTHORIZED'));
    }

    console.log('[incident-middleware] Auth success:', authResult);
    // Store auth info on socket for later use
    (socket as any).incidentAuth = {
      token,
      authType: authResult.authType,
      participantId: undefined as string | undefined,
    };
    next();
  });

  // Connection handler
  incidentNS.on('connection', (socket) => {
    console.log('[incident-socket] Connection event received', { namespace: socket.nsp.name, id: socket.id });
    try {
      const nsp = socket.nsp;
      // Extract token from namespace name: '/incident/abc123' -> 'abc123'
      const match = nsp.name.match(/^\/incident\/([^/]+)$/);
      if (!match) {
        console.log('[incident-socket] No token match, disconnecting');
        socket.disconnect();
        return;
      }
      const token = match[1];
      console.log('[incident-socket] Token extracted:', token);
      const auth = (socket as any).incidentAuth as { token: string; authType: 'owner' | 'participant'; participantId?: string };
      console.log('[incident-socket] Auth:', auth);

      // Find participantId from sessionKey/ownerKey
      const incident = incidentStore.get(token);
      if (!incident) {
        console.log('[incident-socket] No incident found, disconnecting');
        socket.disconnect();
        return;
      }

      const handshakeAuth = socket.handshake.auth as IncidentSocketAuth;
      const sessionKey = handshakeAuth?.sessionKey;
      const ownerKey = handshakeAuth?.ownerKey;

      let participantId: string | undefined;
      if (auth.authType === 'owner') {
        participantId = incident.ownerId;
      } else if (sessionKey) {
        for (const [id, p] of incident.participants) {
          if (p.sessionKey === sessionKey) {
            participantId = id;
            break;
          }
        }
      }

      if (!participantId) {
        console.log('[incident-socket] No participantId found, disconnecting');
        socket.disconnect();
        return;
      }

      console.log('[incident-socket] ParticipantId:', participantId);
      auth.participantId = participantId;
      (socket as any).participantId = participantId;

      // Join the participant's room for targeted events if needed
      socket.join(`participant:${participantId}`);

      // Mark as connected in store
      incidentStore.connect(token, participantId);

      // Send full snapshot (area + all participant locations + participant list + server time)
      // Use setImmediate to ensure client has time to register listeners
      setImmediate(() => {
        console.log('[incident-socket] Sending snapshot');
        sendSnapshot(nsp, incident);
      });

      // Notify others that this participant connected
      const participant = incident.participants.get(participantId);
      if (participant) {
        nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_CONNECTED, { participantId });
      }

      socket.on('disconnect', (reason: string) => {
        // Only handle unexpected disconnects (not client-initiated)
        if (reason === 'io client disconnect') return;

        const incident = incidentStore.get(token);
        if (!incident) return;

        incidentStore.disconnect(token, participantId);
        nsp.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_DISCONNECTED, { participantId });
      });
    } catch (e) {
      console.error('[incident-socket] Connection handler error:', e);
      socket.disconnect();
    }
  });
}

/** Create incident dynamic namespaces and return a cleanup function. */
export function createIncidentNamespace(io: SocketIOServer): () => void {
  attachIncidentSocket(io);
  // Return cleanup function (no-op for now since we can't easily remove dynamic namespaces)
  return () => {};
}