import { useEffect, useCallback, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { config } from '../config';
import { useIncidentStore } from '../store/incident.store';
import {
  INCIDENT_SOCKET_EVENTS,
  type Participant,
  type IncidentEvent,
  // Feature 4
  type IncidentMarker,
  type IncidentMessage,
  type IncidentPhoto,
  type MessageAck,
} from '@cockpit/protocol';

export function useIncidentSocket(): void {
  const { token, sessionKey, ownerKey, setSocketConnected, setIncident, updateParticipant, addEvent, setStatus, setIncidentArea, updateParticipantLocation,
    // Feature 4 actions
    addMarker, removeMarker, setMarkers, addMessage, addMessageAck, setMessages, addPhoto, setPhotos, setMessageAcks } = useIncidentStore();
  // Use refs for values that shouldn't trigger reconnection
  const participantsRef = useRef<Participant[]>([]);
  const ownerIdRef = useRef<string | null>(null);
  const eventsRef = useRef<IncidentEvent[]>([]);
  const statusRef = useRef<'live' | 'ended' | null>(null);

  // Keep refs in sync with store
  useEffect(() => {
    const state = useIncidentStore.getState();
    participantsRef.current = state.participants;
    ownerIdRef.current = state.ownerId;
    eventsRef.current = state.events;
    statusRef.current = state.status;
  }, [useIncidentStore.getState().participants, useIncidentStore.getState().ownerId, useIncidentStore.getState().events, useIncidentStore.getState().status]);

  const socketRef = useRef<Socket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (!token) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketConnected(false);
      return;
    }

    // Only connect if we have valid auth (sessionKey or ownerKey)
    // Participants without sessionKey should join first via JoinDialog
    if (!sessionKey && !ownerKey) {
      console.log('[incident] No auth available, waiting for join. token:', token, 'sessionKey:', sessionKey, 'ownerKey:', ownerKey);
      setSocketConnected(false);
      return;
    }

    console.log('[incident] EFFECT RUN - token:', token, 'sessionKey:', sessionKey ? 'SET' : 'null', 'ownerKey:', ownerKey ? 'SET' : 'null');
    console.log('[incident] Connecting socket with auth:', { hasSessionKey: !!sessionKey, hasOwnerKey: !!ownerKey, token });
    // Connect to the incident-specific namespace
    const socket = io(`${config.apiUrl}/incident/${token}`, {
      path: '/socket.io',
      transports: ['websocket'],
      auth: {
        sessionKey,
        ownerKey,
      },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('[incident] socket connected');
      setSocketConnected(true);
    });

    socket.on('disconnect', (reason) => {
      console.log('[incident] socket disconnected:', reason);
      setSocketConnected(false);
    });

    socket.on('connect_error', (error) => {
      console.error('[incident] socket connect error:', error.message);
      setSocketConnected(false);
    });

    socket.on(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, (participantList: Participant[]) => {
      console.log('[incident] received participant list:', participantList.length);
      // Full sync - could be initial load or after reconnect
      if (participantList.length > 0) {
        const state = useIncidentStore.getState();
        useIncidentStore.getState().setIncident({
          token: state.token!,
          status: state.status!,
          ownerId: state.ownerId!,
          participants: participantList,
          events: state.events,
          createdAt: state.createdAt!,
          endedAt: state.endedAt ?? undefined,
        });
      }
    });

    socket.on(INCIDENT_SOCKET_EVENTS.PARTICIPANT_JOINED, (participant: Participant) => {
      console.log('[incident] participant joined:', participant.name);
      updateParticipant(participant);
      addEvent({
        type: 'joined',
        participantId: participant.participantId,
        participantName: participant.name,
        timestamp: Date.now(),
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LEFT, (data: { participantId: string; name: string }) => {
      console.log('[incident] participant left:', data.name);
      updateParticipant({
        participantId: data.participantId,
        name: data.name,
        role: 'participant',
        sessionKey: '',
        connected: false,
        joinedAt: 0,
        leftAt: Date.now(),
        lastDisconnectedAt: Date.now(),
      });
      addEvent({
        type: 'left',
        participantId: data.participantId,
        participantName: data.name,
        timestamp: Date.now(),
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.PARTICIPANT_CONNECTED, (data: { participantId: string }) => {
      console.log('[incident] participant connected:', data.participantId);
      const p = participantsRef.current.find((p) => p.participantId === data.participantId);
      if (p) {
        updateParticipant({ ...p, connected: true, lastConnectedAt: Date.now() });
      }
      addEvent({
        type: 'connected',
        participantId: data.participantId,
        participantName: p?.name ?? 'unknown',
        timestamp: Date.now(),
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.PARTICIPANT_DISCONNECTED, (data: { participantId: string }) => {
      console.log('[incident] participant disconnected:', data.participantId);
      const p = participantsRef.current.find((p) => p.participantId === data.participantId);
      if (p) {
        updateParticipant({ ...p, connected: false, lastDisconnectedAt: Date.now() });
      }
      addEvent({
        type: 'disconnected',
        participantId: data.participantId,
        participantName: p?.name ?? 'unknown',
        timestamp: Date.now(),
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.INCIDENT_ENDED, (data: { endedAt: number }) => {
      console.log('[incident] incident ended');
      setStatus('ended', data.endedAt);
      addEvent({
        type: 'ended',
        participantId: ownerIdRef.current ?? 'owner',
        participantName: 'owner',
        timestamp: data.endedAt,
      });
      socket.disconnect();
    });

    socket.on(INCIDENT_SOCKET_EVENTS.PARTICIPANT_MOVED, (data: { participantId: string; latitude: number; longitude: number; accuracy: number; locationTimestamp: number; locationUpdateId?: string }) => {
      console.log('[incident] participant moved:', data.participantId);
      updateParticipantLocation(data.participantId, data.latitude, data.longitude, data.accuracy, data.locationTimestamp, data.locationUpdateId);
    });

    socket.on(INCIDENT_SOCKET_EVENTS.INCIDENT_AREA, (data: { type: 'Point' | 'LineString' | 'Polygon'; coordinates: number[][]; label?: string; updatedAt: number; updateId?: string }) => {
      console.log('[incident] incident area updated:', data.type);
      setIncidentArea({
        type: data.type,
        coordinates: data.coordinates,
        label: data.label,
        updatedAt: data.updatedAt,
        updateId: data.updateId,
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.INCIDENT_SNAPSHOT, (data: {
      serverNow: number;
      incidentArea: { type: 'Point' | 'LineString' | 'Polygon'; coordinates: number[][]; label?: string; updatedAt: number; updateId?: string } | null;
      participants: Array<Participant & { latitude?: number; longitude?: number; locationAccuracy?: number; locationSharing?: boolean; locationUpdateId?: string; locationLastUpdated?: number }>;
      // Feature 4
      markers: IncidentMarker[];
      messages: IncidentMessage[];
      photos: IncidentPhoto[];
      messageAcks: Record<string, MessageAck[]>;
    }) => {
      console.log('[incident] incident snapshot received:', { participantCount: data.participants.length, hasArea: !!data.incidentArea, markersCount: data.markers?.length, messagesCount: data.messages?.length, photosCount: data.photos?.length, serverNow: data.serverNow });

      // Store server time offset for elapsed computation (optional - we use server-provided createdAt/endedAt)
      // Could store: setServerTimeOffset(data.serverNow - Date.now())

      // Set incident area if present
      if (data.incidentArea) {
        setIncidentArea({
          type: data.incidentArea.type,
          coordinates: data.incidentArea.coordinates,
          label: data.incidentArea.label,
          updatedAt: data.incidentArea.updatedAt,
          updateId: data.incidentArea.updateId,
        });
      }

      // Update all participants with their location data
      for (const p of data.participants) {
        if (p.latitude !== undefined && p.longitude !== undefined && p.locationLastUpdated) {
          updateParticipantLocation(p.participantId, p.latitude, p.longitude, p.locationAccuracy ?? 10, p.locationLastUpdated, p.locationUpdateId);
        }
        // Also update basic participant info (connected status, etc.)
        updateParticipant(p);
      }

      // Feature 4: Hydrate markers, messages, photos, messageAcks
      if (data.markers) setMarkers(data.markers);
      if (data.messages) setMessages(data.messages);
      if (data.photos) setPhotos(data.photos);
      if (data.messageAcks) setMessageAcks(data.messageAcks);
    });

    // Feature 4: Marker events
    socket.on(INCIDENT_SOCKET_EVENTS.MARKER_ADDED, (marker: IncidentMarker) => {
      console.log('[incident] marker added:', marker.id);
      addMarker(marker);
      addEvent({
        type: 'marker:added',
        participantId: marker.authorId,
        participantName: marker.authorName,
        timestamp: marker.createdAt,
        markerId: marker.id,
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.MARKER_REMOVED, (data: { markerId: string; authorId: string }) => {
      console.log('[incident] marker removed:', data.markerId);
      removeMarker(data.markerId);
      // Note: event already logged on server, but we add locally for UI consistency
      const p = participantsRef.current.find((p) => p.participantId === data.authorId);
      addEvent({
        type: 'marker:removed',
        participantId: data.authorId,
        participantName: p?.name ?? 'unknown',
        timestamp: Date.now(),
        markerId: data.markerId,
      });
    });

    // Feature 4: Message events
    socket.on(INCIDENT_SOCKET_EVENTS.MESSAGE_SENT, (message: IncidentMessage) => {
      console.log('[incident] message sent:', message.id);
      addMessage(message);
      addEvent({
        type: 'message:sent',
        participantId: message.authorId,
        participantName: message.authorName,
        timestamp: message.createdAt,
        messageId: message.id,
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.MESSAGE_ACK, (ack: MessageAck) => {
      console.log('[incident] message ack:', ack.messageId, ack.type);
      addMessageAck(ack.messageId, ack);
      addEvent({
        type: 'message:ack',
        participantId: ack.participantId,
        participantName: ack.participantName,
        timestamp: ack.timestamp,
        messageId: ack.messageId,
        ackType: ack.type,
      });
    });

    // Feature 4: Photo events
    socket.on(INCIDENT_SOCKET_EVENTS.PHOTO_ADDED, (photo: IncidentPhoto) => {
      console.log('[incident] photo added:', photo.id);
      addPhoto(photo);
      addEvent({
        type: 'photo:added',
        participantId: photo.authorId,
        participantName: photo.authorName,
        timestamp: photo.createdAt,
        photoId: photo.id,
      });
    });

    socket.on(INCIDENT_SOCKET_EVENTS.ERROR, (error: { code: string; message: string }) => {
      console.error('[incident] socket error:', error);
      if (error.code === 'GONE' || error.code === 'UNAUTHORIZED' || error.code === 'NOT_FOUND') {
        // Fatal error - disconnect
        socket.disconnect();
      }
    });

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, sessionKey, ownerKey, setSocketConnected, setIncident, updateParticipant, addEvent, setStatus, setIncidentArea, updateParticipantLocation,
    // Feature 4
    addMarker, removeMarker, setMarkers, addMessage, addMessageAck, setMessages, addPhoto, setPhotos, setMessageAcks]);
}

// Hook for joining an incident
export function useJoinIncident() {
  const { token, sessionKey, setCurrentUser, setIncident } = useIncidentStore();

  const join = useCallback(async (name: string): Promise<{ participantId: string; sessionKey: string } | null> => {
    if (!token) return null;

    const requestId = crypto.randomUUID();
    const storedSessionKey = sessionKey || localStorage.getItem('flytbase_incident_sessionKey');

    try {
      const response = await fetch(`${config.apiUrl}/api/incidents/${token}/join`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(storedSessionKey ? { 'x-session-key': storedSessionKey } : {}),
        },
        body: JSON.stringify({ name, requestId, sessionKey: storedSessionKey }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Join failed' }));
        throw new Error(error.error ?? 'Join failed');
      }

      const data = await response.json();
      setCurrentUser({ participantId: data.participantId, sessionKey: data.sessionKey });
      return { participantId: data.participantId, sessionKey: data.sessionKey };
    } catch (error) {
      console.error('Failed to join incident:', error);
      return null;
    }
  }, [token, sessionKey, setCurrentUser]);

  return { join };
}

// Hook for leaving an incident
export function useLeaveIncident() {
  const { token, participantId, sessionKey, clearCurrentUser } = useIncidentStore();

  const leave = useCallback(async (): Promise<boolean> => {
    if (!token || !participantId || !sessionKey) return false;

    try {
      const response = await fetch(`${config.apiUrl}/api/incidents/${token}/leave`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-session-key': sessionKey,
        },
        body: JSON.stringify({ participantId, sessionKey }),
      });

      if (!response.ok) return false;

      clearCurrentUser();
      return true;
    } catch {
      return false;
    }
  }, [token, participantId, sessionKey, clearCurrentUser]);

  return { leave };
}

// Hook for ending an incident
export function useEndIncident() {
  const { token, ownerKey } = useIncidentStore();

  const end = useCallback(async (): Promise<boolean> => {
    if (!token || !ownerKey) return false;

    try {
      const response = await fetch(`${config.apiUrl}/api/incidents/${token}/end`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-owner-key': ownerKey,
        },
        body: JSON.stringify({ ownerKey }),
      });

      return response.ok;
    } catch {
      return false;
    }
  }, [token, ownerKey]);

  return { end };
}