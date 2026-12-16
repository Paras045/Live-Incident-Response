import { Router } from 'express';

const VALID_BUG_FLAGS = [
  'BUG_DOUBLE_JOIN',
  'BUG_FROZEN_VIDEO_LIVE',
  'BUG_WRONG_DRONE_TELEMETRY',
  'BUG_DUPLICATE_MARKER_RECONNECT',
  'BUG_HISTORY_WRONG_AUTHOR',
] as const;

type BugFlag = typeof VALID_BUG_FLAGS[number];

const activeBugFlags = new Set<BugFlag>();

// Initialize from env var if present
if (process.env.BUG_FLAGS) {
  for (const flag of process.env.BUG_FLAGS.split(',')) {
    const trimmed = flag.trim();
    if (VALID_BUG_FLAGS.includes(trimmed as BugFlag)) {
      activeBugFlags.add(trimmed as BugFlag);
    }
  }
  console.log('[BugFlags] Initialized from env:', Array.from(activeBugFlags));
}

export function bugFlagsRouter(): Router {
  const r = Router();

  r.get('/', (_req, res) => {
    res.json({ flags: Array.from(activeBugFlags) });
  });

  r.post('/', (req, res) => {
    const { flags } = req.body as { flags?: string[] };
    if (!Array.isArray(flags)) {
      return res.status(400).json({ error: 'flags must be an array of strings' });
    }
    const validFlags = flags.filter(f => VALID_BUG_FLAGS.includes(f as BugFlag)) as BugFlag[];
    const invalidFlags = flags.filter(f => !VALID_BUG_FLAGS.includes(f as BugFlag));
    if (invalidFlags.length > 0) {
      return res.status(400).json({ error: `Invalid flags: ${invalidFlags.join(', ')}` });
    }
    activeBugFlags.clear();
    for (const f of validFlags) activeBugFlags.add(f);
    console.log('[BugFlags] Updated:', Array.from(activeBugFlags));
    res.json({ flags: Array.from(activeBugFlags) });
  });

  return r;
}

export function isBugActive(flag: BugFlag): boolean {
  return activeBugFlags.has(flag);
}

export function getActiveBugFlags(): BugFlag[] {
  return Array.from(activeBugFlags);
}

export { VALID_BUG_FLAGS };
export type { BugFlag };