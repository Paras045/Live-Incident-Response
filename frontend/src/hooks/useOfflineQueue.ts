import { useCallback, useRef, useEffect, useState } from 'react';
import { isBugActiveSync } from './useBugFlags';

interface QueuedAction {
  id: string;
  type: 'marker' | 'message' | 'photo';
  payload: any;
  updateId: string;
  timestamp: number;
  retries: number;
}

const STORAGE_KEY = 'flytbase_offline_queue';
const MAX_RETRIES = 5;
const RETRY_DELAYS = [1000, 2000, 5000, 10000, 30000]; // ms

export function useOfflineQueue() {
  const [queue, setQueue] = useState<QueuedAction[]>([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const processingRef = useRef(false);
  const onlineCallbackRef = useRef<(() => void) | null>(null);

  // Load queue from localStorage on init
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as QueuedAction[];
        setQueue(parsed.filter(a => a.retries < MAX_RETRIES));
      }
    } catch (e) {
      console.warn('[OfflineQueue] Failed to load queue:', e);
    }
  }, []);

  // Persist queue to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
    } catch (e) {
      console.warn('[OfflineQueue] Failed to save queue:', e);
    }
  }, [queue]);

  // Track online/offline status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      onlineCallbackRef.current?.();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Register callback when coming online
  const onOnline = useCallback((callback: () => void) => {
    onlineCallbackRef.current = callback;
  }, []);

  // Add action to queue
  const enqueue = useCallback((action: Omit<QueuedAction, 'id' | 'timestamp' | 'retries'>) => {
    const queuedAction: QueuedAction = {
      ...action,
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      retries: 0,
    };
    setQueue(prev => [...prev, queuedAction]);
    return queuedAction.id;
  }, []);

  // Remove action from queue
  const dequeue = useCallback((id: string) => {
    setQueue(prev => prev.filter(a => a.id !== id));
  }, []);

  // Process queue with retry logic
  const processQueue = useCallback(async (processor: (action: QueuedAction) => Promise<void>) => {
    if (processingRef.current || queue.length === 0 || !isOnline) return;

    processingRef.current = true;

    // Process in order (FIFO)
    for (const action of queue) {
      if (!isOnline) break;

      try {
        // BUG_DUPLICATE_MARKER_RECONNECT: generate fresh updateId on retry instead of reusing original
        const actionToProcess = isBugActiveSync('BUG_DUPLICATE_MARKER_RECONNECT') && action.retries > 0
          ? { ...action, updateId: crypto.randomUUID() }
          : action;

        await processor(actionToProcess);
        // Success - remove from queue
        dequeue(action.id);
      } catch (error) {
        console.warn('[OfflineQueue] Action failed, will retry:', action.id, error);
        // Increment retries
        setQueue(prev => prev.map(a =>
          a.id === action.id ? { ...a, retries: a.retries + 1 } : a
        ));

        // Wait before next retry
        const delay = RETRY_DELAYS[Math.min(action.retries, RETRY_DELAYS.length - 1)];
        await new Promise(r => setTimeout(r, delay));
      }
    }

    processingRef.current = false;
  }, [queue, isOnline, dequeue]);

  // Clear all queue (e.g., on incident end)
  const clearQueue = useCallback(() => {
    setQueue([]);
  }, []);

  return {
    queue,
    isOnline,
    enqueue,
    dequeue,
    processQueue,
    clearQueue,
    onOnline,
  };
}