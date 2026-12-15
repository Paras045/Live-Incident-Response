import { create } from 'zustand';
import type { Participant, IncidentEvent } from '@cockpit/protocol';

// Feature 4 types (also in protocol, but keeping local for store)
export interface IncidentMarker {
  id: string;
  type: 'Point';
  coordinates: [number, number];
  label: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  updateId: string;
}

export type MessageRecipient = 'all' | string;
export interface IncidentMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  recipient: MessageRecipient;
  createdAt: number;
  updateId: string;
}

export interface MessageAck {
  messageId: string;
  participantId: string;
  participantName: string;
  type: 'delivered' | 'seen';
  timestamp: number;
}

export interface IncidentPhoto {
  id: string;
  authorId: string;
  authorName: string;
  dataUrl: string;
  thumbnailUrl: string;
  latitude?: number;
  longitude?: number;
  label?: string;
  createdAt: number;
  updateId: string;
}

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

  // Feature 4: Markers, Messages, Photos
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  photos: IncidentPhoto[];
  messageAcks: Record<string, MessageAck[]>; // messageId -> acks[]

  // Feature 5: History / Review
  historyData: {
    participants: Participant[];
    events: IncidentEvent[];
    markers: IncidentMarker[];
    messages: IncidentMessage[];
    photos: IncidentPhoto[];
    messageAcks: Record<string, MessageAck[]>;
    incidentArea: IncidentArea | null;
    createdAt: number;
    endedAt?: number;
    serverNow: number;
  } | null;
  reviewMode: boolean;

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
    // Feature 4
    markers?: IncidentMarker[];
    messages?: IncidentMessage[];
    photos?: IncidentPhoto[];
    messageAcks?: Record<string, MessageAck[]>;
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
  // Feature 4 actions
  addMarker: (marker: IncidentMarker) => void;
  removeMarker: (markerId: string) => void;
  setMarkers: (markers: IncidentMarker[]) => void;
  addMessage: (message: IncidentMessage) => void;
  addMessageAck: (messageId: string, ack: MessageAck) => void;
  setMessages: (messages: IncidentMessage[]) => void;
  addPhoto: (photo: IncidentPhoto) => void;
  setPhotos: (photos: IncidentPhoto[]) => void;
  setMessageAcks: (acks: Record<string, MessageAck[]>) => void;
  // Feature 5 actions
  setHistoryData: (data: {
    participants: Participant[];
    events: IncidentEvent[];
    markers: IncidentMarker[];
    messages: IncidentMessage[];
    photos: IncidentPhoto[];
    messageAcks: Record<string, MessageAck[]>;
    incidentArea: IncidentArea | null;
    createdAt: number;
    endedAt?: number;
    serverNow: number;
  }) => void;
  setReviewMode: (enabled: boolean) => void;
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
  // Feature 4
  markers: [],
  messages: [],
  photos: [],
  messageAcks: {},
  // Feature 5
  historyData: null,
  reviewMode: false,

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
      // Feature 4
      markers: incident.markers ?? [],
      messages: incident.messages ?? [],
      photos: incident.photos ?? [],
      messageAcks: incident.messageAcks ?? {},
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

  // Feature 4 actions
  addMarker: (marker) => {
    set((state) => ({
      markers: [...state.markers, marker],
    }));
  },

  removeMarker: (markerId) => {
    set((state) => ({
      markers: state.markers.filter((m) => m.id !== markerId),
    }));
  },

  setMarkers: (markers) => set({ markers }),

  addMessage: (message) => {
    set((state) => ({
      messages: [...state.messages, message],
    }));
  },

  addMessageAck: (messageId, ack) => {
    set((state) => ({
      messageAcks: {
        ...state.messageAcks,
        [messageId]: [...(state.messageAcks[messageId] ?? []), ack],
      },
    }));
  },

  setMessages: (messages) => set({ messages }),

  addPhoto: (photo) => {
    set((state) => ({
      photos: [...state.photos, photo],
    }));
  },

  setPhotos: (photos) => set({ photos }),

  setMessageAcks: (messageAcks) => set({ messageAcks }),

  // Feature 5 actions
  setHistoryData: (data) => set({ historyData: data }),
  setReviewMode: (enabled) => set({ reviewMode: enabled }),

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
      // Feature 4
      markers: [],
      messages: [],
      photos: [],
      messageAcks: {},
      // Feature 5
      historyData: null,
      reviewMode: false,
    });
    // Don't clear localStorage on reset - user may want to rejoin
  },
}));