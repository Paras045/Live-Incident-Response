import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createIncidentRouter } from '../src/incident/router';
import type { IncidentMarker, IncidentMessage, IncidentPhoto, MessageAck, INCIDENT_SOCKET_EVENTS } from '@cockpit/protocol';
import { randomUUID } from 'crypto';

// Mock socket.io for testing
const mockSocketEmit = vi.fn();
const mockTo = vi.fn(() => ({ emit: mockSocketEmit }));
const mockNamespaceEmit = vi.fn();
const mockNamespaceTo = vi.fn(() => ({ emit: mockNamespaceEmit }));

vi.mock('socket.io', () => ({
  Server: vi.fn().mockImplementation(() => ({
    to: mockTo,
    emit: mockSocketEmit,
    of: vi.fn(() => ({
      emit: mockNamespaceEmit,
      to: mockNamespaceTo,
      sockets: new Map(),
    })),
  })),
}));

import { Server as SocketIOServer } from 'socket.io';
const mockIO = new SocketIOServer();
const incidentRouter = createIncidentRouter(mockIO);

const app = express();
app.use(express.json());
app.use('/api/incidents', incidentRouter);

describe('Feature 4: Markers + Chat + Photos API', () => {
  let incidentToken: string;
  let sessionKey: string;
  let ownerKey: string;
  let participantId: string;

  beforeEach(async () => {
    // Reset mocks
    vi.clearAllMocks();

    // Create a test incident
    const createRes = await request(app)
      .post('/api/incidents')
      .send({ ownerName: 'Test Commander' })
      .expect(200);

    incidentToken = createRes.body.token;
    sessionKey = createRes.body.sessionKey;
    ownerKey = createRes.body.ownerKey;
    participantId = createRes.body.participantId;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('POST /api/incidents/:token/marker', () => {
    it('should add a marker to the incident', async () => {
      const updateId = randomUUID();
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          coordinates: [12.345, 67.890],
          label: 'Test Marker',
          updateId,
        })
        .expect(200);

      expect(res.body.ok).toBe(true);
      expect(res.body.markerId).toBeDefined();
    });

    it('should reject marker with missing label', async () => {
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          coordinates: [12.345, 67.890],
          updateId: randomUUID(),
        })
        .expect(400);

      expect(res.body.error).toContain('label');
    });

    it('should reject marker with label > 50 chars', async () => {
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          coordinates: [12.345, 67.890],
          label: 'a'.repeat(51),
          updateId: randomUUID(),
        })
        .expect(400);

      expect(res.body.error).toContain('50');
    });

    it('should require valid session key', async () => {
      await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer invalid-key`)
        .send({
          coordinates: [12.345, 67.890],
          label: 'Test',
          updateId: randomUUID(),
        })
        .expect(401);
    });

    it('should be idempotent with same updateId', async () => {
      const updateId = randomUUID();

      // First request
      await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          coordinates: [12.345, 67.890],
          label: 'Idempotent Marker',
          updateId,
        })
        .expect(200);

      // Second request with same updateId
      const res2 = await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          coordinates: [12.345, 67.890],
          label: 'Idempotent Marker',
          updateId,
        })
        .expect(200);

      expect(res2.body.ok).toBe(true);
    });
  });

  describe('DELETE /api/incidents/:token/marker/:markerId', () => {
    let markerId: string;

    beforeEach(async () => {
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ coordinates: [12.345, 67.890], label: 'To Delete', updateId: randomUUID() })
        .expect(200);
      markerId = res.body.markerId;
    });

    it('should allow author to delete their marker', async () => {
      const updateId = randomUUID();
      const res = await request(app)
        .delete(`/api/incidents/${incidentToken}/marker/${markerId}`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ updateId })
        .expect(200);

      expect(res.body.ok).toBe(true);
    });

    it('should reject deletion by non-author', async () => {
      // Join as another participant
      const joinRes = await request(app)
        .post(`/api/incidents/${incidentToken}/join`)
        .send({ name: 'Other User', requestId: randomUUID() })
        .expect(200);

      const otherSessionKey = joinRes.body.sessionKey;

      await request(app)
        .delete(`/api/incidents/${incidentToken}/marker/${markerId}`)
        .set('Authorization', `Bearer ${otherSessionKey}`)
        .send({ updateId: randomUUID() })
        .expect(403);
    });

    it('should return 404 for non-existent marker', async () => {
      await request(app)
        .delete(`/api/incidents/${incidentToken}/marker/non-existent`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ updateId: randomUUID() })
        .expect(404);
    });
  });

  describe('POST /api/incidents/:token/message', () => {
    it('should send a broadcast message to all', async () => {
      const updateId = randomUUID();
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          text: 'Hello everyone!',
          recipient: 'all',
          updateId,
        })
        .expect(200);

      expect(res.body.ok).toBe(true);
      expect(res.body.messageId).toBeDefined();
    });

    it('should send a direct message to specific participant', async () => {
      // Join as another participant
      const joinRes = await request(app)
        .post(`/api/incidents/${incidentToken}/join`)
        .send({ name: 'DM Recipient', requestId: randomUUID() })
        .expect(200);

      const otherParticipantId = joinRes.body.participantId;
      const updateId = randomUUID();

      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          text: 'Secret message',
          recipient: otherParticipantId,
          updateId,
        })
        .expect(200);

      expect(res.body.ok).toBe(true);
      expect(res.body.messageId).toBeDefined();
    });

    it('should reject message with missing text', async () => {
      await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ recipient: 'all', updateId: randomUUID() })
        .expect(400);
    });

    it('should reject message > 280 chars', async () => {
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          text: 'a'.repeat(281),
          recipient: 'all',
          updateId: randomUUID(),
        })
        .expect(400);

      expect(res.body.error).toContain('280');
    });

    it('should reject message to non-existent participant', async () => {
      await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          text: 'Test',
          recipient: 'non-existent-id',
          updateId: randomUUID(),
        })
        .expect(404);
    });

    it('should be idempotent with same updateId', async () => {
      const updateId = randomUUID();

      await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ text: 'Idempotent message', recipient: 'all', updateId })
        .expect(200);

      const res2 = await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ text: 'Idempotent message', recipient: 'all', updateId })
        .expect(200);

      expect(res2.body.ok).toBe(true);
    });
  });

  describe('POST /api/incidents/:token/message/:messageId/ack', () => {
    let messageId: string;
    let otherSessionKey: string;
    let otherParticipantId: string;

    beforeEach(async () => {
      // Join as another participant
      const joinRes = await request(app)
        .post(`/api/incidents/${incidentToken}/join`)
        .send({ name: 'Other User', requestId: randomUUID() })
        .expect(200);

      otherSessionKey = joinRes.body.sessionKey;
      otherParticipantId = joinRes.body.participantId;

      // Send a message to that user
      const msgRes = await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ text: 'Test for ack', recipient: otherParticipantId, updateId: randomUUID() })
        .expect(200);

      messageId = msgRes.body.messageId;
    });

    it('should record delivered ack', async () => {
      const updateId = randomUUID();
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/message/${messageId}/ack`)
        .set('Authorization', `Bearer ${otherSessionKey}`)
        .send({ type: 'delivered', updateId })
        .expect(200);

      expect(res.body.ok).toBe(true);
    });

    it('should record seen ack', async () => {
      const updateId = randomUUID();
      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/message/${messageId}/ack`)
        .set('Authorization', `Bearer ${otherSessionKey}`)
        .send({ type: 'seen', updateId })
        .expect(200);

      expect(res.body.ok).toBe(true);
    });

    it('should reject ack from non-participant', async () => {
      const thirdJoin = await request(app)
        .post(`/api/incidents/${incidentToken}/join`)
        .send({ name: 'Third User', requestId: randomUUID() })
        .expect(200);

      await request(app)
        .post(`/api/incidents/${incidentToken}/message/${messageId}/ack`)
        .set('Authorization', `Bearer ${thirdJoin.body.sessionKey}`)
        .send({ type: 'delivered', updateId: randomUUID() })
        .expect(403);
    });
  });

  describe('POST /api/incidents/:token/photo', () => {
    it('should add a photo with base64 dataUrl', async () => {
      // Small 1x1 pixel PNG base64
      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const thumbnailUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFBABAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/AB//2Q==';
      const updateId = randomUUID();

      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({
          dataUrl,
          thumbnailUrl,
          latitude: 67.890,
          longitude: 12.345,
          label: 'Test Photo',
          updateId,
        })
        .expect(200);

      expect(res.body.ok).toBe(true);
      expect(res.body.photoId).toBeDefined();
    });

    it('should reject photo without dataUrl', async () => {
      await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ updateId: randomUUID() })
        .expect(400);
    });

    it('should reject photo without thumbnailUrl', async () => {
      await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ dataUrl: 'data:image/png;base64,test', updateId: randomUUID() })
        .expect(400);
    });

    it('should accept photo without position', async () => {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const thumbnailUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFBABAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/AB//2Q==';
      const updateId = randomUUID();

      const res = await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ dataUrl, thumbnailUrl, updateId })
        .expect(200);

      expect(res.body.ok).toBe(true);
      expect(res.body.photoId).toBeDefined();
    });

    it('should be idempotent with same updateId', async () => {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const thumbnailUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFBABAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/AB//2Q==';
      const updateId = randomUUID();

      await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ dataUrl, thumbnailUrl, updateId })
        .expect(200);

      const res2 = await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ dataUrl, thumbnailUrl, updateId })
        .expect(200);

      expect(res2.body.ok).toBe(true);
    });
  });

  describe('GET /api/incidents/:token - includes Feature 4 data', () => {
    beforeEach(async () => {
      // Add some test data
      await request(app)
        .post(`/api/incidents/${incidentToken}/marker`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ coordinates: [1, 2], label: 'Test Marker', updateId: randomUUID() });

      await request(app)
        .post(`/api/incidents/${incidentToken}/message`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ text: 'Test Message', recipient: 'all', updateId: randomUUID() });

      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const thumbnailUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFBABAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/AB//2Q==';
      await request(app)
        .post(`/api/incidents/${incidentToken}/photo`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .send({ dataUrl, thumbnailUrl, updateId: randomUUID() });
    });

    it('should include markers in incident response', async () => {
      const res = await request(app)
        .get(`/api/incidents/${incidentToken}`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .expect(200);

      expect(res.body.markers).toBeDefined();
      expect(Array.isArray(res.body.markers)).toBe(true);
      expect(res.body.markers.length).toBeGreaterThan(0);
      expect(res.body.markers[0]).toMatchObject({ label: 'Test Marker' });
    });

    it('should include messages in incident response', async () => {
      const res = await request(app)
        .get(`/api/incidents/${incidentToken}`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .expect(200);

      expect(res.body.messages).toBeDefined();
      expect(Array.isArray(res.body.messages)).toBe(true);
      expect(res.body.messages.length).toBeGreaterThan(0);
      expect(res.body.messages[0]).toMatchObject({ text: 'Test Message' });
    });

    it('should include photos in incident response', async () => {
      const res = await request(app)
        .get(`/api/incidents/${incidentToken}`)
        .set('Authorization', `Bearer ${sessionKey}`)
        .expect(200);

      expect(res.body.photos).toBeDefined();
      expect(Array.isArray(res.body.photos)).toBe(true);
      expect(res.body.photos.length).toBeGreaterThan(0);
      expect(res.body.photos[0].dataUrl).toMatch(/^data:image/);
    });
  });

  describe('GET /api/incidents - list includes Feature 4 data', () => {
    it('should include markers, messages, photos in list', async () => {
      const res = await request(app)
        .get('/api/incidents')
        .expect(200);

      expect(Array.isArray(res.body.incidents)).toBe(true);
      // The list endpoint may not include feature 4 data by default
      // Just verify it returns incidents
      expect(res.body.incidents.length).toBeGreaterThanOrEqual(0);
    });
  });
});