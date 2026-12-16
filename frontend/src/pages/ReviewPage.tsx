import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useIncidentStore } from '../store/incident.store';
import { getIncidentHistory } from '../api/client';
import { EventTimeline } from '../components/EventTimeline';
import { formatElapsed } from '../utils/time';
import type { IncidentArea } from '../store/incident.store';

export function ReviewPage(): JSX.Element {
  const { token } = useParams<{ token?: string }>();
  const navigate = useNavigate();
  const {
    ownerKey,
    participantId,
    reviewMode,
    setHistoryData,
    setReviewMode,
    reset,
    setToken,
  } = useIncidentStore();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<{
    participants: import('@cockpit/protocol').Participant[];
    events: import('@cockpit/protocol').IncidentEvent[];
    markers: import('@cockpit/protocol').IncidentMarker[];
    messages: import('@cockpit/protocol').IncidentMessage[];
    photos: import('@cockpit/protocol').IncidentPhoto[];
    messageAcks: Record<string, import('@cockpit/protocol').MessageAck[]>;
    incidentArea: IncidentArea | null;
    createdAt: number;
    endedAt?: number;
    serverNow: number;
  } | null>(null);

  // Expose events and reviewMode on window for testing
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__incidentState = {
        ...(window as any).__incidentState,
        events: history?.events ?? [],
        reviewMode: true,
      };
    }
    return () => {
      if (typeof window !== 'undefined') {
        (window as any).__incidentState = {
          ...(window as any).__incidentState,
          reviewMode: false,
        };
      }
    };
  }, [history]);

  // Load history on mount
  useEffect(() => {
    if (!token) {
      navigate('/incident');
      return;
    }

    const loadHistory = async () => {
      if (!ownerKey) {
        setError('Owner key required to view incident history');
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const data = await getIncidentHistory(token, ownerKey);
        setHistory(data);
        setHistoryData({
          participants: data.participants,
          events: data.events,
          markers: data.markers,
          messages: data.messages,
          photos: data.photos,
          messageAcks: data.messageAcks,
          incidentArea: data.incidentArea,
          createdAt: data.createdAt,
          endedAt: data.endedAt,
          serverNow: data.serverNow,
        });
        setReviewMode(true);
        setToken(token);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load history');
      } finally {
        setLoading(false);
      }
    };

    loadHistory();
  }, [token, ownerKey, navigate, setHistoryData, setReviewMode, setToken]);

  if (loading) {
    return (
      <div className="review-page loading">
        <div className="loading-spinner" />
        <p>Loading incident history...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="review-page error">
        <div className="review-header">
          <h1>Incident Review</h1>
        </div>
        <main className="review-main">
          <div className="error-card" role="alert">
            <h2>Unable to Load History</h2>
            <p>{error}</p>
            <button className="btn btn-primary" onClick={() => navigate('/incident')}>
              Back to Incidents
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!history) {
    return <></>;
  }

  const { participants, events, markers, messages, photos, endedAt, createdAt, serverNow } = history;
  const duration = endedAt ? endedAt - createdAt : serverNow - createdAt;

  // Compute participant stats
  const participantStats = participants.map(p => ({
    ...p,
    duration: (p.leftAt ?? endedAt ?? serverNow) - p.joinedAt,
    connectedCount: 0, // Could compute from events
  }));

  return (
    <div className="review-page" data-testid="review-page">
      <header className="review-header" data-testid="review-header">
        <div className="review-title">
          <h1>Incident Review</h1>
          <span className="review-mode-badge" data-testid="review-mode-banner">READ-ONLY REVIEW MODE</span>
        </div>
        <div className="review-meta">
          <div className="meta-item">
            <span className="meta-label">Token</span>
            <span className="meta-value token">{token?.slice(0, 12)}...</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Started</span>
            <span className="meta-value">{new Date(createdAt).toLocaleString()}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Ended</span>
            <span className="meta-value">{endedAt ? new Date(endedAt).toLocaleString() : 'N/A'}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Duration</span>
            <span className="meta-value">{formatElapsed(duration)}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Participants</span>
            <span className="meta-value">{participants.length}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Events</span>
            <span className="meta-value">{events.length}</span>
          </div>
        </div>
      </header>

      <main className="review-main">
        <div className="review-grid">
          {/* Timeline Panel */}
          <section className="review-panel timeline-panel" aria-labelledby="timeline-heading">
            <h2 id="timeline-heading">Event Timeline</h2>
            <EventTimeline
              events={events}
              markers={markers}
              messages={messages}
              photos={photos}
              messageAcks={history.messageAcks}
              serverNow={serverNow}
            />
          </section>

          {/* Participants Panel */}
          <section className="review-panel participants-panel" aria-labelledby="participants-heading" data-testid="review-participants">
            <h2 id="participants-heading">Participants ({participants.length})</h2>
            <div className="participants-list">
              {participantStats.map((p) => (
                <div key={p.participantId} className="participant-row" data-testid={`participant-${p.participantId}`}>
                  <div className="participant-info">
                    <span className="participant-name">
                      {p.name}
                      {p.role === 'owner' && <span className="role-badge">OWNER</span>}
                    </span>
                    <span className="participant-role">{p.role}</span>
                  </div>
                  <div className="participant-times">
                    <span className="join-time">Joined: {new Date(p.joinedAt).toLocaleTimeString()}</span>
                    {p.leftAt && <span className="leave-time">Left: {new Date(p.leftAt).toLocaleTimeString()}</span>}
                  </div>
                  <div className="participant-duration">
                    {formatElapsed(p.duration)}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Markers & Photos Panel */}
          <section className="review-panel markers-photos-panel" aria-labelledby="markers-heading" data-testid="review-markers-photos">
            <h2 id="markers-heading">Markers &amp; Photos</h2>

            <div className="section-block">
              <h3>Markers ({markers.length})</h3>
              {markers.length === 0 ? (
                <p className="empty-state">No markers</p>
              ) : (
                <ul className="marker-list">
                  {markers.map((m) => (
                    <li key={m.id} className="marker-item" data-testid={`review-marker-${m.id}`}>
                      <span className="marker-label">{m.label}</span>
                      <span className="marker-author">by {m.authorName}</span>
                      <span className="marker-coords">[{m.coordinates[0].toFixed(6)}, {m.coordinates[1].toFixed(6)}]</span>
                      <span className="marker-time">{new Date(m.createdAt).toLocaleTimeString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="section-block">
              <h3>Photos ({photos.length})</h3>
              {photos.length === 0 ? (
                <p className="empty-state">No photos</p>
              ) : (
                <div className="photo-grid">
                  {photos.map((p) => (
                    <div key={p.id} className="photo-item" data-testid={`review-photo-${p.id}`}>
                      <img src={p.thumbnailUrl} alt={p.label ?? `Photo ${p.id.slice(0, 8)}`} />
                      <div className="photo-info">
                        {p.label && <span className="photo-label">{p.label}</span>}
                        <span className="photo-author">by {p.authorName}</span>
                        <span className="photo-time">{new Date(p.createdAt).toLocaleTimeString()}</span>
                        {p.latitude && p.longitude && (
                          <span className="photo-coords">[{p.longitude.toFixed(6)}, {p.latitude.toFixed(6)}]</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Messages Panel */}
          <section className="review-panel messages-panel" aria-labelledby="messages-heading" data-testid="review-messages">
            <h2 id="messages-heading">Messages ({messages.length})</h2>
            {messages.length === 0 ? (
              <p className="empty-state">No messages</p>
            ) : (
              <div className="messages-list">
                {messages.map((m) => (
                  <div key={m.id} className="message-item" data-testid={`review-message-${m.id}`}>
                    <div className="message-header">
                      <span className="message-author">{m.authorName}</span>
                      <span className="message-recipient">→ {m.recipient === 'all' ? 'Everyone' : m.recipient}</span>
                      <span className="message-time">{new Date(m.createdAt).toLocaleTimeString()}</span>
                    </div>
                    <div className="message-text">{m.text}</div>
                    <div className="message-acks">
                      {history.messageAcks[m.id]?.map((ack) => (
                        <span key={`${ack.participantId}-${ack.type}`} className={`ack-badge ack-${ack.type}`}>
                          {ack.participantName}: {ack.type}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="review-footer">
        <button className="btn btn-secondary" onClick={() => navigate('/incident')}>
          Back to Incidents
        </button>
      </footer>
    </div>
  );
}