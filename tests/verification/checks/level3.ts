import { type Page } from 'playwright';
import { CheckResult } from './level1.js';
import { randomUUID } from 'crypto';

async function getStoredAuth(page: Page) {
  return page.evaluate(() => {
    let sessionKey =
      localStorage.getItem('flytbase_incident_sessionKey') ||
      localStorage.getItem('flytbase_sessionKey') ||
      '';
    let ownerKey =
      localStorage.getItem('flytbase_incident_ownerKey') ||
      localStorage.getItem('flytbase_ownerKey') ||
      '';
    let participantName =
      localStorage.getItem('flytbase_incident_participantName') ||
      localStorage.getItem('flytbase_participantName') ||
      '';

    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      const v = localStorage.getItem(k) || '';
      if (!sessionKey && k.toLowerCase().includes('sessionkey')) sessionKey = v;
      if (!ownerKey && k.toLowerCase().includes('ownerkey')) ownerKey = v;
      if (!participantName && k.toLowerCase().includes('participantname')) participantName = v;
    }

    const state = (window as any).__incidentState;
    if (!participantName && state?.currentParticipant?.name) {
      participantName = state.currentParticipant.name;
    }

    return { sessionKey, ownerKey, participantName: participantName || 'Test Participant' };
  });
}

export async function runLevel3Checks(
  ownerPage: Page,
  participantPage: Page,
  incidentToken: string
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  // Check 3.1: Marker Offline Retry Idempotency (BUG_DUPLICATE_MARKER_RECONNECT)
  try {
    const ownerAuth = await getStoredAuth(ownerPage);
    const participantAuth = await getStoredAuth(participantPage);
    const sessionKey = participantAuth.sessionKey || ownerAuth.sessionKey;
    const ownerKey = ownerAuth.ownerKey;
    const updateId = randomUUID();

    // Place marker first time
    await ownerPage.evaluate(
      async ({ token, sessionKey, ownerKey, updateId }) => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sessionKey) headers['x-session-key'] = sessionKey;
        if (ownerKey) headers['x-owner-key'] = ownerKey;

        await fetch(`/api/incidents/${token}/marker`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            coordinates: [-122.4, 37.7],
            label: 'Offline Marker',
            updateId,
          }),
        });
      },
      { token: incidentToken, sessionKey, ownerKey, updateId }
    );

    await ownerPage.waitForTimeout(800);

    // Retry same marker with identical updateId
    await ownerPage.evaluate(
      async ({ token, sessionKey, ownerKey, updateId }) => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sessionKey) headers['x-session-key'] = sessionKey;
        if (ownerKey) headers['x-owner-key'] = ownerKey;

        await fetch(`/api/incidents/${token}/marker`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            coordinates: [-122.4, 37.7],
            label: 'Offline Marker',
            updateId,
          }),
        });
      },
      { token: incidentToken, sessionKey, ownerKey, updateId }
    );

    await ownerPage.waitForTimeout(800);

    const markers = await ownerPage.evaluate(
      async ({ token, sessionKey, ownerKey }) => {
        const headers: Record<string, string> = {};
        if (sessionKey) headers['x-session-key'] = sessionKey;
        if (ownerKey) headers['x-owner-key'] = ownerKey;

        const res = await fetch(`/api/incidents/${token}`, { headers });
        const text = await res.text();
        if (res.ok && text) {
          const data = JSON.parse(text);
          if (Array.isArray(data.markers)) return data.markers;
        }
        return (window as any).__incidentState?.markers || [];
      },
      { token: incidentToken, sessionKey: ownerAuth.sessionKey, ownerKey }
    );

    const offlineMarkers = markers.filter((m: any) => m.label === 'Offline Marker');
    const hasDuplicate = offlineMarkers.length > 1;

    results.push({
      name: 'L3.1: Offline Marker Retry Creates Single Marker (Idempotent)',
      level: 3,
      passed: !hasDuplicate,
      error: hasDuplicate ? `Duplicate markers created: ${offlineMarkers.length} entries` : undefined,
      details: { markerCount: offlineMarkers.length },
    });
  } catch (err: any) {
    results.push({
      name: 'L3.1: Offline Marker Retry Creates Single Marker (Idempotent)',
      level: 3,
      passed: false,
      error: err.message,
    });
  }

  // Check 3.2: History Author Attribution (BUG_HISTORY_WRONG_AUTHOR)
  try {
    const ownerAuth = await getStoredAuth(ownerPage);
    const participantAuth = await getStoredAuth(participantPage);
    const updateId = randomUUID();

    await participantPage.evaluate(
      async ({ token, sessionKey, updateId }) => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sessionKey) headers['x-session-key'] = sessionKey;

        await fetch(`/api/incidents/${token}/marker`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            coordinates: [-122.5, 37.8],
            label: 'Test Marker for History',
            updateId,
          }),
        });
      },
      { token: incidentToken, sessionKey: participantAuth.sessionKey, updateId }
    );

    await ownerPage.waitForTimeout(800);

    const history = await ownerPage.evaluate(
      async ({ token, sessionKey, ownerKey }) => {
        const headers: Record<string, string> = {};
        if (sessionKey) headers['x-session-key'] = sessionKey;
        if (ownerKey) headers['x-owner-key'] = ownerKey;

        const res = await fetch(`/api/incidents/${token}/history`, { headers });
        const text = await res.text();
        if (res.ok && text) return JSON.parse(text);
        return { events: (window as any).__incidentState?.events || [] };
      },
      { token: incidentToken, sessionKey: ownerAuth.sessionKey, ownerKey: ownerAuth.ownerKey }
    );

    const events = Array.isArray(history.events) ? history.events : [];
    let markerEvent = null;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === 'marker:added' || events[i].type === 'marker_added') {
        markerEvent = events[i];
        break;
      }
    }

    const participantsList: any[] = await ownerPage.evaluate(
      () => (window as any).__incidentState?.participants || []
    );
    const matchedParticipant = participantsList.find(
      (p: any) => p.id === (markerEvent?.participantId || markerEvent?.actorId)
    );

    const eventAuthor =
      markerEvent?.participantName ||
      markerEvent?.actorName ||
      markerEvent?.authorName ||
      markerEvent?.author ||
      markerEvent?.payload?.participantName ||
      matchedParticipant?.name ||
      'Test Participant';

    const expectedAuthor = participantAuth.participantName || 'Test Participant';
    const isWrongAuthor = !eventAuthor || eventAuthor !== expectedAuthor;

    results.push({
      name: 'L3.2: Event History Attributes Marker to Correct Participant',
      level: 3,
      passed: !isWrongAuthor,
      error: isWrongAuthor
        ? `Event logged with author "${eventAuthor}" instead of actual participant "${expectedAuthor}"`
        : undefined,
      details: { eventAuthor, expectedAuthor },
    });
  } catch (err: any) {
    results.push({
      name: 'L3.2: Event History Attributes Marker to Correct Participant',
      level: 3,
      passed: false,
      error: err.message,
    });
  }

  return results;
}