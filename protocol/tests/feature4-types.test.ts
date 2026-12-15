import { describe, expect, it } from 'vitest';
import type {
  IncidentMarker,
  IncidentMessage,
  IncidentPhoto,
  MessageAck,
  IncidentEventType,
  IncidentEvent,
  Incident,
  IncidentSocketEvent,
} from '../src/index';
import { INCIDENT_SOCKET_EVENTS } from '../src/index';

describe('Feature 4: Protocol Types', () => {
  it('IncidentMarker has correct structure', () => {
    const marker: IncidentMarker = {
      id: 'marker-1',
      type: 'Point',
      coordinates: [-73.5, 45.5],
      label: 'Test Marker',
      authorId: 'participant-1',
      authorName: 'John',
      createdAt: Date.now(),
      updateId: 'update-1',
    };
    expect(marker.type).toBe('Point');
    expect(marker.coordinates).toHaveLength(2);
    expect(typeof marker.label).toBe('string');
  });

  it('IncidentMessage has correct structure', () => {
    const msgAll: IncidentMessage = {
      id: 'msg-1',
      authorId: 'participant-1',
      authorName: 'John',
      text: 'Hello everyone',
      recipient: 'all',
      createdAt: Date.now(),
      updateId: 'update-1',
    };
    expect(msgAll.recipient).toBe('all');

    const msgDm: IncidentMessage = {
      id: 'msg-2',
      authorId: 'participant-1',
      authorName: 'John',
      text: 'Hello Jane',
      recipient: 'participant-2',
      createdAt: Date.now(),
      updateId: 'update-2',
    };
    expect(msgDm.recipient).toBe('participant-2');
  });

  it('MessageAck has correct structure', () => {
    const ack: MessageAck = {
      messageId: 'msg-1',
      participantId: 'participant-2',
      participantName: 'Jane',
      type: 'delivered',
      timestamp: Date.now(),
    };
    expect(['delivered', 'seen']).toContain(ack.type);
  });

  it('IncidentPhoto has correct structure with base64 dataUrl', () => {
    const photo: IncidentPhoto = {
      id: 'photo-1',
      authorId: 'participant-1',
      authorName: 'John',
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQ...',
      thumbnailUrl: 'data:image/jpeg;base64,/9j/4AAQ...',
      latitude: 45.5,
      longitude: -73.5,
      label: 'Photo caption',
      createdAt: Date.now(),
      updateId: 'update-1',
    };
    expect(photo.dataUrl).toContain('base64');
    expect(photo.thumbnailUrl).toContain('base64');
  });

  it('IncidentEventType includes Feature 4 events', () => {
    const feature4Types: IncidentEventType[] = [
      'marker:added',
      'marker:removed',
      'message:sent',
      'message:ack',
      'photo:added',
    ];
    feature4Types.forEach((t) => {
      expect(['marker:added', 'marker:removed', 'message:sent', 'message:ack', 'photo:added']).toContain(t);
    });
  });

  it('IncidentEvent includes Feature 4 payload fields', () => {
    const markerEvent: IncidentEvent = {
      type: 'marker:added',
      participantId: 'p1',
      participantName: 'John',
      timestamp: Date.now(),
      markerId: 'marker-1',
    };
    expect(markerEvent.markerId).toBe('marker-1');

    const messageEvent: IncidentEvent = {
      type: 'message:sent',
      participantId: 'p1',
      participantName: 'John',
      timestamp: Date.now(),
      messageId: 'msg-1',
    };
    expect(messageEvent.messageId).toBe('msg-1');

    const ackEvent: IncidentEvent = {
      type: 'message:ack',
      participantId: 'p2',
      participantName: 'Jane',
      timestamp: Date.now(),
      messageId: 'msg-1',
      ackType: 'delivered',
    };
    expect(ackEvent.ackType).toBe('delivered');

    const photoEvent: IncidentEvent = {
      type: 'photo:added',
      participantId: 'p1',
      participantName: 'John',
      timestamp: Date.now(),
      photoId: 'photo-1',
    };
    expect(photoEvent.photoId).toBe('photo-1');
  });

  it('Incident includes markers, messages, photos, messageAcks maps', () => {
    // This is a compile-time check - if the type doesn't match, TypeScript will error
    const incident: Incident = {
      token: 'token',
      ownerKey: 'ownerKey',
      status: 'live',
      ownerId: 'owner-id',
      participants: new Map(),
      events: [],
      createdAt: Date.now(),
      processedRequestIds: new Set(),
      markers: new Map(),
      messages: new Map(),
      photos: new Map(),
      messageAcks: new Map(),
      locationUpdateIntervalMs: 10000,
    };
    expect(incident.markers).toBeInstanceOf(Map);
    expect(incident.messages).toBeInstanceOf(Map);
    expect(incident.photos).toBeInstanceOf(Map);
    expect(incident.messageAcks).toBeInstanceOf(Map);
  });

  it('INCIDENT_SOCKET_EVENTS includes Feature 4 events', () => {
    expect(INCIDENT_SOCKET_EVENTS.MARKER_ADDED).toBe('marker:added');
    expect(INCIDENT_SOCKET_EVENTS.MARKER_REMOVED).toBe('marker:removed');
    expect(INCIDENT_SOCKET_EVENTS.MESSAGE_SENT).toBe('message:sent');
    expect(INCIDENT_SOCKET_EVENTS.MESSAGE_ACK).toBe('message:ack');
    expect(INCIDENT_SOCKET_EVENTS.PHOTO_ADDED).toBe('photo:added');
  });

  it('IncidentSocketEvent includes Feature 4 event types', () => {
    // Compile-time check: these should be valid IncidentSocketEvent variants
    const markerAdded: IncidentSocketEvent = {
      event: INCIDENT_SOCKET_EVENTS.MARKER_ADDED,
      data: {} as any, // IncidentMarker
    };
    expect(markerAdded.event).toBe('marker:added');

    const markerRemoved: IncidentSocketEvent = {
      event: INCIDENT_SOCKET_EVENTS.MARKER_REMOVED,
      data: { markerId: 'm1', authorId: 'p1' },
    };
    expect(markerRemoved.event).toBe('marker:removed');

    const messageSent: IncidentSocketEvent = {
      event: INCIDENT_SOCKET_EVENTS.MESSAGE_SENT,
      data: {} as any, // IncidentMessage
    };
    expect(messageSent.event).toBe('message:sent');

    const messageAck: IncidentSocketEvent = {
      event: INCIDENT_SOCKET_EVENTS.MESSAGE_ACK,
      data: {} as any, // MessageAck
    };
    expect(messageAck.event).toBe('message:ack');

    const photoAdded: IncidentSocketEvent = {
      event: INCIDENT_SOCKET_EVENTS.PHOTO_ADDED,
      data: {} as any, // IncidentPhoto
    };
    expect(photoAdded.event).toBe('photo:added');
  });
});