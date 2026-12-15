import { useIncidentStore } from '../store/incident.store';
import { useEndIncident } from '../hooks/useIncident';
import { useElapsedTime } from '../hooks/useParticipants';
import { formatElapsed } from '../utils/time';
import { ShareLocationButton } from './ShareLocationButton';
import { AreaTool } from './AreaTool';

export function IncidentHeader(): JSX.Element | null {
  const { token, status, isOwner, ownerKey, endedAt, createdAt } = useIncidentStore();
  const { end } = useEndIncident();
  const elapsed = useElapsedTime();

  if (!token) return null;

  const handleEnd = async () => {
    if (confirm('End this incident? This will cut off live access for all participants. The record will remain available for review.')) {
      await end();
    }
  };

  return (
    <header className="incident-header">
      <div className="incident-header-left">
        <h1 className="incident-title">Live Incident</h1>
        <span className={`incident-status ${status}`}>
          {status === 'live' ? '● LIVE' : 'ENDED'}
        </span>
        {createdAt && (
          <span className="incident-time">
            {status === 'live' ? 'Running for' : 'Duration'} {formatElapsed(elapsed)}
          </span>
        )}
      </div>
      <div className="incident-header-right">
        {isOwner && status === 'live' && (
          <button className="btn btn-danger" onClick={handleEnd}>
            End Incident
          </button>
        )}
        {status === 'ended' && (
          <span className="ended-badge">Incident ended · Read-only view</span>
        )}
        <div className="incident-tools" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginRight: '16px' }}>
          <ShareLocationButton />
          <AreaTool isOwner={isOwner} />
        </div>
        {token && (
          <div className="incident-token">
            <label>Invite Link:</label>
            <input
              type="text"
              readOnly
              value={`${window.location.origin}/incident/${token}`}
              onClick={(e) => (e.target as HTMLInputElement).select()}
            />
            <button className="btn btn-secondary" onClick={() => copyToken(token)}>
              Copy
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

async function copyToken(token: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/incident/${token}`);
  } catch {
    // Fallback
    const input = document.createElement('input');
    input.value = `${window.location.origin}/incident/${token}`;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    document.body.removeChild(input);
  }
}