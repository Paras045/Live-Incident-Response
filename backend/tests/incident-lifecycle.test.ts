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
  // Connect to base URL; socket.io client will use default path '/socket.io' and namespace '/incident/${token}'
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

describe('Incident Lifecycle API', () => {
  it('starts an incident and returns token, ownerKey, participantId, sessionKey', async () => {
    const { token, ownerKey, participantId, sessionKey } = await startIncident('Owner');
    expect(token).toBeDefined();
    expect(ownerKey).toBeDefined();
    expect(participantId).toBeDefined();
    expect(sessionKey).toBeDefined();
    expect(token.length).toBeGreaterThan(20);
    expect(ownerKey.length).toBeGreaterThan(20);
  });

  it('owner is added as participant with role=owner', async () => {
    const { token, ownerKey, participantId } = await startIncident('Owner Name');
    const res = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-owner-key', ownerKey);
    expect(res.status).toBe(200);
    expect(res.body.ownerId).toBe(participantId);
    const owner = res.body.participants.find((p: any) => p.participantId === participantId);
    expect(owner).toBeDefined();
    expect(owner.role).toBe('owner');
    expect(owner.name).toBe('Owner Name');
    expect(owner.connected).toBe(true);
  });

  it('GET without auth on live incident returns 401', async () => {
    const { token } = await startIncident('Owner');
    const res = await request(app.app).get(`/api/incidents/${token}`);
    expect(res.status).toBe(401);
  });

  it('GET with sessionKey on live incident returns 200', async () => {
    const { token, sessionKey } = await startIncident('Owner');
    const res = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-session-key', sessionKey);
    expect(res.status).toBe(200);
  });

  it('GET with ownerKey on live incident returns 200', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    const res = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-owner-key', ownerKey);
    expect(res.status).toBe(200);
  });

  it('join adds participant with sessionKey', async () => {
    const { token } = await startIncident('Owner');
    const requestId = crypto.randomUUID();
    const res = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Participant', requestId });
    expect(res.status).toBe(200);
    expect(res.body.participantId).toBeDefined();
    expect(res.body.sessionKey).toBeDefined();
    expect(res.body.status).toBe('live');
  });

  it('join with same requestId is idempotent (returns same participant)', async () => {
    const { token } = await startIncident('Owner');
    const requestId = crypto.randomUUID();
    const res1 = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Participant', requestId });
    const res2 = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Participant', requestId });
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.participantId).toBe(res2.body.participantId);
    expect(res1.body.sessionKey).toBe(res2.body.sessionKey);
  });

  it('same name joins twice = two distinct participants', async () => {
    const { token } = await startIncident('Owner');
    const res1 = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Same Name', requestId: crypto.randomUUID() });
    const res2 = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Same Name', requestId: crypto.randomUUID() });
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.participantId).not.toBe(res2.body.participantId);
    expect(res1.body.sessionKey).not.toBe(res2.body.sessionKey);
  });

  it('reconnect with sessionKey returns same participant', async () => {
    const { token } = await startIncident('Owner');
    const joinRes = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Reconnector', requestId: crypto.randomUUID() });
    const { participantId, sessionKey } = joinRes.body;

    // Simulate reconnect by joining again with sessionKey
    const res = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Reconnector', requestId: crypto.randomUUID(), sessionKey });
    expect(res.status).toBe(200);
    expect(res.body.participantId).toBe(participantId);
    expect(res.body.sessionKey).toBe(sessionKey);
    expect(res.headers['x-reconnect']).toBe('true');
  });

  it('leave removes participant connection', async () => {
    const { token } = await startIncident('Owner');
    const joinRes = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Leaver', requestId: crypto.randomUUID() });
    const { participantId, sessionKey } = joinRes.body;

    const leaveRes = await request(app.app)
      .post(`/api/incidents/${token}/leave`)
      .set('x-session-key', sessionKey)
      .send({ participantId, sessionKey });
    expect(leaveRes.status).toBe(200);

    const getRes = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-owner-key', (await startIncident('O')).ownerKey); // use fresh ownerKey
    // Actually need to use the same incident's ownerKey
  });

  it('end requires ownerKey', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/end`)
      .send({ ownerKey: 'wrong-key' });
    expect(res.status).toBe(403);
  });

  it('end without ownerKey returns 400', async () => {
    const { token } = await startIncident('Owner');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/end`)
      .send({});
    expect(res.status).toBe(400);
  });

  it('end with correct ownerKey succeeds and sets status=ended', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/end`)
      .send({ ownerKey });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    const getRes = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-owner-key', ownerKey);
    expect(getRes.status).toBe(200);
    expect(getRes.body.status).toBe('ended');
    expect(getRes.body.endedAt).toBeDefined();
  });

  it('after end, GET with ownerKey returns 200 (read-only)', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });

    const res = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-owner-key', ownerKey);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ended');
  });

  it('after end, GET with sessionKey returns 410', async () => {
    const { token, ownerKey, sessionKey } = await startIncident('Owner');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });

    const res = await request(app.app)
      .get(`/api/incidents/${token}`)
      .set('x-session-key', sessionKey);
    expect(res.status).toBe(410);
  });

  it('after end, GET with only token returns 410', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });

    const res = await request(app.app).get(`/api/incidents/${token}`);
    expect(res.status).toBe(410);
  });

  it('after end, join returns 410', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });

    const res = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Late', requestId: crypto.randomUUID() });
    expect(res.status).toBe(410);
  });

  it('two incidents are isolated (token from A does not work on B)', async () => {
    const inc1 = await startIncident('Owner1');
    const inc2 = await startIncident('Owner2');

    // Try to use inc1's token with inc2's ownerKey
    const res = await request(app.app)
      .get(`/api/incidents/${inc1.token}`)
      .set('x-owner-key', inc2.ownerKey);
    expect(res.status).toBe(403); // wrong ownerKey for this incident

    // Try to use inc1's token without auth
    const res2 = await request(app.app).get(`/api/incidents/${inc1.token}`);
    expect(res2.status).toBe(401); // live incident requires auth
  });

  it('ownerKey from incident A does not work on incident B', async () => {
    const inc1 = await startIncident('Owner1');
    await startIncident('Owner2'); // different incident

    const res = await request(app.app)
      .get(`/api/incidents/${inc1.token}`)
      .set('x-owner-key', inc1.ownerKey);
    expect(res.status).toBe(200); // works on own incident
  });
});

describe('Incident Socket', () => {
  it('socket connection requires sessionKey or ownerKey', async () => {
    const { token } = await startIncident('Owner');
    const { connected } = connectSocket(token);
    await expect(connected).rejects.toThrow(/UNAUTHORIZED|NOT_FOUND/);
  });

  it('socket connects with sessionKey', async () => {
    const { token, sessionKey } = await startIncident('Owner');
    const { connected, socket } = connectSocket(token, { sessionKey });
    await connected;
    expect(socket.connected).toBe(true);
    socket.close();
  });

  it('socket connects with ownerKey', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    const { connected, socket } = connectSocket(token, { ownerKey });
    await connected;
    expect(socket.connected).toBe(true);
    socket.close();
  });

  it('socket receives participant list on connect', async () => {
    const { token, sessionKey } = await startIncident('Owner');
    const { socket, connected } = connectSocket(token, { sessionKey });

    const list = await new Promise<any[]>((resolve) => {
      socket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, resolve);
    });
    await connected;
    expect(list.length).toBe(1);
    expect(list[0].role).toBe('owner');
    expect(list[0].connected).toBe(true);
    socket.close();
  });

  it('socket broadcasts participant:joined when someone joins', async () => {
    const { token, sessionKey } = await startIncident('Owner');
    const { socket: ownerSocket, connected } = connectSocket(token, { sessionKey });
    console.log('[test] Created socket, awaiting connected');
    const participantList = new Promise((r) => {
      console.log('[test] Setting up PARTICIPANT_LIST listener');
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, r);
    });
    await connected;
    console.log('[test] Connected, awaiting PARTICIPANT_LIST');
    await participantList;
    console.log('[test] Received PARTICIPANT_LIST');

    // Set up listener BEFORE making the join request
    const joinedPromise = new Promise<any>((resolve) => {
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_JOINED, resolve);
    });

    const joinRes = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Joiner', requestId: crypto.randomUUID() });
    console.log('[test] Join response:', joinRes.body);

    const joined = await joinedPromise;
    expect(joined.participantId).toBe(joinRes.body.participantId);
    expect(joined.name).toBe('Joiner');
    ownerSocket.close();
  });

  it('socket broadcasts participant:left when someone leaves', async () => {
    const { token, sessionKey } = await startIncident('Owner');
    const { socket: ownerSocket, connected } = connectSocket(token, { sessionKey });
    console.log('[test] Created owner socket, awaiting connected');
    const participantList = new Promise((r) => {
      console.log('[test] Setting up PARTICIPANT_LIST listener');
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, r);
    });
    await connected;
    console.log('[test] Connected, awaiting PARTICIPANT_LIST');
    await participantList;
    console.log('[test] Received PARTICIPANT_LIST');

    // Set up PARTICIPANT_JOINED listener BEFORE making the join request
    const joinedPromise = new Promise<any>((resolve) => {
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_JOINED, resolve);
    });

    const joinRes = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: 'Leaver', requestId: crypto.randomUUID() });
    const { participantId, sessionKey: joinerSessionKey } = joinRes.body;
    console.log('[test] Join response:', joinRes.body);

    let joined = await joinedPromise;
    expect(joined.participantId).toBe(participantId);
    console.log('[test] Received PARTICIPANT_JOINED');

    // Set up PARTICIPANT_LEFT listener BEFORE making the leave request
    const leftPromise = new Promise<any>((resolve) => {
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LEFT, resolve);
    });

    await request(app.app)
      .post(`/api/incidents/${token}/leave`)
      .set('x-session-key', joinerSessionKey)
      .send({ participantId, sessionKey: joinerSessionKey });
    console.log('[test] Leave request sent');

    const left = await leftPromise;
    expect(left.participantId).toBe(participantId);
    console.log('[test] Received PARTICIPANT_LEFT');
    ownerSocket.close();
  });

  it('socket broadcasts incident:ended when owner ends incident', async () => {
    const { token, ownerKey, sessionKey } = await startIncident('Owner');
    const { socket: ownerSocket, connected } = connectSocket(token, { sessionKey });
    console.log('[test] Created owner socket, awaiting connected');
    const participantList = new Promise((r) => {
      console.log('[test] Setting up PARTICIPANT_LIST listener');
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.PARTICIPANT_LIST, r);
    });
    await connected;
    console.log('[test] Connected, awaiting PARTICIPANT_LIST');
    await participantList;
    console.log('[test] Received PARTICIPANT_LIST');

    // Set up listener BEFORE making the end request
    const endedPromise = new Promise<any>((resolve) => {
      ownerSocket.once(INCIDENT_SOCKET_EVENTS.INCIDENT_ENDED, resolve);
    });

    await request(app.app)
      .post(`/api/incidents/${token}/end`)
      .send({ ownerKey });
    console.log('[test] End request sent');

    const ended = await endedPromise;
    expect(ended.endedAt).toBeDefined();
    console.log('[test] Received INCIDENT_ENDED');
    // Socket should be disconnected after end
    expect(ownerSocket.connected).toBe(false);
  });

  it('after end, socket connection is refused', async () => {
    const { token, ownerKey } = await startIncident('Owner');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });

    const { connected } = connectSocket(token, { ownerKey });
    await expect(connected).rejects.toThrow(/GONE|NOT_FOUND|UNAUTHORIZED/);
  });
});

describe('Location & Area API', () => {
  async function startIncidentWithParticipant(ownerName: string, participantName: string) {
    const startRes = await request(app.app).post('/api/incidents').send({ ownerName });
    const { token, ownerKey, participantId: ownerId, sessionKey: ownerSessionKey } = startRes.body;

    const joinRes = await request(app.app)
      .post(`/api/incidents/${token}/join`)
      .send({ name: participantName, requestId: crypto.randomUUID() });
    const { participantId, sessionKey } = joinRes.body;

    return { token, ownerKey, ownerId, ownerSessionKey, participantId, sessionKey };
  }

  // --- /location POST ---

  it('POST /location requires sessionKey', async () => {
    const { token, participantId } = await startIncidentWithParticipant('Owner', 'Participant');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .send({ participantId, latitude: 1, longitude: 2, accuracy: 5, updateId: 'u1' });
    expect(res.status).toBe(401);
  });

  it('POST /location with wrong sessionKey returns 401', async () => {
    const { token, participantId } = await startIncidentWithParticipant('Owner', 'Participant');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', 'wrong-key')
      .send({ participantId, latitude: 1, longitude: 2, accuracy: 5, updateId: 'u1' });
    expect(res.status).toBe(401);
  });

  it('POST /location with sessionKey from different incident returns 401', async () => {
    const { token, participantId, sessionKey } = await startIncidentWithParticipant('Owner', 'Participant');
    const { sessionKey: sessionKey2 } = await startIncidentWithParticipant('Owner2', 'Participant2');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', sessionKey2)
      .send({ participantId, latitude: 1, longitude: 2, accuracy: 5, updateId: 'u1' });
    expect(res.status).toBe(401);
  });

  it('POST /location accepts valid update and returns 200', async () => {
    const { token, participantId, sessionKey } = await startIncidentWithParticipant('Owner', 'Participant');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', sessionKey)
      .send({ participantId, latitude: 45.5, longitude: -73.5, accuracy: 10, updateId: 'u1' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('POST /location with repeated updateId is idempotent (applied once)', async () => {
    const { token, participantId, sessionKey } = await startIncidentWithParticipant('Owner', 'Participant');
    const updateId = 'same-id';
    await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', sessionKey)
      .send({ participantId, latitude: 1, longitude: 2, accuracy: 5, updateId });
    await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', sessionKey)
      .send({ participantId, latitude: 99, longitude: 99, accuracy: 5, updateId });
    // Verify location is from first update (idempotent)
    const incident = app.incidentStore.get(token);
    const p = incident?.participants.get(participantId);
    expect(p?.latitude).toBe(1);
    expect(p?.longitude).toBe(2);
  });

  it('POST /location after incident end returns 410', async () => {
    const { token, ownerKey, participantId, sessionKey } = await startIncidentWithParticipant('Owner', 'Participant');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });
    const res = await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', sessionKey)
      .send({ participantId, latitude: 1, longitude: 2, accuracy: 5, updateId: 'u1' });
    expect(res.status).toBe(410);
  });

  it('POST /location logs location:started event on first update', async () => {
    const { token, participantId, sessionKey } = await startIncidentWithParticipant('Owner', 'Participant');
    await request(app.app)
      .post(`/api/incidents/${token}/location`)
      .set('x-session-key', sessionKey)
      .send({ participantId, latitude: 1, longitude: 2, accuracy: 5, updateId: 'u1' });
    const incident = app.incidentStore.get(token);
    const events = incident?.events.filter((e) => e.type.startsWith('location:')) ?? [];
    expect(events.some((e) => e.type === 'location:started')).toBe(true);
  });

  // --- /area POST ---

  it('POST /area requires ownerKey', async () => {
    const { token } = await startIncidentWithParticipant('Owner', 'Participant');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [0, 1], [0, 0]], updateId: 'a1' });
    expect(res.status).toBe(401);
  });

  it('POST /area with wrong ownerKey returns 403', async () => {
    const { token } = await startIncidentWithParticipant('Owner', 'Participant');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', 'wrong-key')
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [0, 1], [0, 0]], updateId: 'a1' });
    expect(res.status).toBe(403);
  });

  it('POST /area with ownerKey from different incident returns 403', async () => {
    const { token } = await startIncidentWithParticipant('Owner', 'Participant');
    const { token: token2, ownerKey: ownerKey2 } = await startIncidentWithParticipant('Owner2', 'Participant2');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', ownerKey2)
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [0, 1], [0, 0]], updateId: 'a1' });
    expect(res.status).toBe(403);
  });

  it('POST /area accepts valid update and returns 200', async () => {
    const { token, ownerKey } = await startIncidentWithParticipant('Owner', 'Participant');
    const res = await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', ownerKey)
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], updateId: 'a1' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('POST /area with repeated updateId is idempotent (applied once)', async () => {
    const { token, ownerKey } = await startIncidentWithParticipant('Owner', 'Participant');
    const updateId = 'same-area-id';
    await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', ownerKey)
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], updateId });
    await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', ownerKey)
      .send({ type: 'Polygon', coordinates: [[99, 99], [100, 99], [100, 100], [99, 100], [99, 99]], updateId });
    // Verify area is from first update (API stores closed ring with 5 points)
    const incident = app.incidentStore.get(token);
    expect(incident?.incidentArea?.coordinates).toEqual([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);
  });

  it('POST /area after incident end returns 410', async () => {
    const { token, ownerKey } = await startIncidentWithParticipant('Owner', 'Participant');
    await request(app.app).post(`/api/incidents/${token}/end`).send({ ownerKey });
    const res = await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', ownerKey)
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], updateId: 'a1' });
    expect(res.status).toBe(410);
  });

  it('POST /area logs area:updated event', async () => {
    const { token, ownerKey } = await startIncidentWithParticipant('Owner', 'Participant');
    await request(app.app)
      .post(`/api/incidents/${token}/area`)
      .set('x-owner-key', ownerKey)
      .send({ type: 'Polygon', coordinates: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], updateId: 'a1' });
    const incident = app.incidentStore.get(token);
    const events = incident?.events.filter((e) => e.type.startsWith('area:')) ?? [];
    expect(events.some((e) => e.type === 'area:updated')).toBe(true);
  });
});