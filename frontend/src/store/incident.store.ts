import { create } from 'zustand';
import type { Participant, IncidentEvent } from '@cockpit/protocol';

export interface IncidentArea {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[][];
  label?: string;
  updatedAt?: number;
  updateId?: string;
}

export interface IncidentState {
  // Current incident
  token: string | null;
  status: 'live' | 'ended' | null;
  ownerId: string | null;
  createdAt: number | null;
  endedAt: number | null;
  incidentArea: IncidentArea | null;
  locationUpdateIntervalMs: number;

  // Current user
  participantId: string | null;
  sessionKey: string | null;
  ownerKey: string | null;
  isOwner: boolean;

  // Participants
  participants: Participant[];

  // Event log
  events: IncidentEvent[];

  // Connection state
  socketConnected: boolean;

  // Actions
  setToken: (token: string) => void;
  setIncident: (incident: {
    token: string;
    status: 'live' | 'ended';
    ownerId: string;
    participants: Participant[];
    events: IncidentEvent[];
    createdAt: number;
    endedAt?: number;
    incidentArea?: IncidentArea;
    locationUpdateIntervalMs?: number;
  }) => void;
  setCurrentUser: (user: { participantId: string; sessionKey: string; ownerKey?: string }) => void;
  clearCurrentUser: () => void;
  setSocketConnected: (connected: boolean) => void;
  updateParticipant: (participant: Participant) => void;
  addParticipant: (participant: Participant) => void;
  removeParticipant: (participantId: string) => void;
  addEvent: (event: IncidentEvent) => void;
  setEvents: (events: IncidentEvent[]) => void;
  setStatus: (status: 'live' | 'ended', endedAt?: number) => void;
  setIncidentArea: (area: IncidentArea | null) => void;
  updateParticipantLocation: (participantId: string, latitude: number, longitude: number, accuracy: number, timestamp: number, updateId?: string) => void;
  setLocationSharing: (participantId: string, sharing: boolean) => void;
  setLocationUpdateInterval: (intervalMs: number) => void;
  reset: () => void;
}

const STORAGE_PREFIX = 'flytbase_incident_';

function loadFromStorage<T>(key: string, defaultValue: T): T {
  try {
    const stored = localStorage.getItem(STORAGE_PREFIX + key);
    return stored ? JSON.parse(stored) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function saveToStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

// Initialize from localStorage on client side
const initialParticipantId = loadFromStorage('participantId', null);
const initialSessionKey = loadFromStorage('sessionKey', null);
const initialOwnerKey = loadFromStorage('ownerKey', null);

export const useIncidentStore = create<IncidentState>((set, get) => ({
  token: null,
  status: null,
  ownerId: null,
  createdAt: null,
  endedAt: null,
  incidentArea: null,
  locationUpdateIntervalMs: 10000,
  participantId: initialParticipantId,
  sessionKey: initialSessionKey,
  ownerKey: initialOwnerKey,
  isOwner: !!initialOwnerKey,
  participants: [],
  events: [],
  socketConnected: false,

  setIncident: (incident) => {
    set({
      token: incident.token,
      status: incident.status,
      ownerId: incident.ownerId,
      createdAt: incident.createdAt,
      endedAt: incident.endedAt ?? null,
      participants: incident.participants,
      events: incident.events,
      incidentArea: incident.incidentArea ?? null,
      locationUpdateIntervalMs: incident.locationUpdateIntervalMs ?? 10000,
    });

    // If we have a participantId, check if we're the owner
    const { participantId } = get();
    if (participantId) {
      const isOwner = incident.ownerId === participantId;
      set({ isOwner });
    }
  },

  setToken: (token: string) => {
    set({ token });
  },

  setCurrentUser: (user) => {
    set({
      participantId: user.participantId,
      sessionKey: user.sessionKey,
      ownerKey: user.ownerKey ?? null,
      isOwner: !!user.ownerKey,
    });
    saveToStorage('participantId', user.participantId);
    saveToStorage('sessionKey', user.sessionKey);
    if (user.ownerKey) saveToStorage('ownerKey', user.ownerKey);
  },

  clearCurrentUser: () => {
    set({
      participantId: null,
      sessionKey: null,
      ownerKey: null,
      isOwner: false,
    });
    localStorage.removeItem(STORAGE_PREFIX + 'participantId');
    localStorage.removeItem(STORAGE_PREFIX + 'sessionKey');
    localStorage.removeItem(STORAGE_PREFIX + 'ownerKey');
  },

  setSocketConnected: (connected) => set({ socketConnected: connected }),

  updateParticipant: (participant) => {
    set((state) => ({
      participants: state.participants.map((p) =>
        p.participantId === participant.participantId ? participant : p
      ),
    }));
  },

  addParticipant: (participant) => {
    set((state) => ({
      participants: [...state.participants, participant],
    }));
  },

  removeParticipant: (participantId) => {
    set((state) => ({
      participants: state.participants.filter((p) => p.participantId !== participantId),
    }));
  },

  addEvent: (event) => {
    set((state) => ({
      events: [...state.events, event],
    }));
  },

  setEvents: (events) => set({ events }),

  setStatus: (status, endedAt) => set({ status, endedAt: endedAt ?? null }),

  setIncidentArea: (area) => set({ incidentArea: area }),

  updateParticipantLocation: (participantId, latitude, longitude, accuracy, timestamp, updateId) => {
    set((state) => ({
      participants: state.participants.map((p) =>
        p.participantId === participantId
          ? { ...p, latitude, longitude, locationAccuracy: accuracy, locationTimestamp: timestamp, locationSharing: true, locationUpdateId: updateId }
          : p
      ),
    }));
  },

  setLocationSharing: (participantId, sharing) => {
    set((state) => ({
      participants: state.participants.map((p) =>
        p.participantId === participantId
          ? { ...p, locationSharing: sharing }
          : p
      ),
    }));
  },

  setLocationUpdateInterval: (intervalMs) => {
    set({ locationUpdateIntervalMs: intervalMs });
  },

  reset: () => {
    set({
      token: null,
      status: null,
      ownerId: null,
      createdAt: null,
      endedAt: null,
      incidentArea: null,
      locationUpdateIntervalMs: 10000,
      participantId: null,
      sessionKey: null,
      ownerKey: null,
      isOwner: false,
      participants: [],
      events: [],
      socketConnected: false,
    });
    // Don't clear localStorage on reset - user may want to rejoin
  },
}));