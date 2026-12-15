import { useMemo } from 'react';
import { useIncidentStore } from '../store/incident.store';
import type { Participant } from '@cockpit/protocol';

export function useParticipants(): Participant[] {
  return useIncidentStore((state) => state.participants);
}

export function useCurrentParticipant(): Participant | null {
  const { participantId, participants } = useIncidentStore();
  if (!participantId) return null;
  return participants.find((p) => p.participantId === participantId) ?? null;
}

export function useParticipantById(participantId: string): Participant | null {
  const { participants } = useIncidentStore();
  return useMemo(() => participants.find((p) => p.participantId === participantId) ?? null, [participants, participantId]);
}

export function useOwner(): Participant | null {
  const { ownerId, participants } = useIncidentStore();
  if (!ownerId) return null;
  return useMemo(() => participants.find((p) => p.participantId === ownerId) ?? null, [participants, ownerId]);
}

export function useConnectedParticipants(): Participant[] {
  const { participants } = useIncidentStore();
  return useMemo(() => participants.filter((p) => p.connected), [participants]);
}

export function useDisconnectedParticipants(): Participant[] {
  const { participants } = useIncidentStore();
  return useMemo(() => participants.filter((p) => !p.connected && !p.leftAt), [participants]);
}

export function useLeftParticipants(): Participant[] {
  const { participants } = useIncidentStore();
  return useMemo(() => participants.filter((p) => p.leftAt), [participants]);
}

export function useParticipantCount(): { total: number; connected: number; disconnected: number; left: number } {
  const { participants } = useIncidentStore();
  return useMemo(() => {
    const total = participants.length;
    const connected = participants.filter((p) => p.connected).length;
    const left = participants.filter((p) => p.leftAt).length;
    const disconnected = total - connected - left;
    return { total, connected, disconnected, left };
  }, [participants]);
}

export function useIncidentEvents() {
  const { events } = useIncidentStore();
  return events;
}

export function useIsOwner(): boolean {
  return useIncidentStore((state) => state.isOwner);
}

export function useIncidentStatus(): 'live' | 'ended' | null {
  return useIncidentStore((state) => state.status);
}

export function useElapsedTime(): number {
  const { createdAt, endedAt, status } = useIncidentStore();
  if (!createdAt) return 0;
  const end = status === 'ended' && endedAt ? endedAt : Date.now();
  return end - createdAt;
}