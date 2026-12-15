import { useMemo } from 'react';
import type { IncidentEvent, IncidentMarker, IncidentMessage, IncidentPhoto, MessageAck } from '@cockpit/protocol';

interface EventTimelineProps {
  events: IncidentEvent[];
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  photos: IncidentPhoto[];
  messageAcks: Record<string, MessageAck[]>;
  serverNow: number;
}

export function EventTimeline({
  events,
  markers,
  messages,
  photos,
  messageAcks,
  serverNow,
}: EventTimelineProps): JSX.Element {
  const enrichedEvents = useMemo(() => {
    return events.map((event, index) => {
      let summary = '';
      let details: string | null = null;
      let typeClass = '';

      switch (event.type) {
        case 'joined':
          summary = `${event.participantName} joined the incident`;
          typeClass = 'event-join';
          break;
        case 'left':
          summary = `${event.participantName} left the incident`;
          typeClass = 'event-leave';
          break;
        case 'connected':
          summary = `${event.participantName} connected`;
          typeClass = 'event-connect';
          break;
        case 'disconnected':
          summary = `${event.participantName} disconnected`;
          typeClass = 'event-disconnect';
          break;
        case 'ended':
          summary = `Incident ended by ${event.participantName}`;
          typeClass = 'event-end';
          break;
        case 'location:started':
          summary = `${event.participantName} started sharing location`;
          typeClass = 'event-location';
          break;
        case 'location:updated':
          summary = `${event.participantName} updated location`;
          typeClass = 'event-location';
          break;
        case 'location:stopped':
          summary = `${event.participantName} stopped sharing location`;
          typeClass = 'event-location';
          break;
        case 'area:updated':
          summary = `${event.participantName} updated incident area`;
          typeClass = 'event-area';
          break;
        case 'marker:added': {
          const marker = markers.find(m => m.id === event.markerId);
          summary = `${event.participantName} added marker: ${marker?.label ?? event.markerId}`;
          details = marker ? `Type: ${marker.type}, Coords: [${marker.coordinates[0].toFixed(6)}, ${marker.coordinates[1].toFixed(6)}]` : null;
          typeClass = 'event-marker';
          break;
        }
        case 'marker:removed': {
          const marker = markers.find(m => m.id === event.markerId);
          summary = `${event.participantName} removed marker: ${marker?.label ?? event.markerId}`;
          typeClass = 'event-marker';
          break;
        }
        case 'message:sent': {
          const message = messages.find(m => m.id === event.messageId);
          const recipient = message?.recipient === 'all' ? 'everyone' : message?.recipient;
          summary = `${event.participantName} sent message to ${recipient}: "${message?.text?.slice(0, 50) ?? ''}${message && message.text.length > 50 ? '...' : ''}"`;
          details = message ? `Recipient: ${message.recipient}, ID: ${message.id}` : null;
          typeClass = 'event-message';
          break;
        }
        case 'message:ack': {
          const message = messages.find(m => m.id === event.messageId);
          const ackType = event.ackType === 'seen' ? 'seen' : 'delivered';
          summary = `${event.participantName} ${ackType} message from ${message?.authorName ?? 'unknown'}`;
          typeClass = 'event-ack';
          break;
        }
        case 'photo:added': {
          const photo = photos.find(p => p.id === event.photoId);
          summary = `${event.participantName} shared photo${photo?.label ? `: ${photo.label}` : ''}`;
          details = photo ? `ID: ${photo.id}${photo.latitude && photo.longitude ? ` at [${photo.longitude.toFixed(6)}, ${photo.latitude.toFixed(6)}]` : ''}` : null;
          typeClass = 'event-photo';
          break;
        }
        case 'drone:state': {
          summary = `Drone ${event.droneId} status: ${event.flightStatus}${event.battery !== undefined ? `, battery: ${event.battery}%` : ''}`;
          typeClass = 'event-drone';
          break;
        }
        case 'drone:battery': {
          summary = `Drone ${event.droneId} battery: ${event.battery}%`;
          typeClass = 'event-drone event-battery';
          break;
        }
        case 'drone:telemetry': {
          summary = `Drone ${event.droneId} telemetry update`;
          typeClass = 'event-drone';
          break;
        }
        case 'simulator:event': {
          summary = `Simulator ${event.simulatorEvent}${event.speed !== undefined ? ` (speed: ${event.speed}x)` : ''}`;
          typeClass = 'event-simulator';
          break;
        }
        case 'participant:silent': {
          const ageMs = (event as any).lastUpdateAgeMs ?? 0;
          summary = `${event.participantName} went silent (no updates for ${Math.round(ageMs / 1000)}s)`;
          typeClass = 'event-silent';
          break;
        }
        default:
          summary = `${event.participantName}: ${event.type}`;
          typeClass = 'event-unknown';
      }

      const timeAgo = serverNow - event.timestamp;
      const timeStr = new Date(event.timestamp).toLocaleTimeString();
      const dateStr = new Date(event.timestamp).toLocaleDateString();

      return {
        ...event,
        index,
        summary,
        details,
        typeClass,
        timeStr,
        dateStr,
        timeAgo,
      };
    });
  }, [events, markers, messages, photos, messageAcks, serverNow]);

  if (enrichedEvents.length === 0) {
    return (
      <div className="event-timeline empty" data-testid="event-log">
        <p className="empty-state">No events recorded yet.</p>
      </div>
    );
  }

  return (
    <div className="event-timeline" data-testid="event-log" role="log" aria-live="polite">
      {enrichedEvents.map((event) => (
        <div
          key={event.index}
          className={`event-item ${event.typeClass}`}
          data-testid={`event-item-${event.index}`}
          data-event-type={event.type}
        >
          <div className="event-time">
            <span className="event-date">{event.dateStr}</span>
            <span className="event-time-str">{event.timeStr}</span>
          </div>
          <div className="event-content">
            <div className="event-summary">{event.summary}</div>
            {event.details && <div className="event-details">{event.details}</div>}
          </div>
          <div className="event-meta">
            <span className="event-author">{event.participantName}</span>
            <span className="event-type-badge">{event.type}</span>
          </div>
        </div>
      ))}
    </div>
  );
}