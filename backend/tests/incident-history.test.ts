import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { INCIDENT_SOCKET_EVENTS } from '@cockpit/protocol';

const SIM_SECRET = 'sim-secret';
let app: ReturnType<typeof createApp>;
let baseUrl = '';

beforeAll(async () => {
  app = createApp({
    simSharedSecret: SIM_SECRET,
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4', '/samples/sample-2.mp4'],
  });
  await new Promise<void>((r) => app.httpServer.listen(0, r));
  const addr = app.httpServer.address();
  baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterAll(() => {
  app.io.close();
  app.incidentStore.clear();
  app.httpServer.close();
});

function connectSocket(token: string, auth?: { sessionKey?: string; ownerKey?: string }): { socket: Socket; connected: Promise<Socket> } {
  const s = ioc(`${baseUrl}/incident/${token}`, {
    auth,
    transports: ['websocket'],
    reconnection: false,
    autoConnect: false,
  });
  const connected = new Promise<Socket>((resolve, reject) => {
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
  s.connect();
  return { socket: s, connected };
}

async function startIncident(ownerName: string) {
  const res = await request(app.app).post('/api/incidents').send({ ownerName });
  expect(res.status).toBe(200);
  return res.body; // { token, ownerKey, participantId, sessionKey }
}

async function endIncident(token: string, ownerKey: string) {
  const res = await request(app.app)
    .post(`/api/incidents/${token}/end`)
    .send({ ownerKey });
  expect(res.status).toBe(200);
}

describe('Incident History API', () => {
  it('returns 401 without ownerKey or sessionKey for live incidents', async () => {
    const { token } = await startIncident('Owner');
    const res = await request(app.app).get(`/api/incidents/${token}/history`);
    expect(res.status).toBe(401);
  });

  it('allows ownerKey to access history of live incidents', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-owner-key', ownerKey);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('participants');
    expect(res.body).toHaveProperty('events');
    expect(res.body).toHaveProperty('markers');
    expect(res.body).toHaveProperty('createdAt');
  });

  it('allows sessionKey to access history of live incidents', async () => {
    const { token, sessionKey } = await startIncident('Owner');
    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-session-key', sessionKey);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('participants');
  });

  it('requires ownerKey to access history of ended incidents', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    await endIncident(token, ownerKey);

    // Without ownerKey
    const res = await request(app.app).get(`/api/incidents/${token}/history`);
    expect(res.status).toBe(403);
  });

  it('rejects non-owner with wrong ownerKey for ended incidents', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    await endIncident(token, ownerKey);

    // With wrong ownerKey
    const wrongKey = 'wrong-owner-key-for-review';
    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-owner-key', wrongKey);
    expect(res.status).toBe(403);
  });

  it('allows owner to access history of ended incidents', async () => {
    const { token, ownerKey } = await startIncident('Owner 1');
    await endIncident(token, ownerKey);

    // With correct ownerKey
    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-owner-key', ownerKey);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('participants');
    expect(res.body).toHaveProperty('events');
    expect(res.body).toHaveProperty('endedAt');
  });

  it('includes all events in chronological order for ended incidents', async () => {
    const { token, ownerKey } = await startIncident('Owner 2');
    const socket1 = (await connectSocket(token, { ownerKey })).socket;
    await socket1.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_MOVED, {
      latitude: 37.75, longitude: -122.43, accuracy: 5, locationTimestamp: Date.now(),
    });

    // Simulate another participant joining
    const { sessionKey: otherSessionKey } = await startIncident('Participant 1');
    const socket2 = (await connectSocket(token, { sessionKey: otherSessionKey })).socket;
    await socket2.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_MOVED, {
      latitude: 37.77, longitude: -122.41, accuracy: 5, locationTimestamp: Date.now(),
    });

    await socket2.emit(INCIDENT_SOCKET_EVENTS.PARTICIPANT_MOVED, {
      latitude: 37.78, longitude: -122.40, accuracy: 5, locationTimestamp: Date.now(),
    });

    await endIncident(token, ownerKey);

    // Close sockets to avoid unhandled rejection when incident ends
    socket1.close();
    socket2.close();

    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-owner-key', ownerKey);

    expect(res.status).toBe(200);
    const events = res.body.events;

    // Last event should be the incident ending
    expect(events[events.length - 1].type).toBe('ended');

    // Check chronological order (timestamps should be in increasing order)
    for (let i = 1; i < events.length; i++) {
      expect(events[i].timestamp).toBeGreaterThanOrEqual(events[i - 1].timestamp);
    }
  });

  it('includes endedAt timestamp for ended incidents', async () => {
    const { token, ownerKey } = await startIncident('Owner 3');
    await endIncident(token, ownerKey);

    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-owner-key', ownerKey);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('endedAt');
    expect(res.body.endedAt).toBeDefined();
    expect(res.body.endedAt).toBeGreaterThan(res.body.createdAt);
  });

  it('includes serverNow timestamp in response', async () => {
    const { token, ownerKey } = await startIncident('Owner 4');
    await endIncident(token, ownerKey);

    const res = await request(app.app)
      .get(`/api/incidents/${token}/history`)
      .set('x-owner-key', ownerKey);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('serverNow');
    expect(res.body.serverNow).toBeDefined();
  });
});
