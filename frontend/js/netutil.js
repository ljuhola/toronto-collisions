// Shared by the two outside services (routing, address search): typed errors with a message a visitor can act on, a request pacer
// (the public servers ask for at most one request per second), and fetch-with-timeout. Pure apart from fetch/timers, which are injectable for tests.

export class ServiceError extends Error {
  constructor(kind, message, service) { super(message); this.name = 'ServiceError'; this.kind = kind; this.service = service; }
}

const NAME = { routing: 'The routing service (OSRM demo server)', search: 'The address search (Photon)' };
export const MESSAGES = {
  unavailable: (s) => `${NAME[s]} is not responding right now. Please try again in a moment.`,
  timeout: (s) => `${NAME[s]} took too long to answer. Please try again.`,
  ratelimited: (s) => `${NAME[s]} is busy and asked us to slow down. Please wait a few seconds and try again.`,
  offline: () => 'You appear to be offline. Check your connection and try again.',
  badresponse: (s) => `${NAME[s]} sent an answer this page could not read. Please try again later.`,
};
export const serviceError = (kind, service) => new ServiceError(kind, MESSAGES[kind](service), service);

/** Run `fn(startedAt)` no sooner than `minGapMs` after the previous call started (calls are queued in order). */
export function createPacer({ minGapMs = 1000, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last = -Infinity, chain = Promise.resolve();
  return (fn) => {
    const run = chain.then(async () => {
      const wait = last + minGapMs - now();
      if (wait > 0) await sleep(wait);
      last = now();
      return fn();
    });
    chain = run.catch(() => {});
    return run;
  };
}

/** fetch + JSON with a timeout and the error kinds above. `signal` (optional) cancels: that rejects with an AbortError, which callers ignore. */
export async function fetchJson(url, { service, fetchFn = fetch, timeoutMs = 8000, signal, offline = () => typeof navigator !== 'undefined' && navigator.onLine === false } = {}) {
  if (offline()) throw serviceError('offline', service);
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    let res;
    try { res = await fetchFn(url, { signal: ctl.signal, headers: { Accept: 'application/json' } }); } catch (e) {
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      if (timedOut) throw serviceError('timeout', service);
      throw serviceError(offline() ? 'offline' : 'unavailable', service);
    }
    if (res.status === 429) throw serviceError('ratelimited', service);
    // 400 is the routing engine's answer for a point it cannot use; its JSON body says why, so let the caller read it
    if (!res.ok && res.status !== 400) throw serviceError('unavailable', service);
    try { return { status: res.status, body: await res.json() }; } catch (e) {
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      if (timedOut) throw serviceError('timeout', service);
      throw serviceError('badresponse', service);
    }
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}
