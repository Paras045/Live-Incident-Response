import { useState, useEffect } from 'react';

export type BugFlag =
  | 'BUG_DOUBLE_JOIN'
  | 'BUG_FROZEN_VIDEO_LIVE'
  | 'BUG_WRONG_DRONE_TELEMETRY'
  | 'BUG_DUPLICATE_MARKER_RECONNECT'
  | 'BUG_HISTORY_WRONG_AUTHOR';

let cachedFlags: Set<BugFlag> = new Set();
let hasFetched = false;

// Check URL search params for bugs: ?bugs=BUG_DOUBLE_JOIN,BUG_WRONG_DRONE_TELEMETRY
function getFlagsFromUrl(): Set<BugFlag> {
  const flags = new Set<BugFlag>();
  if (typeof window === 'undefined') return flags;
  const params = new URLSearchParams(window.location.search);
  const bugsParam = params.get('bugs');
  if (bugsParam) {
    for (const b of bugsParam.split(',')) {
      flags.add(b.trim() as BugFlag);
    }
  }
  return flags;
}

export function useBugFlags() {
  const [flags, setFlags] = useState<Set<BugFlag>>(() => {
    const urlFlags = getFlagsFromUrl();
    const combined = new Set([...cachedFlags, ...urlFlags]);
    return combined;
  });

  useEffect(() => {
    // Only fetch once from backend API
    if (!hasFetched) {
      hasFetched = true;
      fetch('/api/control/bugs')
        .then((res) => res.json())
        .then((data: { flags: BugFlag[] }) => {
          if (Array.isArray(data.flags)) {
            cachedFlags = new Set(data.flags);
            const urlFlags = getFlagsFromUrl();
            setFlags(new Set([...cachedFlags, ...urlFlags]));
          }
        })
        .catch((err) => {
          console.warn('[useBugFlags] Failed to fetch bug flags:', err);
        });
    }
  }, []);

  const isBugActive = (flag: BugFlag): boolean => {
    return flags.has(flag);
  };

  return { flags, isBugActive };
}

// Synchronous helper for places where hooks cannot be used
export function isBugActiveSync(flag: BugFlag): boolean {
  const urlFlags = getFlagsFromUrl();
  return cachedFlags.has(flag) || urlFlags.has(flag);
}
