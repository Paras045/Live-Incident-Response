import type { StoredIncident, StoredParticipant } from './types.js';
import { createIncident, generateParticipantId, generateSessionKey } from './types.js';
import { isBugActive, type BugFlag } from '../control/bugs.js';

class IncidentStore {
  private incidents = new Map<string, StoredIncident>();

  /** Check if a bug flag is active (uses global bug flags from control/bugs.ts) */
  private isBugActive(flag: BugFlag): boolean {
    return isBugActive(flag);
  }

  /** Create a new incident with the given owner name. */
  start(ownerName: string): StoredIncident {
    const incident = createIncident(ownerName);
    this.incidents.set(incident.token, incident);
    return incident;
  }

  /** Get an incident by token (does not verify keys). */
  get(token: string): StoredIncident | undefined {
    return this.incidents.get(token);
  }

  /** Get an incident by token, requiring valid sessionKey or ownerKey for live incidents. */
  getWithAuth(
    token: string,
    sessionKey?: string,
    ownerKey?: string
  ): { incident: StoredIncident; authType: 'owner' | 'participant' } | null {
    const incident = this.incidents.get(token);
    if (!incident) return null;

    // Owner key always works
    if (ownerKey && incident.ownerKey === ownerKey) {
      return { incident, authType: 'owner' };
    }

    // For live incidents, require valid sessionKey
    if (incident.status === 'live') {
      if (sessionKey) {
        for (const participant of incident.participants.values()) {
          if (participant.sessionKey === sessionKey) {
            return { incident, authType: 'participant' };
          }
        }
      }
      return null; // Invalid or missing sessionKey for live incident
    }

    // For ended incidents, only ownerKey works (checked above)
    return null;
  }

  /** Join an incident by name with idempotency via requestId. */
  join(
    token: string,
    name: string,
    requestId: string,
    sessionKey?: string
  ): { incident: StoredIncident; participant: StoredParticipant; isReconnect: boolean } | null {
    const incident = this.incidents.get(token);
    if (!incident) return null;
    if (incident.status !== 'live') return null;

    // Check idempotency by requestId (unless BUG_DOUBLE_JOIN is active)
    if (!this.isBugActive('BUG_DOUBLE_JOIN') && incident.processedRequestIds.has(requestId)) {
      // Find the participant created by this requestId
      for (const p of incident.participants.values()) {
        if ((p as any).requestId === requestId) {
          return { incident, participant: p, isReconnect: false };
        }
      }
    }

    // Check for reconnect with sessionKey
    if (sessionKey) {
      for (const p of incident.participants.values()) {
        if (p.sessionKey === sessionKey) {
          // Reconnect: update connection state
          p.connected = true;
          p.lastConnectedAt = Date.now();
          incident.events.push({
            type: 'connected',
            participantId: p.participantId,
            participantName: p.name,
            timestamp: Date.now(),
          });
          return { incident, participant: p, isReconnect: true };
        }
      }
    }

    // New join
    const participantId = generateParticipantId();
    const newSessionKey = generateSessionKey();
    const now = Date.now();

    const participant: StoredParticipant = {
      participantId,
      name,
      role: 'participant',
      sessionKey: newSessionKey,
      connected: true,
      joinedAt: now,
      lastConnectedAt: now,
      // Store requestId for idempotency
      // @ts-ignore - adding for internal tracking
      requestId,
    };

    incident.participants.set(participantId, participant);
    incident.processedRequestIds.add(requestId);
    incident.events.push({
      type: 'joined',
      participantId,
      participantName: name,
      timestamp: now,
    });
    incident.events.push({
      type: 'connected',
      participantId,
      participantName: name,
      timestamp: now,
    });

    return { incident, participant, isReconnect: false };
  }

  /** Leave an incident. */
  leave(token: string, participantId: string, sessionKey: string): StoredIncident | null {
    const incident = this.incidents.get(token);
    if (!incident) return null;

    const participant = incident.participants.get(participantId);
    if (!participant || participant.sessionKey !== sessionKey) return null;

    participant.connected = false;
    participant.leftAt = Date.now();
    participant.lastDisconnectedAt = Date.now();

    incident.events.push({
      type: 'left',
      participantId,
      participantName: participant.name,
      timestamp: Date.now(),
    });
    incident.events.push({
      type: 'disconnected',
      participantId,
      participantName: participant.name,
      timestamp: Date.now(),
    });

    return incident;
  }

  /** Handle socket disconnect for a participant. */
  disconnect(token: string, participantId: string): StoredIncident | null {
    const incident = this.incidents.get(token);
    if (!incident) return null;

    const participant = incident.participants.get(participantId);
    if (!participant || !participant.connected) return null;

    participant.connected = false;
    participant.lastDisconnectedAt = Date.now();

    incident.events.push({
      type: 'disconnected',
      participantId,
      participantName: participant.name,
      timestamp: Date.now(),
    });

    return incident;
  }

  /** Handle socket connect for a participant. */
  connect(token: string, participantId: string): StoredIncident | null {
    const incident = this.incidents.get(token);
    if (!incident) return null;

    const participant = incident.participants.get(participantId);
    if (!participant || participant.connected) return null;

    participant.connected = true;
    participant.lastConnectedAt = Date.now();

    incident.events.push({
      type: 'connected',
      participantId,
      participantName: participant.name,
      timestamp: Date.now(),
    });

    return incident;
  }

  /** End an incident (requires ownerKey). */
  async end(token: string, ownerKey: string): Promise<StoredIncident | null> {
    const incident = this.incidents.get(token);
    if (!incident) return null;
    if (incident.ownerKey !== ownerKey) throw new Error('FORBIDDEN');
    if (incident.status === 'ended') return incident; // idempotent

    incident.status = 'ended';
    incident.endedAt = Date.now();

    // Disconnect all participants
    for (const participant of incident.participants.values()) {
      if (participant.connected) {
        participant.connected = false;
        participant.lastDisconnectedAt = Date.now();
        incident.events.push({
          type: 'disconnected',
          participantId: participant.participantId,
          participantName: participant.name,
          timestamp: Date.now(),
        });
      }
    }

    incident.events.push({
      type: 'ended',
      participantId: incident.ownerId,
      participantName: incident.participants.get(incident.ownerId)?.name ?? 'owner',
      timestamp: Date.now(),
    });

    return incident;
  }

  /** Get all incidents (for testing/isolation verification). */
  getAll(): StoredIncident[] {
    return Array.from(this.incidents.values());
  }

  /** Clear all incidents (for testing). */
  clear(): void {
    this.incidents.clear();
  }
}

export const incidentStore = new IncidentStore();