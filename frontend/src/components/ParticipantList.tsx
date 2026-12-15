import { useParticipants, useParticipantCount, useIsOwner, useIncidentStatus, useCurrentParticipant } from '../hooks/useParticipants';
import { formatElapsed, formatTimestamp } from '../utils/time';

export function ParticipantList(): JSX.Element {
  const participants = useParticipants();
  const { total, connected, disconnected, left } = useParticipantCount();
  const isOwner = useIsOwner();
  const status = useIncidentStatus();
  const currentUser = useCurrentParticipant();

  if (participants.length === 0) {
    return (
      <aside className="participant-list">
        <div className="participant-list-header">
          <h3>Participants</h3>
          <span className="participant-count">0</span>
        </div>
        <div className="participant-empty">No participants yet</div>
      </aside>
    );
  }

  // Sort: owner first, then connected, then disconnected, then left
  const sorted = [...participants].sort((a, b) => {
    if (a.role === 'owner' && b.role !== 'owner') return -1;
    if (b.role === 'owner' && a.role !== 'owner') return 1;
    if (a.connected && !b.connected) return -1;
    if (!a.connected && b.connected) return 1;
    if (a.leftAt && !b.leftAt) return 1;
    if (!a.leftAt && b.leftAt) return -1;
    return a.joinedAt - b.joinedAt;
  });

  return (
    <aside className="participant-list">
      <div className="participant-list-header">
        <h3>Participants</h3>
        <div className="participant-summary">
          <span className={`count total`} title="Total">{total}</span>
          <span className={`count connected`} title="Connected">{connected}</span>
          <span className={`count disconnected`} title="Disconnected">{disconnected}</span>
          <span className={`count left`} title="Left">{left}</span>
        </div>
      </div>
      <ul className="participant-items">
        {sorted.map((p) => (
          <ParticipantItem key={p.participantId} participant={p} currentUser={currentUser} isOwner={isOwner} status={status} />
        ))}
      </ul>
    </aside>
  );
}

function ParticipantItem({
  participant,
  currentUser,
  isOwner,
  status,
}: {
  participant: import('@cockpit/protocol').Participant;
  currentUser: import('@cockpit/protocol').Participant | null;
  isOwner: boolean;
  status: 'live' | 'ended' | null;
}): JSX.Element {
  const { participantId, name, role, connected, joinedAt, leftAt, lastConnectedAt, lastDisconnectedAt } = participant;
  const isCurrentUser = currentUser?.participantId === participantId;

  let stateClass = 'state-unknown';
  let stateLabel = 'Unknown';
  let stateTitle = '';

  if (leftAt) {
    stateClass = 'state-left';
    stateLabel = 'Left';
    stateTitle = `Left at ${formatTimestamp(leftAt)}`;
  } else if (connected) {
    stateClass = 'state-live';
    stateLabel = 'Live';
    stateTitle = lastConnectedAt ? `Connected ${formatTimestamp(lastConnectedAt)}` : 'Connected';
  } else {
    stateClass = 'state-disconnected';
    stateLabel = 'Disconnected';
    stateTitle = lastDisconnectedAt ? `Disconnected ${formatTimestamp(lastDisconnectedAt)}` : 'Disconnected';
  }

  const joinedLabel = joinedAt ? `Joined ${formatTimestamp(joinedAt)}` : '';

  return (
    <li className={`participant-item ${role} ${stateClass} ${isCurrentUser ? 'current-user' : ''}`}>
      <div className="participant-avatar">
        {name.charAt(0).toUpperCase()}
      </div>
      <div className="participant-info">
        <div className="participant-name-row">
          <span className="participant-name">{name}</span>
          {role === 'owner' && <span className="role-badge owner">Owner</span>}
          {isCurrentUser && <span className="role-badge you">You</span>}
        </div>
        <div className="participant-meta">
          <span className={stateClass} title={stateTitle}>
            {stateLabel}
          </span>
          {joinedLabel && <span className="joined-at" title={joinedLabel}>{joinedLabel}</span>}
        </div>
      </div>
    </li>
  );
}