import { useState, useCallback, useEffect, useRef } from 'react';
import { useIncidentStore } from '../store/incident.store';
import { sendMessage as apiSendMessage, ackMessage as apiAckMessage } from '../api/client';
import { computeFreshness, type FreshnessState } from '@cockpit/protocol';
import { FEATURE4_TESTIDS } from '../testids';
import { useOfflineQueue } from '../hooks/useOfflineQueue';

interface ChatPanelProps {
  participantId: string | null;
}

export function ChatPanel({ participantId }: ChatPanelProps): JSX.Element | null {
  if (!participantId) return null;

  const { token, sessionKey, participants, messages, messageAcks, addMessage, addMessageAck } = useIncidentStore();
  const { isOnline, enqueue, processQueue } = useOfflineQueue();
  const [activeTab, setActiveTab] = useState<'all' | string>('all');
  const [inputText, setInputText] = useState('');
  const [error, setError] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const dmTabsRef = useRef<Record<string, { unread: number }>>({});

  // Auto-scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, activeTab, scrollToBottom]);

  // Get messages for current tab
  const getMessagesForTab = useCallback((tab: 'all' | string) => {
    if (tab === 'all') {
      return messages.filter(m => m.recipient === 'all');
    }
    return messages.filter(m =>
      (m.recipient === tab && m.authorId === participantId) ||
      (m.authorId === tab && m.recipient === participantId)
    );
  }, [messages, participantId]);

  // Get unread count for DM tabs
  const getUnreadCount = useCallback((otherParticipantId: string) => {
    const dms = messages.filter(m =>
      (m.authorId === otherParticipantId && m.recipient === participantId) ||
      (m.authorId === participantId && m.recipient === otherParticipantId)
    );
    let unread = 0;
    for (const m of dms) {
      const acks = messageAcks[m.id] ?? [];
      const delivered = acks.some(a => a.type === 'delivered' && a.participantId === participantId);
      if (!delivered) unread++;
    }
    return unread;
  }, [messages, messageAcks, participantId]);

  // Get delivery status for a message
  const getDeliveryStatus = useCallback((message: { id: string; recipient: string }) => {
    const acks = messageAcks[message.id] ?? [];
    if (message.recipient === 'all') {
      const deliveredCount = acks.filter(a => a.type === 'delivered').length;
      const connectedCount = participants.filter(p => p.connected && p.participantId !== participantId).length;
      return `delivered to ${deliveredCount}/${connectedCount}`;
    } else {
      const delivered = acks.some(a => a.type === 'delivered' && a.participantId === message.recipient);
      const seen = acks.some(a => a.type === 'seen' && a.participantId === message.recipient);
      if (seen) return 'seen';
      if (delivered) return 'delivered';
      return 'sent';
    }
  }, [messageAcks, participants, participantId]);

  // Send message
  const handleSend = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !sessionKey || !inputText.trim()) return;
    if (inputText.length > 280) {
      setError('Message max 280 characters');
      return;
    }

    const text = inputText.trim();
    const recipient = activeTab === 'all' ? 'all' : activeTab;
    const updateId = crypto.randomUUID();

    const trySend = async () => {
      if (isOnline && token && sessionKey) {
        await apiSendMessage(token, text, recipient, updateId, sessionKey);
      } else {
        // Queue for later
        enqueue({
          type: 'message',
          payload: { text, recipient },
          updateId,
        });
      }
    };

    try {
      await trySend();
      setInputText('');
      setError('');
    } catch (err: any) {
      setError(err?.message ?? 'Failed to send message');
    }
  }, [token, sessionKey, inputText, activeTab, participantId, isOnline, enqueue]);

  // Auto-ack delivered when message received (for DMs and 'all' messages)
  useEffect(() => {
    const state = useIncidentStore.getState();
    const lastMsg = state.messages[state.messages.length - 1];
    if (!lastMsg) return;

    // Check if this is a new message we haven't acked
    const acks = messageAcks[lastMsg.id] ?? [];
    const alreadyDelivered = acks.some(a => a.type === 'delivered' && a.participantId === participantId);

    if (!alreadyDelivered) {
      // Auto-ack delivered for messages we received
      const isRecipient = lastMsg.recipient === 'all' || lastMsg.recipient === participantId;
      const isNotAuthor = lastMsg.authorId !== participantId;

      if (isRecipient && isNotAuthor) {
        const updateId = crypto.randomUUID();
        apiAckMessage(token || '', lastMsg.id, 'delivered', updateId, sessionKey || '').catch(console.error);
      }
    }
  }, [messages.length, messageAcks, participantId, token, sessionKey]);

  // Auto-ack seen when DM tab is active
  useEffect(() => {
    if (activeTab !== 'all') {
      const dms = messages.filter(m =>
        (m.authorId === activeTab && m.recipient === participantId) ||
        (m.authorId === participantId && m.recipient === activeTab)
      );
      for (const m of dms) {
        const acks = messageAcks[m.id] ?? [];
        const alreadySeen = acks.some(a => a.type === 'seen' && a.participantId === participantId);
        if (!alreadySeen && m.authorId !== participantId) {
          const updateId = crypto.randomUUID();
          apiAckMessage(token || '', m.id, 'seen', updateId, sessionKey || '').catch(console.error);
        }
      }
    }
  }, [activeTab, messages, messageAcks, participantId, token, sessionKey]);

  // Process offline queue when online
  useEffect(() => {
    const process = async () => {
      await processQueue(async (action) => {
        if (action.type === 'message' && token && sessionKey) {
          await apiSendMessage(token, action.payload.text, action.payload.recipient, action.updateId, sessionKey);
        }
      });
    };

    if (isOnline) {
      process();
    }
  }, [isOnline, processQueue, token, sessionKey]);

  // Participant tabs (for DMs)
  const otherParticipants = participants.filter(p => p.participantId !== participantId);

  // Freshness colors
  const freshnessColors: Record<FreshnessState, string> = {
    Live: '#4ade80',
    Delayed: '#facc15',
    Stale: '#fb923c',
    Disconnected: '#f87171',
    Unavailable: '#6b7280',
  };

  const tabMessages = getMessagesForTab(activeTab);

  return (
    <div className="chat-panel" data-testid={FEATURE4_TESTIDS.chatPanel} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '300px', background: 'var(--bg-level-1)', borderRadius: '8px', border: '1px solid var(--outline-primary)', overflow: 'hidden' }}>
      {/* Tabs */}
      <div style={{ display: 'flex', gap: '2px', padding: '4px', background: 'var(--bg)', borderBottom: '1px solid var(--outline-primary)', overflowX: 'auto' }}>
        <button
          type="button"
          className={`btn ${activeTab === 'all' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setActiveTab('all')}
          style={{ fontSize: '11px', padding: '4px 10px', whiteSpace: 'nowrap' }}
          data-testid={FEATURE4_TESTIDS.chatTabAll}
        >
          📢 All
        </button>
        {otherParticipants.map((p) => {
          const unread = getUnreadCount(p.participantId);
          return (
            <button
              key={p.participantId}
              type="button"
              className={`btn ${activeTab === p.participantId ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab(p.participantId)}
              style={{ fontSize: '11px', padding: '4px 10px', whiteSpace: 'nowrap' }}
              data-testid={FEATURE4_TESTIDS.chatTab(p.participantId)}
            >
              {p.name} {unread > 0 && <span style={{ background: 'var(--error)', color: 'white', borderRadius: '8px', padding: '0 4px', fontSize: '9px', marginLeft: '4px' }}>{unread}</span>}
            </button>
          );
        })}
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {tabMessages.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-3)', fontSize: '12px' }}>
            {activeTab === 'all' ? 'No messages yet. Start the conversation!' : `No messages with ${participants.find(p => p.participantId === activeTab)?.name ?? 'this person'}`}
          </div>
        ) : (
          tabMessages.map((message, index) => {
            const isOwn = message.authorId === participantId;
            const author = participants.find(p => p.participantId === message.authorId);
            const now = Date.now();
            const freshness = computeFreshness(message.createdAt, now);
            const freshnessColor = freshnessColors[freshness];
            const status = getDeliveryStatus(message);

            return (
              <div
                key={message.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isOwn ? 'flex-end' : 'flex-start',
                  gap: '2px',
                  maxWidth: '85%',
                  alignSelf: isOwn ? 'flex-end' : 'flex-start',
                  animation: index === tabMessages.length - 1 ? 'fadeIn 0.3s ease-out' : 'none',
                }}
                data-testid={FEATURE4_TESTIDS.chatMessage(message.id)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {!isOwn && (
                    <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text)' }} data-testid={FEATURE4_TESTIDS.chatMessageAuthor(message.id)}>
                      {author?.name ?? 'Unknown'}
                    </span>
                  )}
                  <span style={{ fontSize: '10px', color: 'var(--text-3)' }} data-testid={FEATURE4_TESTIDS.chatMessageTime(message.id)}>
                    {new Date(message.createdAt).toLocaleTimeString()}
                  </span>
                  <span
                    style={{
                      width: '7px', height: '7px', borderRadius: '50%',
                      backgroundColor: freshnessColor,
                      marginLeft: isOwn ? 'auto' : 0,
                    }}
                    title={freshness}
                  />
                </div>
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: isOwn ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                    background: isOwn ? 'var(--accent)' : 'var(--bg)',
                    color: isOwn ? 'var(--accent-contrast)' : 'var(--text)',
                    fontSize: '13px',
                    lineHeight: '1.4',
                    wordWrap: 'break-word',
                  }}
                  data-testid={FEATURE4_TESTIDS.chatMessageText(message.id)}
                >
                  {message.text}
                </div>
                <div
                  style={{
                    fontSize: '10px',
                    color: 'var(--text-3)',
                    marginTop: '2px',
                    padding: isOwn ? '0 4px' : '0',
                    alignSelf: isOwn ? 'flex-end' : 'flex-start',
                  }}
                  data-testid={FEATURE4_TESTIDS.chatMessageStatus(message.id)}
                >
                  {status}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <form onSubmit={handleSend} style={{ padding: '8px', borderTop: '1px solid var(--outline-primary)', background: 'var(--bg)' }}>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={activeTab === 'all' ? 'Message everyone...' : `Message ${participants.find(p => p.participantId === activeTab)?.name ?? '...'}`}
            maxLength={280}
            style={{
              flex: 1,
              fontSize: '13px',
              padding: '8px 12px',
              borderRadius: '20px',
              border: '1px solid var(--outline-primary)',
              background: 'var(--bg-level-2)',
              color: 'var(--text)',
              outline: 'none',
            }}
            data-testid={FEATURE4_TESTIDS.chatInput}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!inputText.trim() || !token || !sessionKey}
            style={{ padding: '8px 16px', borderRadius: '20px', fontSize: '12px' }}
            data-testid={FEATURE4_TESTIDS.chatSendBtn}
          >
            Send
          </button>
        </div>
        {error && <div style={{ color: 'var(--error)', fontSize: '11px', marginTop: '4px' }}>{error}</div>}
      </form>
    </div>
  );
}