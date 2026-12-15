import { useState, useEffect, useCallback } from 'react';
import { useJoinIncident } from '../hooks/useIncident';
import { useIncidentStore } from '../store/incident.store';

export function JoinDialog(): JSX.Element | null {
  const { token, status, participantId } = useIncidentStore();
  const { join } = useJoinIncident();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  // Don't show if already joined or no token or incident ended
  // Early return AFTER all hooks to preserve hook call order
  const shouldShow = token && !participantId && status !== 'ended';

  useEffect(() => {
    if (!shouldShow) return;
    const input = document.querySelector('#join-name-input') as HTMLInputElement;
    input?.focus();
  }, [shouldShow]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('Please enter your name');
      return;
    }

    setJoining(true);
    try {
      const result = await join(name.trim());
      if (!result) {
        setError('Failed to join. Please try again.');
      }
    } catch {
      setError('Failed to join. Please try again.');
    } finally {
      setJoining(false);
    }
  };

  if (!shouldShow) return null;

  return (
    <div className="join-dialog-overlay" role="dialog" aria-modal="true" aria-labelledby="join-dialog-title">
      <div className="join-dialog">
        <h2 id="join-dialog-title">Join Incident</h2>
        <p className="join-dialog-subtitle">Enter your name to join this live incident</p>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="join-name-input">Your Name</label>
            <input
              id="join-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Fire Chief Smith"
              maxLength={50}
              disabled={joining}
              autoComplete="off"
              autoFocus
            />
          </div>
          {error && <div className="join-error" role="alert">{error}</div>}
          <button type="submit" className="btn btn-primary" disabled={joining || !name.trim()}>
            {joining ? 'Joining...' : 'Join Incident'}
          </button>
        </form>
      </div>
    </div>
  );
}