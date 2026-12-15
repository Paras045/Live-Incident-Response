import { useState, useEffect, useCallback, useRef } from 'react';
import { useIncidentStore } from '../store/incident.store';
import { updateLocation } from '../api/client';
import { config } from '../config';
import { computeParticipantFreshness, type FreshnessState } from '@cockpit/protocol';

export function ShareLocationButton(): JSX.Element | null {
  const { token, participantId, sessionKey, setLocationSharing, locationUpdateIntervalMs } = useIncidentStore();
  const [sharing, setSharing] = useState(false);
  const [freshness, setFreshness] = useState<FreshnessState>('Unavailable');
  const [error, setError] = useState('');
  const [lastCoords, setLastCoords] = useState<{ lat: number; lon: number } | null>(null);
  const intervalRef = useRef<number | null>(null);
  const updateIdRef = useRef<string>('');

  // Current user's participant to read location state
  const myParticipant = useIncidentStore.getState().participants.find(p => p.participantId === participantId);

  // Initialize sharing state from participant
  useEffect(() => {
    if (myParticipant) {
      setSharing(myParticipant.locationSharing ?? false);
      if (myParticipant.latitude && myParticipant.longitude) {
        setLastCoords({ lat: myParticipant.latitude, lon: myParticipant.longitude });
      }
    }
  }, [myParticipant]);

  // Freshness computation (uses server timestamp from participant)
  useEffect(() => {
    if (!myParticipant?.locationTimestamp) {
      setFreshness('Unavailable');
      return;
    }
    const update = () => {
      const now = Date.now();
      setFreshness(computeParticipantFreshness(myParticipant.locationTimestamp, now));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [myParticipant?.locationTimestamp]);

  const generateUpdateId = () => {
    updateIdRef.current = crypto.randomUUID();
    return updateIdRef.current;
  };

  const sendLocation = useCallback(async (position: GeolocationPosition) => {
    if (!token || !participantId || !sessionKey) return;
    const { latitude, longitude, accuracy } = position.coords;
    const updateId = generateUpdateId();
    try {
      await updateLocation(token, latitude, longitude, accuracy ?? 0, updateId, sessionKey);
      setLastCoords({ lat: latitude, lon: longitude });
      setError('');
    } catch (err: any) {
      setError(err?.message ?? 'Failed to update location');
    }
  }, [token, participantId, sessionKey]);

  const startSharing = useCallback(async () => {
    if (!navigator.geolocation) {
      setError('Geolocation not supported');
      return;
    }
    setSharing(true);
    setLocationSharing(participantId!, true);
    setError('');

    // Initial location
    navigator.geolocation.getCurrentPosition(
      sendLocation,
      (err) => setError(`Location error: ${err.message}`),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    // Interval updates
    const intervalMs = locationUpdateIntervalMs ?? 10000;
    intervalRef.current = window.setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        sendLocation,
        (err) => console.warn('Location update failed:', err.message),
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
      );
    }, intervalMs);
  }, [participantId, locationUpdateIntervalMs, sendLocation, setLocationSharing]);

  const stopSharing = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setSharing(false);
    setLocationSharing(participantId!, false);
    setLastCoords(null);
  }, [participantId, setLocationSharing]);

  const toggleSharing = () => {
    if (sharing) stopSharing();
    else startSharing();
  };

  if (!token || !participantId) return null;

  const freshnessColors: Record<FreshnessState, string> = {
    Live: '#4ade80',
    Delayed: '#facc15',
    Stale: '#fb923c',
    Disconnected: '#f87171',
    Unavailable: '#6b7280',
  };

  return (
    <div className="share-location-button" role="group" aria-label="Location sharing">
      <button
        type="button"
        className={`btn ${sharing ? 'btn-danger' : 'btn-primary'}`}
        onClick={toggleSharing}
        aria-pressed={sharing}
        title={sharing ? 'Stop sharing location' : 'Share my location'}
      >
        {sharing ? '📍 Stop Sharing' : '📍 Share Location'}
      </button>
      {sharing && lastCoords && (
        <span className="location-coords" style={{ fontSize: '11px', color: 'var(--text-2)', marginLeft: '8px' }}>
          {lastCoords.lat.toFixed(5)}, {lastCoords.lon.toFixed(5)}
        </span>
      )}
      <span
        className="freshness-badge"
        style={{
          display: 'inline-block',
          width: '10px',
          height: '10px',
          borderRadius: '50%',
          backgroundColor: freshnessColors[freshness],
          marginLeft: '8px',
          verticalAlign: 'middle',
          border: '2px solid var(--bg)',
        }}
        title={freshness}
        aria-label={`Location freshness: ${freshness}`}
      />
      {error && <div className="share-location-error" role="alert" style={{ color: 'var(--error)', fontSize: '12px', marginTop: '4px' }}>{error}</div>}
    </div>
  );
}