import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';

function addressParts(address) {
  if (typeof address !== 'string' || address.includes('%')) return null;
  const version = isIP(address);
  if (version === 4) return { id: address, bucket: address };
  if (version !== 6) return null;
  const normalized = new URL('http://[' + address + ']').hostname.slice(1, -1);
  const [head, tail] = normalized.split('::');
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const groups = normalized.includes('::')
    ? [...first, ...Array(8 - first.length - last.length).fill('0'), ...last] : first;
  const numeric = groups.map(value => Number.parseInt(value, 16));
  if (numeric.slice(0, 5).every(value => value === 0) && numeric[5] === 65535) {
    const ipv4 = [numeric[6] >> 8, numeric[6] & 255, numeric[7] >> 8, numeric[7] & 255].join('.');
    return { id: ipv4, bucket: ipv4 };
  }
  return { id: normalized, bucket: numeric.slice(0, 4).join(':') + '/64' };
}

// Only the configured transport peer may supply a single address overwritten by the proxy.
export function createLoginClientResolver(trustedProxy) {
  const proxy = addressParts(trustedProxy);
  if (trustedProxy !== undefined && !proxy) throw Error('Set BEAM_ORG_TRUSTED_PROXY to one ingress proxy IP address');
  return (peer, clientAddresses) => {
    const observed = addressParts(peer);
    if (!proxy) return observed?.bucket ?? null;
    if (observed?.id !== proxy.id || !Array.isArray(clientAddresses) || clientAddresses.length !== 1) return null;
    return addressParts(clientAddresses[0])?.bucket ?? null;
  };
}

// Reject rather than evict a live bucket. Insertion order is expiry order on the monotonic clock.
export function createLoginAdmission({
  windowMs = 600_000, maxStarts = 60, maxClients = 2048, now = () => performance.now(),
} = {}) {
  if (![windowMs, maxStarts, maxClients].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw Error('Invalid login admission budget');
  }
  const clients = new Map();
  return client => {
    const time = now();
    for (const [key, entry] of clients) {
      if (entry.until > time) break;
      clients.delete(key);
    }

    const entry = clients.get(client);
    if (entry && entry.starts < maxStarts) {
      entry.starts++;
      return 0;
    }
    if (!entry && clients.size < maxClients) {
      clients.set(client, { starts: 1, until: time + windowMs });
      return 0;
    }
    const until = entry?.until ?? clients.values().next().value.until;
    return Math.max(1, Math.ceil((until - time) / 1000));
  };
}
