# Feature 2: Shared Live Map — Plan (Approved)

**Goal**: Single map showing incident status+elapsed (FR-2.1), all participant positions (FR-2.2), all drone positions+camera (FR-2.3), incident point/polygon/line (FR-2.4). Mobile-first, reuses existing `CesiumMap.tsx`. Timebox: 2.5 hours.

---

## Approved Changes from Review

1. **AreaTool simplified**: Owner clicks points → Finish (Point/Line/Polygon). Edit = redraw or clear. No vertex dragging.
2. **Server is source of truth**: No localStorage for area/locations. Late joiner gets current area + all participant locations in initial snapshot.
3. **Freshness logic**: ONE pure function in `protocol/src/index.ts` with single threshold config. Used for participants AND drones. Input: last update age (server time). Unit tested.
4. **Elapsed time**: Computed from server's `createdAt`, not client clock.
5. **Auth & idempotency**: Location/area endpoints require `sessionKey`/`ownerKey`, only work while `live`, idempotent on client `updateId`.
6. **Location update interval**: Config setting (default 10s, 1s in test mode) for Playwright mocking.
7. **Event log**: Every area change, location sharing start/stop goes into incident event log with server timestamp.
8. **Drones**: Incident page shows starter kit drones from existing socket. No second feed.
9. **Tests**: Freshness unit tests, API tests, 2-browser Playwright (participant location on owner's map). If >20 min, stop.

---

## Existing to Reuse

- `CesiumMap.tsx`: Cesium viewer, 2D/3D toggle, drone/dock entities, tracks, height refs
- `CockpitPage.tsx`: Left panel, main map, VideoTile
- `IncidentPage.tsx`: Owner starts/ends, JoinDialog, ParticipantList, IncidentHeader (status + elapsed + invite link)
- `incident.store.ts`: token, status, participants[], events[], createdAt/endedAt, socket sync
- Protocol: `Participant`, `Incident`, `IncidentEvent`

---

## Changes Needed

### 1. Protocol (`protocol/src/index.ts`)
Add to `Participant`:
```ts
interface Participant {
  ...
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number;
  locationTimestamp?: number; // server time of last update
  locationSharing?: boolean;
  locationUpdateId?: string;   // for idempotency
}
```

Add to `Incident`:
```ts
interface Incident {
  ...
  incidentArea?: {
    type: 'Point' | 'LineString' | 'Polygon';
    coordinates: number[][]; // [lon, lat]
    label?: string;
    updatedAt?: number;
    updateId?: string;       // for idempotency
  };
  // Config
  locationUpdateIntervalMs?: number; // default 10000, test 1000
}
```

**Freshness function** (pure, single threshold config):
```ts
export type FreshnessState = 'Live' | 'Delayed' | 'Stale' | 'Disconnected' | 'Unavailable';

export const FRESHNESS_THRESHOLDS = {
  live: 5000,      // < 5s
  delayed: 15000,  // < 15s
  stale: 60000,    // < 60s
  // >= 60s = Disconnected, no data = Unavailable
} as const;

export function computeFreshness(
  lastUpdateMs: number | undefined,
  nowMs: number,
  thresholds = FRESHNESS_THRESHOLDS
): FreshnessState { ... }
```

Unit test: `protocol/tests/freshness.test.ts`

### 2. Incident Types (`backend/src/incident/types.ts`, `frontend/src/api/client.ts`)
- Extend `Participant`, `Incident`, `GetIncidentResponse` with new fields
- Add `UpdateLocationRequest`, `UpdateAreaRequest`, responses

### 3. Backend Router (`backend/src/incident/router.ts`)
- `POST /api/incidents/:token/location` — `{ latitude, longitude, accuracy, updateId }` → broadcasts `participant:moved`, appends event `location:started`/`location:updated`
- `POST /api/incidents/:token/area` — `{ type, coordinates, label, updateId }` → broadcasts `incident:area`, appends event `area:updated`
- Both: require auth, check `status === 'live'`, idempotent on `updateId`

### 4. Backend Socket (`backend/src/incident/socket.ts`)
- Add `PARTICIPANT_MOVED`, `INCIDENT_AREA` to `INCIDENT_SOCKET_EVENTS`
- On connect: send current area + all participant locations in `PARTICIPANT_LIST`

### 5. Frontend Store (`frontend/src/store/incident.store.ts`)
- Add `updateParticipantLocation()`, `setIncidentArea()` — NO localStorage persist
- Add `setLocationSharing(participantId, boolean)`

### 6. Frontend Socket (`frontend/src/hooks/useIncident.ts`)
- Handle `participant:moved` → `updateParticipantLocation`
- Handle `incident:area` → `setIncidentArea`

### 7. ShareLocationButton (`frontend/src/components/ShareLocationButton.tsx`)
- One-tap Geolocation API, starts interval (config `locationUpdateIntervalMs` → default 10s, test 1s)
- Shows freshness badge using `computeFreshness()` from protocol
- Stop button → sends `locationSharing: false`, appends `location:stopped` event

### 8. AreaTool (`frontend/src/components/AreaTool.tsx`)
- Owner only, map toolbar button
- Modes: Point / Line / Polygon (radio)
- Click map → add vertex; double-click or "Finish" → POST /area
- "Clear" → POST /area with empty coordinates (or DELETE)
- No vertex dragging

### 9. CesiumMap (`frontend/src/components/CesiumMap.tsx`)
- Subscribe to `incidentStore.participants` + `incidentStore.incidentArea`
- Render participant billboards (person icon, color by role, accuracy circle, freshness badge)
- Render incident area entity (Point=pin, LineString=polyline, Polygon=polygon with overlay)
- Keep existing drone/dock/tracks — just add layers

### 10. IncidentHeader (`frontend/src/components/IncidentHeader.tsx`)
- Elapsed time: `Date.now() - incident.createdAt` (server time from store)
- Add `ShareLocationButton` for non-owner participants
- Add `AreaTool` for owner

### 11. Config (`frontend/src/config.ts`, `backend/src/config.ts`)
- `locationUpdateIntervalMs: number` (default 10000, test overrides to 1000)

---

## API Sketch

```
POST /api/incidents/:token/location
  Auth: x-session-key
  Body: { latitude, longitude, accuracy, updateId }
  Response: { ok: true }
  Broadcast: participant:moved { participantId, latitude, longitude, accuracy, locationTimestamp, locationUpdateId }
  Event: location:started | location:updated { participantId, timestamp }

POST /api/incidents/:token/area
  Auth: x-owner-key
  Body: { type: 'Point'|'LineString'|'Polygon', coordinates: number[][], label?, updateId }
  Response: { ok: true }
  Broadcast: incident:area { type, coordinates, label, updatedAt, updateId }
  Event: area:updated { type, coordinates, label, updatedAt }

GET /api/incidents/:token
  Response includes: incidentArea, participants[].latitude/longitude/locationAccuracy/locationTimestamp/locationSharing
```

Socket events (add to `INCIDENT_SOCKET_EVENTS`):
- `PARTICIPANT_MOVED: 'participant:moved'`
- `INCIDENT_AREA: 'incident:area'`

---

## Implementation Order (2.5 hours)

| Time | Step | Files |
|------|------|-------|
| 0:00-0:20 | 1. Protocol: freshness fn + types | `protocol/src/index.ts`, `protocol/tests/freshness.test.ts` |
| 0:20-0:40 | 2. Backend types + router (location, area) | `backend/src/incident/types.ts`, `backend/src/incident/router.ts` |
| 0:40-1:00 | 3. Backend socket + freshness broadcast | `backend/src/incident/socket.ts` |
| 1:00-1:15 | 4. Frontend types + store | `frontend/src/api/client.ts`, `frontend/src/store/incident.store.ts` |
| 1:15-1:30 | 5. Frontend socket handlers | `frontend/src/hooks/useIncident.ts` |
| 1:30-1:50 | 6. ShareLocationButton + AreaTool | `frontend/src/components/ShareLocationButton.tsx`, `AreaTool.tsx` |
| 1:50-2:10 | 7. CesiumMap: participants + area layers | `frontend/src/components/CesiumMap.tsx` |
| 2:10-2:20 | 8. IncidentHeader + config integration | `frontend/src/components/IncidentHeader.tsx`, `frontend/src/config.ts` |
| 2:20-2:30 | 9. Tests: freshness unit, API, quick Playwright | `protocol/tests/freshness.test.ts`, `backend/tests/incident-map.test.ts`, `tests/e2e/shared-map.spec.ts` |

---

## Tests

- **Unit**: `protocol/tests/freshness.test.ts` — all 5 states at thresholds
- **Unit**: `backend/tests/incident-map.test.ts` — POST /location auth/live/idempotent/broadcast, POST /area auth/live/idempotent/broadcast, GET includes area+locations
- **E2E**: `tests/e2e/shared-map.spec.ts` — owner draws polygon, participant shares location, both see on map. Timeout 20 min max.