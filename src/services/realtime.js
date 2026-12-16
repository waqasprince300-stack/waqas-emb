// Realtime push channel. Used so cross-device changes (e.g. a party uploads a bill) appear on the
// admin's screen within ~1s without aggressive polling. Best-effort: if the socket can't connect,
// the app keeps working via its normal navigation/visibility refresh.
// Dynamically imports socket.io-client so unauthenticated / initial route bundles skip the socket chunk.

const AUTH_SESSION_KEY = 'waqas_emb_auth_session';

const readToken = () => {
  try {
    const session = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || 'null');
    return session?.token || '';
  } catch {
    return '';
  }
};

/** Socket server origin = API base URL without its trailing "/api" path (empty = same origin). */
const deriveSocketBase = () => {
  const base = String(
    process.env.REACT_APP_API_BASE_URL ||
      (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api' : '')
  )
    .replace(/\/$/, '')
    .replace(/\/api$/i, '');
  return base || undefined;
};

let socket = null;
let socketInitPromise = null;
let connectGeneration = 0;
const listenersByEvent = new Map();

export const connectRealtime = async () => {
  const token = readToken();
  if (!token) return null;

  if (socket) {
    // Refresh the handshake token on reconnect (e.g. after a session refresh).
    socket.auth = { token };
    if (!socket.connected) socket.connect();
    return socket;
  }

  if (socketInitPromise) {
    return socketInitPromise;
  }

  const gen = connectGeneration;
  socketInitPromise = import(/* webpackChunkName: "socket-io" */ 'socket.io-client')
    .then((mod) => {
      if (gen !== connectGeneration) return null;
      const latestToken = readToken();
      if (!latestToken) return null;
      const ioFn = mod.io || mod.default;
      if (typeof ioFn !== 'function') return null;

      const base = deriveSocketBase();
      const opts = {
        auth: { token: latestToken },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 800,
        reconnectionDelayMax: 8000,
        timeout: 10000,
        autoConnect: true,
      };
      const created = base ? ioFn(base, opts) : ioFn(opts);
      socket = created;

      for (const [eventName, handlers] of listenersByEvent.entries()) {
        for (const h of handlers) {
          created.on(eventName, h);
        }
      }
      return created;
    })
    .catch(() => null)
    .finally(() => {
      socketInitPromise = null;
    });

  return socketInitPromise;
};

export const disconnectRealtime = () => {
  connectGeneration += 1;
  socketInitPromise = null;
  if (!socket) return;
  try {
    socket.removeAllListeners();
    socket.disconnect();
  } catch {
    /* ignore */
  }
  socket = null;
};

function subscribeRealtimeEvent(eventName, handler) {
  if (typeof handler !== 'function') return () => {};
  if (!readToken()) return () => {};

  let set = listenersByEvent.get(eventName);
  if (!set) {
    set = new Set();
    listenersByEvent.set(eventName, set);
  }
  set.add(handler);

  if (socket) {
    socket.on(eventName, handler);
  } else {
    void connectRealtime();
  }

  return () => {
    const existing = listenersByEvent.get(eventName);
    if (existing) {
      existing.delete(handler);
      if (existing.size === 0) {
        listenersByEvent.delete(eventName);
      }
    }
    if (socket) {
      try {
        socket.off(eventName, handler);
      } catch {
        /* ignore */
      }
    }
  };
}

/** Subscribe to org-wide change pushes. Returns a synchronous unsubscribe function. */
export const onDataChanged = (handler) => subscribeRealtimeEvent('data:changed', handler);

/** Subscribe to socket connect events. Returns a synchronous unsubscribe function. */
export const onRealtimeConnect = (handler) => subscribeRealtimeEvent('connect', handler);
