import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { startIncident, getIncident, apiFetch } from '../api/client';
import { useIncidentSocket } from '../hooks/useIncident';
import { useDeviceSubscriptions } from '../hooks/useDeviceSubscriptions';
import { socketClient } from '../socket/socket-client';
import { config } from '../config';
import { IncidentHeader } from '../components/IncidentHeader';
import { ParticipantList } from '../components/ParticipantList';
import { DronePanel } from '../components/DronePanel';
import { JoinDialog } from '../components/JoinDialog';
import { CesiumMap } from '../components/CesiumMap';
import { MarkerTool } from '../components/MarkerTool';
import { ChatPanel } from '../components/ChatPanel';
import { PhotoTool } from '../components/PhotoTool';

export function IncidentPage(): JSX.Element {
  const { token } = useParams<{ token?: string }>();
  const navigate = useNavigate();
  const { token: currentToken, participantId, setIncident, setCurrentUser, reset, status, setToken, setLocationUpdateInterval, ownerKey } = useIncidentStore();
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [ownerName, setOwnerName] = useState('');

  // Parse URL query param for location update interval override
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const locInterval = params.get('locInterval');
    if (locInterval) {
      const intervalMs = parseInt(locInterval, 10);
      if (!isNaN(intervalMs) && intervalMs > 0) {
        setLocationUpdateInterval(intervalMs);
        console.log(`[IncidentPage] Override locationUpdateInterval from URL: ${intervalMs}ms`);
      }
    }
  }, [setLocationUpdateInterval]);

  // Connect to socket if we have a token
  const { sessionKey: storeSessionKey, ownerKey: storeOwnerKey, participantId: storeParticipantId } = useIncidentStore();
  console.log('[IncidentPage] token:', token, 'sessionKey:', storeSessionKey, 'ownerKey:', storeOwnerKey, 'participantId:', storeParticipantId);
  useIncidentSocket();

  // Connect to telemetry socket for drones/docks (like Cockpit page)
  const devices = useTelemetryStore((s) => s.devices);
  const setDevices = useTelemetryStore((s) => s.setDevices);
  useEffect(() => {
    if (!token) return;
    useTelemetryStore.getState().setServerNow(Date.now());
    const tickTimer = setInterval(() => {
      useTelemetryStore.getState().setServerNow(Date.now());
    }, 1000);
    socketClient.connect(config.apiUrl, config.orgId);
    const unsubscribe = socketClient.subscribe('devices', (payload) => {
      if (Array.isArray(payload)) setDevices(payload as import('@cockpit/protocol').DeviceInfo[]);
    });
    apiFetch<{ devices: import('@cockpit/protocol').DeviceInfo[] }>('/api/devices')
      .then((res) => {
        if (useTelemetryStore.getState().devices.length === 0) setDevices(res.devices);
      })
      .catch(() => undefined);
    return () => {
      clearInterval(tickTimer);
      unsubscribe();
      socketClient.disconnect();
    };
  }, [token, setDevices]);
  useDeviceSubscriptions(devices, config.orgId);

  // Load incident data on mount or token change
  useEffect(() => {
    const loadIncident = async () => {
      if (!token) {
        // No token - show start incident form
        reset();
        setLoading(false);
        return;
      }

      // Set token in store immediately so JoinDialog can render
      // (setIncident will overwrite with full data on success)
      if (currentToken !== token) {
        setToken(token);
      }

      setLoading(true);
      // Use store values (already loaded from localStorage via store initialization)
      const { sessionKey, ownerKey: storeOwnerKey, participantId: storedParticipantId } = useIncidentStore.getState();
      try {
        let incident: import('../api/client').GetIncidentResponse;

        // Try to load with auth first
        try {
          incident = await getIncident(token, sessionKey || undefined, storeOwnerKey || undefined);
        } catch (authError) {
          const message = authError instanceof Error ? authError.message : '';
          // If UNAUTHORIZED, try public endpoint - this handles first-time participants
          if (message.includes('UNAUTHORIZED') || message.includes('401') || message.includes('Unauthorized')) {
            console.log('[IncidentPage] Unauthorized, trying public endpoint for token:', token);
            const publicRes = await fetch(`${config.apiUrl}/api/incidents/${token}/public`);
            if (publicRes.ok) {
              const publicIncident = await publicRes.json() as { token: string; status: string; ownerId: string; createdAt: number };
              // Store only public info - will show join dialog for participants
              setIncident({
                token: publicIncident.token,
                status: publicIncident.status as 'live' | 'ended',
                ownerId: publicIncident.ownerId,
                participants: [],
                events: [],
                createdAt: publicIncident.createdAt,
              });
              // Clear any invalid stored credentials - user needs to join
              // Do NOT call reset() as it clears the token we just set!
              localStorage.removeItem('flytbase_incident_sessionKey');
              localStorage.removeItem('flytbase_incident_participantId');
              // Return to skip the rest of the try block and let finally set loading=false
              return;
            }
          }
          throw authError;
        }

        setIncident(incident);

        // If we had a participantId stored, restore current user
        if (storedParticipantId) {
          const participant = incident.participants.find((p) => p.participantId === storedParticipantId);
          if (participant) {
            setCurrentUser({
              participantId: participant.participantId,
              sessionKey: participant.sessionKey,
              ownerKey: storeOwnerKey || undefined,
            });
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load incident';
        // Check for specific error codes
        const { ownerKey: storeOwnerKey, setStatus } = useIncidentStore.getState();
        if (message.includes('UNAUTHORIZED') || message.includes('401') || message.includes('Unauthorized')) {
          // Clear invalid storage - will show join dialog
          localStorage.removeItem('flytbase_incident_sessionKey');
          localStorage.removeItem('flytbase_incident_participantId');
          localStorage.removeItem('flytbase_incident_ownerKey');
        } else if (message.includes('GONE') || message.includes('410') || message.includes('Gone')) {
          // Incident ended - set status to ended so ended page shows
          // Clear participant storage but keep ownerKey if present
          localStorage.removeItem('flytbase_incident_sessionKey');
          localStorage.removeItem('flytbase_incident_participantId');
          if (!storeOwnerKey) {
            localStorage.removeItem('flytbase_incident_ownerKey');
          }
          setStatus('ended', Date.now());
        }
        console.error('Failed to load incident:', message);
      } finally {
        setLoading(false);
      }
    };

    loadIncident();
  }, [token, currentToken, setIncident, setCurrentUser, reset, setToken]);

  // Handle start incident form submit
  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setStartError('');

    if (!ownerName.trim()) {
      setStartError('Please enter your name');
      return;
    }

    setStarting(true);
    try {
      const response = await startIncident(ownerName.trim());
      // Store owner key and participant info
      localStorage.setItem('flytbase_incident_ownerKey', response.ownerKey);
      localStorage.setItem('flytbase_incident_participantId', response.participantId);
      localStorage.setItem('flytbase_incident_sessionKey', response.sessionKey);

      setCurrentUser({
        participantId: response.participantId,
        sessionKey: response.sessionKey,
        ownerKey: response.ownerKey,
      });

      // Navigate to the incident URL
      navigate(`/incident/${response.token}`, { replace: true });
    } catch (error) {
      setStartError(error instanceof Error ? error.message : 'Failed to start incident');
    } finally {
      setStarting(false);
    }
  };

  if (loading) {
    return (
      <div className="incident-page loading">
        <div className="loading-spinner" />
        <p>Loading...</p>
      </div>
    );
  }

  // No token - show start incident form
  if (!token) {
    return (
      <div className="incident-page start-page">
        <div className="start-card">
          <h1>Start New Incident</h1>
          <p>Create a new live incident and get a secure invite link to share with participants.</p>
          <form onSubmit={handleStart}>
            <div className="form-group">
              <label htmlFor="owner-name">Your Name</label>
              <input
                id="owner-name"
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g., Incident Commander"
                maxLength={50}
                autoFocus
                required
              />
            </div>
            {startError && <div className="error" role="alert">{startError}</div>}
            <button type="submit" className="btn btn-primary" disabled={starting}>
              {starting ? 'Starting...' : 'Start Incident'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Has token but not joined yet - show join dialog (handled by JoinDialog component)
  // If incident ended and user has ownerKey, navigate to ReviewPage
  if (status === 'ended' && !participantId) {
    if (ownerKey) {
      navigate(`/incident/${token}/review`, { replace: true });
      return <></>;
    }
    return (
      <div className="incident-page ended-page">
        <IncidentHeader />
        <main className="incident-main">
          <div className="ended-notice">
            <h2>Incident Ended</h2>
            <p>This incident has been closed. Live access is no longer available.</p>
            <p>If you are the incident owner, you can view the full record by signing in with your owner key.</p>
          </div>
        </main>
      </div>
    );
  }

  // Has token and joined (or trying to join) - show incident view
  return (
    <div className="incident-page">
      <IncidentHeader />
      <div className="incident-content">
        <CesiumMap />
        <aside className="incident-sidebar">
          <ParticipantList />
          <DronePanel />
          <MarkerTool participantId={participantId} />
          <ChatPanel participantId={participantId} />
          <PhotoTool participantId={participantId} />
        </aside>
      </div>
      <JoinDialog />
    </div>
  );
}