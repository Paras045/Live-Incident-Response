# Live Incident Response — Hackathon Implementation Plan

**Source**: `docs/Assignment - Product Requirements.md`  
**Constraint**: 2 days, ~120 lines max. No code — planning only.

---

## Features (mapped to requirements)

### 1. Incident Lifecycle (FR-1.1–1.6, G1, P2)
Owner starts incident → gets **secure unguessable invite link** (no account/install). Participants join by name only. Owner ends incident → live access cut (token revoked). Access = this incident only.  
**Cut**: org management, roles, persistent accounts (§4.2, §11).

### 2. Shared Live Map (FR-2.1–2.4, G2, P1, P3, P4)
Single map shows: incident status + elapsed time (FR-2.1), all participant positions live (FR-2.2), all drone positions + camera view (FR-2.3), incident **point/polygon/line** + changes (FR-2.4). Works on phone + desktop (NFR 8.2).  
**Cut**: 3D terrain, Cesium-specific features, map layers beyond needs.

### 3. Drone Panel (FR-3.1–3.3, G2, G5, P5)
Per drone: state, telemetry (**dynamic/unknown fields**, FR-3.3), position, live video, warnings — each with **freshness badge (Live/Delayed/Stale/Disconnected/Unavailable, single threshold config, NFR 8.1)**. Simulator interface drives data (FR-3.1, §9). Shows **low battery warning** (§6.6).  
**Cut**: drone control, camera control, mission planning (§4.2, §11).

### 4. Markers + Photos + Chat (FR-4.1–4.4, G3, P1, P3, P4)
Any participant places **geo-markers: point, line, editable area** with label; shares **photos** (§6.3) tied to location; sends messages to **all / one / group** with **delivery acknowledgement**; markers + messages + photos stay tied to location/context (FR-4.3–4.4). Works hands-busy (short, impossible-to-miss). **Optimistic send + retry without duplicates** (NFR 8.3).  
**Cut**: rich text, threads, file upload (beyond photos), voice.

### 5. History / Late Join / Reconnect / Review (FR-5.1–5.3, G6, P6)
Append-only event log (joins, leaves, position updates, **markers, photos, messages**, simulator events, freshness changes, **drone state/battery**, **silent participant detection** §6.6). Late joiner replays log → understands current state (FR-5.1). Closed incident = **read-only timeline with full FR-5.2 data** (start/end, participants + times, all activity, location/connection changes, everything shared, simulator events). Auto-reconnect resumes from last event (NFR 8.3).  
**Cut**: search/filter in review, export, multi-incident view.

### 6. Playwright Test Harness (§10 success measures)
Multi-browser sessions (owner, drone op, field, remote, reviewer) driven by simulator. Assert: time-to-live-view on mobile, **all §6 moments handled in-product**, freshness states correct under simulated network loss, late joiner explains situation, reviewer reconstructs timeline.  
**Cut**: visual regression, load testing, CI integration.

### 7. Bug Flags (behind toggles)
Realistic bugs: stale position shows as live, message dropout on weak net, marker/photo desync on reconnect, freshness threshold drift, late-join log gap, video freeze undetected, ELZ/drone divert logic error, **ack spoofing**. Each behind env flag; tests verify detection.  
**Cut**: chaos injection framework, automated bug finding.

---

## Non-functional (enforced across features)

| NFR | Enforcement |
|-----|-------------|
| 8.1 Freshness | Every live datum has explicit state badge; **single thresholds config** |
| 8.2 Devices | Mobile-first CSS, touch targets ≥44px, no hover-only actions |
| 8.3 Networks | Optimistic UI, local queue + background sync, exponential backoff, **retry dedup** |
| 8.4 Access | Unguessable incident token; end incident → revoke token |
| 8.5 Integrity | Event log append-only with server timestamp; closed = immutable |

---

## What We Cut (explicit)

- Drone flight control / mission planning (§11)
- Permanent users, orgs, roles (§4.2, §11)
- Native mobile apps (§11)
- Real drone hardware (§9, §11)
- Radio / agency system replacement (§4.2, §11)
- Rich chat (threads, files beyond photos, voice)
- Search/filter/export in review
- Visual regression, load testing, CI
- Chaos injection, automated bug finding

---

## Section 6 Moments Still Not Handled

| Moment (§6) | Gap |
|-------------|-----|
| 6.5 "Two drones, one question" — paramedic asks to see person on roof, doesn't know/care which drone | No drone-tasking UI; operator must manually switch |
| 6.8 "How would a reviewer find the one moment that matters in hours of history?" | No search/filter/timeline scrubbing in review (cut) |
| 6.8 "What would a report on the incident contain, and who would it be for?" | No auto-report generation (cut) |
| 6.7 "Shift change — nothing lost between commanders" | Works via history replay, but no formal handoff summary view |

---

## Test Mapping (each feature → dedicated tests)

| Feature | Test File | Key Assertions |
|---------|-----------|----------------|
| 1. Lifecycle | `tests/incident-lifecycle.test.ts` | Start→join→leave→end; token revoke; no cross-incident access |
| 2. Live Map | `tests/live-map.test.ts` | All 4 layers update <500ms; mobile layout; network loss → stale badges |
| 3. Drone Panel | `tests/drone-panel.test.ts` | Dynamic telemetry renders; freshness 5 states correct; video plays; low battery |
| 4. Markers+Photos+Chat | `tests/markers-chat.test.ts` | Marker geo-sync (point/line/area); photo attach; message routing (all/one/group); ack; retry dedup |
| 5. History | `tests/history-review.test.ts` | Late join replay; closed incident read-only FR-5.2 complete; reconnect resumes; silent participant logged |
| 6. Playwright | `tests/e2e/*.spec.ts` | 5-browser scenario; §6 moments; success measures (§10) |
| 7. Bug Flags | `tests/bug-flags.test.ts` | Each flag injects bug; detector test passes when flag on |

---

## 2-Day Schedule (sequential, each feature shippable)

| Day | Morning | Afternoon |
|-----|---------|-----------|
| 1 | Feature 1 (Lifecycle) + Feature 2 (Map) | Feature 3 (Drone Panel) + Feature 4 (Markers/Photos/Chat) |
| 2 | Feature 5 (History/Review) | Feature 6 (Playwright) + Feature 7 (Bug Flags) + Integration |

---

## Dependencies

```
Lifecycle (1) → Map (2) → Drone Panel (3) → Markers/Photos/Chat (4) → History (5)
                                     ↘
                                      Playwright (6) + Bug Flags (7) [parallel, after 3]
```

All use simulator interface (§9). No new services, DB, auth. State in memory, cleared on incident end.