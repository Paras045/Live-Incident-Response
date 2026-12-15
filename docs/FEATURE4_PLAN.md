# Feature 4: Markers + Photos + Chat — Plan (Approved)

**Goal**: Any participant drops point markers with labels (FR-4.3), messages to all/one with delivery acks (FR-4.2), photos with optional map location (FR-4.1), offline queue + retry without duplicates (NFR 8.3), all in event log (FR-5.2), exposed in `window.__incidentState` with stable testids. Timebox: 2.5 hours.

---

## Approved Constraints

1. **Markers**: Point only (no lines/polygons). Author + timestamp. Only author can delete. Sync via socket.
2. **Chat**: Direct messages (to one) + broadcast (to all). Each message: author, time, "delivered to N" / "seen by" acks. Short, highlighted on arrival. No group messages (cut if short on time).
3. **Photos**: File input with `capture="environment"` on phones. Compressed base64 dataUrl (resize max 600px wide on canvas). Optional map location (tap marker to attach). In-memory. Thumbnail → click → modal full size. **Cut first if time runs short.**
4. **Offline**: Client-side queue with `clientId` (uuid). On reconnect, flush queue with same `clientId` for server dedup. Server uses `processedRequestIds` (existing).
5. **Event log**: Every marker, message, photo, ack → `IncidentEvent` with server timestamp + author.
6. **Test hook**: `window.__incidentState` includes `markers`, `messages` (with recipients + acks), `photos`. Stable `data-testid` on all UI elements.
7. **Tests**: API tests (auth, idempotency, wrong recipient, 410 after end) + 1 Playwright test using the hook. 20 min max, else mark fixme.

---

## Critical Adjustments from Review

1. **Never clear on incident end**: Markers, messages, photos are KEPT in memory when incident ends (for Feature 5 read-only review). Do NOT clear them.
2. **Photos as base64 dataUrl**: Use compressed base64 dataUrl (resize max 600px wide on canvas) instead of blob: URLs, so images transmit over JSON/socket.
3. **Marker deletion via list/overlay**: Do NOT use right-click/long-press on Cesium canvas. Render a small list of active markers (or marker overlay) with standard delete button (`data-testid="marker-delete-{id}"`) visible only to author.
4. **Minimal fast UI**: Keep UI minimal and fast to finish within 1.5–2 hours.

---

## Existing to Reuse

- `protocol/src/index.ts`: `IncidentEvent`, `Participant`, `Incident`, `INCIDENT_SOCKET_EVENTS`, `computeFreshness`, `FRESHNESS_THRESHOLDS`
- `backend/src/incident/types.ts`: `StoredParticipant`, `StoredIncident`, `createIncident`, `generateSessionKey`, `incidentStore`
- `backend/src/incident/router.ts`: Auth (`sessionKey`, `ownerKey`), status checks (`live`/`ended`), idempotency via `updateId`, event logging, socket broadcast
- `backend/src/incident/socket.ts`: Dynamic namespaces, `INCIDENT_SNAPSHOT` with full state sync on connect
- `frontend/src/store/incident.store.ts`: Zustand store, `participants`, `events`, `incidentArea`, socket sync
- `frontend/src/hooks/useIncident.ts`: Socket listeners, stores server time snapshot
- `frontend/src/api/client.ts`: `apiFetch`, typed request/response interfaces
- `frontend/src/components/CesiumMap.tsx`: Entity rendering, `viewerRef`, `buildIncidentStateSnapshot` → `window.__incidentState`
- `frontend/src/testids.ts`: `TESTIDS` pattern for stable selectors

---

## Changes Needed

### 1. Protocol (`protocol/src/index.ts`)

**Add marker, message, photo types to Participant/Incident:**

```ts
// Marker (point only, FR-4.3)
export interface IncidentMarker {
  id: string;                    // uuid
  type: 'Point';
  coordinates: [number, number]; // [lon, lat]
  label: string;                 // short, max 50 chars
  authorId: string;              // participantId
  authorName: string;
  createdAt: number;             // server timestamp
  updateId: string;              // for idempotency
}

// Message (FR-4.2)
export type MessageRecipient = 'all' | string; // 'all' or participantId
export interface IncidentMessage {
  id: string;                    // uuid
  authorId: string;
  authorName: string;
  text: string;                  // short, max 280 chars
  recipient: MessageRecipient;   // 'all' or target participantId
  createdAt: number;             // server timestamp
  updateId: string;              // for idempotency
}

// Acknowledgement (for delivered/seen)
export interface MessageAck {
  messageId: string;
  participantId: string;
  participantName: string;
  type: 'delivered' | 'seen';
  timestamp: number;
}

// Photo (FR-4.1) — compressed base64 dataUrl
export interface IncidentPhoto {
  id: string;                    // uuid
  authorId: string;
  authorName: string;
  dataUrl: string;               // base64 data URL (compressed, max 600px wide)
  thumbnailUrl: string;          // small base64 data URL for list
  latitude?: number;             // optional map location
  longitude?: number;
  label?: string;                // optional caption
  createdAt: number;             // server timestamp
  updateId: string;              // for idempotency
}

// Extend IncidentEventType
export type IncidentEventType =
  | 'joined' | 'left' | 'connected' | 'disconnected' | 'ended'
  | 'location:started' | 'location:updated' | 'location:stopped'
  | 'area:updated'
  // Feature 4
  | 'marker:added' | 'marker:removed'
  | 'message:sent' | 'message:ack'
  | 'photo:added';

// Extend IncidentEvent
export interface IncidentEvent {
  type: IncidentEventType;
  participantId: string;
  participantName: string;
  timestamp: number;
  // Feature 4 payloads
  markerId?: string;
  messageId?: string;
  ackType?: 'delivered' | 'seen';
  photoId?: string;
}

// Extend Incident
export interface Incident {
  // ... existing fields
  markers: Map<string, IncidentMarker>;        // keyed by marker id
  messages: Map<string, IncidentMessage>;      // keyed by message id
  photos: Map<string, IncidentPhoto>;          // keyed by photo id
  messageAcks: Map<string, MessageAck[]>;      // keyed by message id -> acks[]
}

// Socket events
export const INCIDENT_SOCKET_EVENTS = {
  // ... existing
  // Feature 4
  MARKER_ADDED: 'marker:added',
  MARKER_REMOVED: 'marker:removed',
  MESSAGE_SENT: 'message:sent',
  MESSAGE_ACK: 'message:ack',
  PHOTO_ADDED: 'photo:added',
} as const;

export type IncidentSocketEvent =
  | // ... existing
  | { event: typeof INCIDENT_SOCKET_EVENTS.MARKER_ADDED; data: IncidentMarker }
  | { event: typeof INCIDENT_SOCKET_EVENTS.MARKER_REMOVED; data: { markerId: string; authorId: string } }
  | { event: typeof INCIDENT_SOCKET_EVENTS.MESSAGE_SENT; data: IncidentMessage }
  | { event: typeof INCIDENT_SOCKET_EVENTS.MESSAGE_ACK; data: MessageAck }
  | { event: typeof INCIDENT_SOCKET_EVENTS.PHOTO_ADDED; data: IncidentPhoto };
```

**Unit test**: `protocol/tests/feature4-types.test.ts` — type compilation, event structure.

### 2. Incident Types (`backend/src/incident/types.ts`, `frontend/src/api/client.ts`)

**Backend** — extend `StoredParticipant`, `StoredIncident`, add request/response types:
- `AddMarkerRequest`, `AddMarkerResponse`
- `RemoveMarkerRequest`, `RemoveMarkerResponse`
- `SendMessageRequest`, `SendMessageResponse`
- `AckMessageRequest`, `AckMessageResponse`
- `AddPhotoRequest`, `AddPhotoResponse`
- `GetIncidentResponse` includes `markers`, `messages`, `photos`

**Frontend** — mirror types in `client.ts` for API calls.

### 3. Backend Router (`backend/src/incident/router.ts`)

**POST /api/incidents/:token/marker** — Add point marker
- Auth: `sessionKey` (any participant)
- Body: `{ coordinates: [lon, lat], label, updateId }`
- Validate: live incident, valid coords, label ≤ 50 chars
- Idempotency: `updateId` in `incident.processedRequestIds`
- Create `IncidentMarker` with server timestamp, author from session
- Add to `incident.markers`, log `marker:added` event
- Broadcast `marker:added` to namespace

**DELETE /api/incidents/:token/marker/:markerId** — Remove marker (author only)
- Auth: `sessionKey`
- Validate: marker exists, requester === marker.authorId
- Idempotency: `updateId` (or use markerId as dedup key)
- Remove from `incident.markers`, log `marker:removed` event
- Broadcast `marker:removed`

**POST /api/incidents/:token/message** — Send message
- Auth: `sessionKey`
- Body: `{ text, recipient: 'all' | participantId, updateId }`
- Validate: live, text ≤ 280, recipient valid if not 'all'
- Idempotency: `updateId`
- Create `IncidentMessage`, add to `incident.messages`
- Log `message:sent` event
- Broadcast `message:sent` to all (if 'all') or to sender + recipient rooms

**POST /api/incidents/:token/message/:messageId/ack** — Ack message (delivered/seen)
- Auth: `sessionKey`
- Body: `{ type: 'delivered' | 'seen', updateId }`
- Validate: message exists, recipient matches (or 'all')
- Idempotency: `updateId` (or composite key: messageId+participantId+type)
- Add `MessageAck` to `incident.messageAcks[messageId]`
- Log `message:ack` event
- Broadcast `message:ack` to namespace

**POST /api/incidents/:token/photo** — Add photo
- Auth: `sessionKey`
- Body: `{ dataUrl, thumbnailUrl, latitude?, longitude?, label?, updateId }` (JSON with base64)
- Validate: live, dataUrl present, thumbnailUrl present, dataUrl size limit
- Idempotency: `updateId`
- Create `IncidentPhoto`, add to `incident.photos`
- Log `photo:added` event
- Broadcast `photo:added`

**GET /api/incidents/:token** — Include `markers`, `messages`, `photos` in response.

### 4. Backend Socket (`backend/src/incident/socket.ts`)

- Add new events to `INCIDENT_SOCKET_EVENTS`
- On connect (`sendSnapshot`): include `markers`, `messages`, `photos`, `messageAcks` in snapshot
- Rooms: join `participant:${participantId}` for targeted message delivery (already done)
- Broadcast `message:sent` to all (if recipient='all') or to sender + recipient participant rooms
- Other events broadcast to all in namespace

### 5. Frontend Store (`frontend/src/store/incident.store.ts`)

Add state:
```ts
markers: IncidentMarker[];
messages: IncidentMessage[];
photos: IncidentPhoto[];
messageAcks: Record<string, MessageAck[]>; // messageId -> acks[]
```

Add actions:
```ts
addMarker: (marker: IncidentMarker) => void;
removeMarker: (markerId: string) => void;
addMessage: (message: IncidentMessage) => void;
addMessageAck: (messageId: string, ack: MessageAck) => void;
addPhoto: (photo: IncidentPhoto) => void;
setMarkers: (markers: IncidentMarker[]) => void;
setMessages: (messages: IncidentMessage[]) => void;
setPhotos: (photos: IncidentPhoto[]) => void;
setMessageAcks: (acks: Record<string, MessageAck[]>) => void;
```

**NO localStorage persist** — server is source of truth.

### 6. Frontend Socket (`frontend/src/hooks/useIncident.ts`)

Add listeners:
- `marker:added` → `addMarker`
- `marker:removed` → `removeMarker`
- `message:sent` → `addMessage`
- `message:ack` → `addMessageAck`
- `photo:added` → `addPhoto`
- `INCIDENT_SNAPSHOT`: hydrate `markers`, `messages`, `photos`, `messageAcks`

### 7. Frontend API (`frontend/src/api/client.ts`)

Add typed functions:
```ts
addMarker(token, coordinates, label, updateId, sessionKey)
removeMarker(token, markerId, sessionKey)
sendMessage(token, text, recipient, updateId, sessionKey)
ackMessage(token, messageId, type, updateId, sessionKey)
addPhoto(token, dataUrl, thumbnailUrl, latitude, longitude, label, updateId, sessionKey)
```

### 8. Frontend Components

#### MarkerTool (`frontend/src/components/MarkerTool.tsx`)
- Available to **all participants** (not just owner)
- Button in map toolbar → activates "place marker" mode
- Click map → prompt for label (short input, max 50 chars) → POST /marker
- Render markers on CesiumMap as billboards with label + author + time tooltip
- **Marker list overlay** (sidebar or floating panel): shows active markers with delete button (`data-testid="marker-delete-{id}"`) visible only to author
- Freshness badge on marker (uses `computeFreshness` with marker `createdAt`)

#### ChatPanel (`frontend/src/components/ChatPanel.tsx`)
- Sidebar component (below DronePanel or toggleable)
- Tabs: "All" + DM tabs per participant
- Message list: author, time, text, delivery status
  - "All" messages: show "delivered to N" (count of connected participants who acked delivered)
  - DM: show "delivered" / "seen" with recipient name
- Input: short text, Enter to send
- Highlight new messages briefly (CSS animation)
- Auto-ack "delivered" on receipt, "seen" when tab focused
- Stable `data-testid`: `chat-panel`, `chat-tab-all`, `chat-tab-{participantId}`, `chat-message-{id}`, `chat-input`

#### PhotoTool (`frontend/src/components/PhotoTool.tsx`) — **Cut first if short on time**
- Button in toolbar → file input `accept="image/*" capture="environment"`
- On select: compress to base64 dataUrl (max 600px wide via canvas), create thumbnail (150px)
- Optional: tap map to attach location (reuse marker coordinate flow)
- POST /photo with both base64 URLs + optional coords
- Render in chat/photo gallery as thumbnails → click → modal full size
- Stable `data-testid`: `photo-tool`, `photo-thumb-{id}`, `photo-modal`

#### Offline Queue (client-side, in `useIncident.ts` or new hook)
- `clientId` generated once per session (stored in localStorage)
- Queue: `{ type: 'marker'|'message'|'photo'|'ack', payload, clientId, timestamp }`
- On send failure (network error, 410, etc.): push to queue
- On socket reconnect (or manual flush): POST each with same `clientId` as `updateId` (or include `clientId` in body)
- Server dedup via `processedRequestIds` (already exists)
- Clear queue on success

### 9. CesiumMap (`frontend/src/components/CesiumMap.tsx`)

- Subscribe to `incidentStore.markers`, `incidentStore.photos`
- **Markers**: billboard (pin icon) + label (author + time in tooltip), accuracy circle, freshness badge
- **Photos**: if photo has coordinates, render camera icon billboard at location; click → open modal
- Keep existing participant, drone, area layers
- Update `buildIncidentStateSnapshot` to include `markers`, `messages`, `photos`, `messageAcks`

### 10. IncidentPage / IncidentHeader (`frontend/src/pages/IncidentPage.tsx`, `frontend/src/components/IncidentHeader.tsx`)

- Add `MarkerTool`, `ChatPanel`, `PhotoTool` to sidebar or map toolbar
- `ChatPanel` in sidebar (responsive: collapsible on mobile)
- Expose test hook: `window.__incidentState.markers`, `.messages`, `.photos`, `.messageAcks`

### 11. Config (`frontend/src/config.ts`, `backend/src/config.ts`)

- `maxMarkerLabelLength: 50`
- `maxMessageLength: 280`
- `photoMaxSizeBytes: 2_000_000` (2MB base64)
- `photoMaxWidth: 600` (px for compression)
- `photoThumbnailSize: 150` (px)

---

## API Sketch

```
POST /api/incidents/:token/marker
  Auth: x-session-key
  Body: { coordinates: [lon, lat], label, updateId }
  Response: { ok: true, markerId }
  Broadcast: marker:added { marker }
  Event: marker:added { markerId, authorId, timestamp }

DELETE /api/incidents/:token/marker/:markerId
  Auth: x-session-key
  Response: { ok: true }
  Broadcast: marker:removed { markerId, authorId }
  Event: marker:removed { markerId, authorId, timestamp }

POST /api/incidents/:token/message
  Auth: x-session-key
  Body: { text, recipient: 'all' | participantId, updateId }
  Response: { ok: true, messageId }
  Broadcast: message:sent { message } (to all or to sender+recipient)
  Event: message:sent { messageId, authorId, recipient, timestamp }

POST /api/incidents/:token/message/:messageId/ack
  Auth: x-session-key
  Body: { type: 'delivered' | 'seen', updateId }
  Response: { ok: true }
  Broadcast: message:ack { messageId, participantId, type, timestamp }
  Event: message:ack { messageId, participantId, type, timestamp }

POST /api/incidents/:token/photo
  Auth: x-session-key
  Body: { dataUrl, thumbnailUrl, latitude?, longitude?, label?, updateId }
  Response: { ok: true, photoId }
  Broadcast: photo:added { photo }
  Event: photo:added { photoId, authorId, timestamp }

GET /api/incidents/:token
  Response includes: markers[], messages[], photos[], messageAcks{}
```

Socket events (add to `INCIDENT_SOCKET_EVENTS`):
- `MARKER_ADDED: 'marker:added'`
- `MARKER_REMOVED: 'marker:removed'`
- `MESSAGE_SENT: 'message:sent'`
- `MESSAGE_ACK: 'message:ack'`
- `PHOTO_ADDED: 'photo:added'`

---

## Implementation Order (2.5 hours)

| Time | Step | Files |
|------|------|-------|
| 0:00-0:20 | 1. Protocol: types + events | `protocol/src/index.ts`, `protocol/tests/feature4-types.test.ts` |
| 0:20-0:45 | 2. Backend types + router (marker, message, photo, ack) | `backend/src/incident/types.ts`, `backend/src/incident/router.ts` |
| 0:45-1:05 | 3. Backend socket + snapshot | `backend/src/incident/socket.ts` |
| 1:05-1:20 | 4. Frontend types + store + API | `frontend/src/api/client.ts`, `frontend/src/store/incident.store.ts` |
| 1:20-1:35 | 5. Frontend socket handlers | `frontend/src/hooks/useIncident.ts` |
| 1:35-2:00 | 6. MarkerTool + ChatPanel (+ PhotoTool if time) | `frontend/src/components/MarkerTool.tsx`, `ChatPanel.tsx`, `PhotoTool.tsx` |
| 2:00-2:15 | 7. CesiumMap: marker/photo layers + test hook | `frontend/src/components/CesiumMap.tsx` |
| 2:15-2:25 | 8. IncidentPage/Header integration + config | `frontend/src/pages/IncidentPage.tsx`, `IncidentHeader.tsx`, `config.ts` |
| 2:25-2:35 | 9. Offline queue (clientId + retry) | `frontend/src/hooks/useOfflineQueue.ts` (new) |
| 2:35-2:50 | 10. Tests: API + Playwright (20 min max) | `backend/tests/incident-markers-chat.test.ts`, `tests/e2e/feature4.spec.ts` |

---

## Tests

### Unit (Protocol)
- `protocol/tests/feature4-types.test.ts` — Type compilation, event structure validation

### API (Backend) — `backend/tests/incident-markers-chat.test.ts`
- **Marker**: POST auth/sessionKey, validation (coords, label length), idempotency (updateId), author-only delete, 410 after end, broadcast event
- **Message**: POST auth, recipient='all' vs participantId, wrong recipient → 400, idempotency, 410 after end, ack delivered/seen, broadcast to correct rooms
- **Photo**: POST auth, dataUrl+thumbnail required, optional coords, idempotency, 410 after end (cut if short)
- **Common**: unauthorized without sessionKey, FORBIDDEN with wrong sessionKey, GONE after end

### E2E (Playwright) — `tests/e2e/feature4.spec.ts` (20 min max)
- Start incident as owner
- Participant joins
- Participant drops marker with label → owner sees it on map with author/time
- Participant sends message to "all" → owner sees it with "delivered to 1"
- Owner sends DM to participant → participant sees "delivered"/"seen"
- (If time) Participant attaches photo with location → owner sees thumbnail, clicks → modal
- Verify `window.__incidentState` has markers, messages with acks, photos
- If >20 min: mark Playwright test as `fixme`

---

## Data-TestID Reference (add to `frontend/src/testids.ts`)

```ts
export const FEATURE4_TESTIDS = {
  // MarkerTool
  markerTool: 'marker-tool',
  markerPlaceBtn: 'marker-place-btn',
  markerLabelInput: 'marker-label-input',
  markerSubmit: 'marker-submit',
  markerCancel: 'marker-cancel',
  markerList: 'marker-list',
  markerListItem: (id: string) => `marker-list-item-${id}`,
  markerDeleteBtn: (id: string) => `marker-delete-${id}`,
  markerEntity: (id: string) => `marker-${id}`,
  // ChatPanel
  chatPanel: 'chat-panel',
  chatTabAll: 'chat-tab-all',
  chatTab: (participantId: string) => `chat-tab-${participantId}`,
  chatMessage: (id: string) => `chat-message-${id}`,
  chatMessageAuthor: (id: string) => `chat-message-author-${id}`,
  chatMessageTime: (id: string) => `chat-message-time-${id}`,
  chatMessageText: (id: string) => `chat-message-text-${id}`,
  chatMessageStatus: (id: string) => `chat-message-status-${id}`,
  chatInput: 'chat-input',
  chatSendBtn: 'chat-send-btn',
  // PhotoTool
  photoTool: 'photo-tool',
  photoInput: 'photo-input',
  photoLocationBtn: 'photo-location-btn',
  photoSubmit: 'photo-submit',
  photoThumb: (id: string) => `photo-thumb-${id}`,
  photoModal: 'photo-modal',
  photoModalImage: 'photo-modal-image',
  photoModalClose: 'photo-modal-close',
} as const;
```

---

## If Time Runs Short (Cut Order)

1. **Photos** — entire PhotoTool, photo API, photo socket events, photo rendering
2. **Group messages** — already cut (only 'all' and direct 1:1)
3. **Photo location attachment** — keep basic photo upload without map coords
4. **Message "seen" ack** — keep only "delivered" (auto on receive)
5. **Offline queue persistence** — keep in-memory queue only (no localStorage)

---

## Dependencies

```
Lifecycle (1) → Map (2) → Drone Panel (3) → Markers/Photos/Chat (4) → History (5)
                                     ↘
                                      Playwright (6) + Bug Flags (7) [parallel, after 3]
```

Feature 4 depends on:
- Incident lifecycle (token, participants, auth)
- Shared live map (CesiumMap, participant locations, socket namespace)
- Drone panel (not required but coexists in sidebar)

All use simulator interface (§9). No new services, DB, auth. State in memory, **NOT cleared on incident end** (for Feature 5 read-only review).