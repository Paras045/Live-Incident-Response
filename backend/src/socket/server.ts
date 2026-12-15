import type { Server as HttpServer } from 'node:http';
import { Server, type Server as SocketIOServer } from 'socket.io';
import { CLIENT_EVENTS, DOCK_ATTRIBUTES, DRONE_ATTRIBUTES, parseTopic, SIM_EVENTS } from '@cockpit/protocol';
import type { Command, CommandAck, PublishMessage } from '@cockpit/protocol';
import type { RetainedStore } from './retained.js';
import type { FaultController } from '../control/faults.js';

const KNOWN_TELEMETRY_ATTRS = new Set<string>([...DRONE_ATTRIBUTES, ...DOCK_ATTRIBUTES]);

export interface SocketDeps {
  simSharedSecret: string;
  corsOrigin: string[];
  retained: RetainedStore;
  onCommand: (cmd: Command) => Promise<CommandAck>;
  onSimStatus: (connected: boolean) => void;
  /** Set after construction so the controller can kick sockets through the hub. */
  faults?: () => FaultController | undefined;
}

export interface SocketHub {
  io: Server;
  publish: (msg: PublishMessage) => void;
  kickClients: () => void;
  kickSimulator: () => void;
}

/** Create a shared socket.io server with CORS. */
export function createSocketServer(httpServer: HttpServer, corsOrigin: string[]): SocketIOServer {
  const origin = corsOrigin.includes('*') ? '*' : corsOrigin;
  return new Server(httpServer, { cors: { origin }, path: '/socket.io' });
}

/** Attach main socket namespace (default / and /sim) to an existing socket.io server. */
export function attachMainNamespace(io: SocketIOServer, deps: SocketDeps): SocketHub {
  const faults = () => deps.faults?.();

  const retainedWildcard = new Map<string, Map<string, unknown>>();

  const publish = (msg: PublishMessage) => {
    const f = faults();
    if (f?.shouldDrop(msg.topic)) return;
    if (!msg.topic.endsWith('/alerts')) deps.retained.set(msg.topic, msg.payload);
    const parsed = parseTopic(msg.topic);
    const wildcardTopic =
      parsed && !KNOWN_TELEMETRY_ATTRS.has(parsed.attribute)
        ? `${parsed.orgId}/${parsed.deviceId}/telemetry/*`
        : null;
    if (wildcardTopic && parsed) {
      let attrs = retainedWildcard.get(wildcardTopic);
      if (!attrs) {
        attrs = new Map();
        retainedWildcard.set(wildcardTopic, attrs);
      }
      attrs.set(parsed.attribute, msg.payload);
    }
    const emit = () => {
      io.of('/').to(msg.topic).emit(msg.topic, msg.payload);
      if (wildcardTopic && parsed) {
        io.of('/').to(wildcardTopic).emit(wildcardTopic, { attribute: parsed.attribute, payload: msg.payload });
      }
    };
    const delay = f?.delayFor() ?? 0;
    if (delay > 0) setTimeout(emit, delay);
    else emit();
  };

  io.of('/').use((_socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    next();
  });

  io.of('/').on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic !== 'string') return;
      socket.join(topic);
      const last = deps.retained.get(topic);
      if (last !== undefined) socket.emit(topic, last);
      const wildcardEntries = retainedWildcard.get(topic);
      if (wildcardEntries) {
        for (const [attribute, payload] of wildcardEntries) {
          socket.emit(topic, { attribute, payload });
        }
      }
    });

    socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic === 'string') socket.leave(topic);
    });

    socket.on(CLIENT_EVENTS.COMMAND, async (cmd: Command, ack?: (a: CommandAck) => void) => {
      const reply = (a: CommandAck) => ack?.(a);
      if (!cmd || typeof cmd.deviceId !== 'string' || typeof cmd.type !== 'string') {
        return reply({ ok: false, error: 'invalid command' });
      }
      reply(await deps.onCommand(cmd));
    });
  });

  const sim = io.of('/sim');
  sim.use((socket, next) => {
    if (socket.handshake.auth?.secret !== deps.simSharedSecret) return next(new Error('unauthorized'));
    if (faults()?.simRefused()) return next(new Error('unavailable'));
    next();
  });
  sim.on('connection', (socket) => {
    deps.onSimStatus(true);
    socket.on(SIM_EVENTS.PUBLISH, (msg: PublishMessage) => {
      if (msg && typeof msg.topic === 'string') publish(msg);
    });
    socket.on('disconnect', () => deps.onSimStatus(sim.sockets.size > 0));
  });

  return {
    io,
    publish,
    kickClients: () => io.of('/').disconnectSockets(true),
    kickSimulator: () => sim.disconnectSockets(true),
  };
}

/** Backward-compatible: creates server and attaches main namespace. */
export function attachSocket(httpServer: HttpServer, deps: SocketDeps): SocketHub {
  const io = createSocketServer(httpServer, deps.corsOrigin);
  return attachMainNamespace(io, deps);
}
