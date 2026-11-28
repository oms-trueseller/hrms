import { Resolver } from "node:dns/promises";
import { isHostname, v6Network } from "./network";

/**
 * Office addresses given as a hostname (dynamic DNS), e.g. "office.duckdns.org".
 *
 * An office internet connection often gets a new public IP whenever the router restarts. A dynamic-DNS
 * name (set up once on the router) always points at the current one, so instead of saving an address that
 * soon goes stale we save the name and look it up when someone punches in.
 *
 * Lookups are cached for a minute (every attendance action asks), and if the DNS server cannot be reached
 * the last good answer keeps being used for a few hours, so a DNS hiccup never locks everyone out.
 */

const TTL_MS = 60_000; // how long an answer is trusted
const RETRY_MS = 10_000; // after a failed lookup, wait this long before asking again
const STALE_MS = 6 * 3600_000; // how long the last good answer is kept when lookups fail

interface Entry {
  addrs: string[];
  okAt: number; // when the last good answer arrived (0 = never)
  retryAt: number; // ask again after this time
}
const g = globalThis as unknown as {
  _hostCache?: Map<string, Entry>;
  _hostPending?: Map<string, Promise<string[]>>;
  _resolver?: Resolver;
};

/** Current addresses of a hostname: each IPv4 as is, each IPv6 as its /64 network (what the devices behind it share). */
async function lookup(host: string): Promise<string[]> {
  const r = (g._resolver ??= new Resolver({ timeout: 2000, tries: 2 }));
  const [a, aaaa] = await Promise.allSettled([r.resolve4(host), r.resolve6(host)]);
  if (a.status === "rejected" && aaaa.status === "rejected") throw a.reason;
  const found = [
    ...(a.status === "fulfilled" ? a.value : []),
    ...(aaaa.status === "fulfilled" ? aaaa.value.map((ip) => v6Network(ip)).filter((n): n is string => !!n) : []),
  ];
  return [...new Set(found)]; // several IPv6 addresses often share one /64
}

/** The addresses a hostname currently points to (empty if it cannot be found). Never throws. */
export async function resolveHost(host: string): Promise<string[]> {
  const cache = (g._hostCache ??= new Map());
  const hit = cache.get(host);
  if (hit && Date.now() < hit.retryAt) return hit.addrs;

  const pending = (g._hostPending ??= new Map());
  let p = pending.get(host);
  if (!p) {
    p = lookup(host)
      .then((addrs) => {
        cache.set(host, { addrs, okAt: Date.now(), retryAt: Date.now() + TTL_MS });
        return addrs;
      })
      .catch(() => {
        const now = Date.now();
        const keep = hit && now - hit.okAt < STALE_MS ? hit.addrs : [];
        cache.set(host, { addrs: keep, okAt: hit?.okAt ?? 0, retryAt: now + RETRY_MS });
        return keep;
      })
      .finally(() => pending.delete(host));
    pending.set(host, p);
  }
  return p;
}

/** The allowed list with every hostname replaced by the addresses it points to right now. */
export async function expandNetworks(networks: string[]): Promise<string[]> {
  const hosts = networks.filter(isHostname);
  if (!hosts.length) return networks;
  const resolved = await Promise.all(hosts.map(resolveHost));
  return [...networks.filter((n) => !isHostname(n)), ...resolved.flat()];
}

/** For the admin page: what each hostname in the list points to right now. */
export async function resolveHosts(networks: string[]): Promise<Record<string, string[]>> {
  const hosts = networks.filter(isHostname);
  const answers = await Promise.all(hosts.map(resolveHost));
  return Object.fromEntries(hosts.map((h, i) => [h, answers[i]]));
}
