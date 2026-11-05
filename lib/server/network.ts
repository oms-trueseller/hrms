/**
 * Working out which network a request comes from, and matching it against the office networks.
 *
 * Trust: Next.js fills `x-forwarded-for` from the connection's address, but only if the client did not
 * send that header itself. Behind a normal reverse proxy / host the proxy adds the real address as the
 * LAST entry, so we always read the last entry (a faked first entry is ignored). When people reach the
 * Node server directly with no proxy in front, a header-editing tool could fake it.
 */

/** Strips IPv6 brackets, the "::ffff:" prefix of IPv4-mapped addresses, and a ":port" on IPv4. */
export function normalizeIp(raw: string | null | undefined): string {
  let ip = (raw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.split(":")[0];
  return ip;
}

/** The address the request came from (see the note above), or "" if unknown. */
export function clientIp(req: Request): string {
  const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return normalizeIp(parts[parts.length - 1] ?? req.headers.get("x-real-ip"));
}

const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function v4ToInt(ip: string): number | null {
  const m = V4.exec(ip);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return null;
  return ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
}

export const isLoopback = (ip: string) => ip === "::1" || ip.startsWith("127.");

export function isPrivateV4(ip: string): boolean {
  const n = v4ToInt(ip);
  if (n === null) return false;
  return (n >>> 24 === 10) || (n >>> 20 === 0xac1) || (n >>> 16 === 0xc0a8);
}

/** A tidy form of an allowed entry ("1.2.3.4" or "1.2.3.0/24"), or null if it is not valid. */
export function parseNetwork(entry: string): string | null {
  const [addr, bits, ...rest] = entry.trim().split("/");
  if (rest.length) return null;
  const n = v4ToInt(addr);
  if (n === null) return null;
  if (bits === undefined) return addr;
  if (!/^\d{1,2}$/.test(bits) || Number(bits) > 32) return null;
  return `${addr}/${Number(bits)}`;
}

/** Is `ip` one of the allowed addresses or inside one of the allowed ranges? */
export function ipInNetworks(ip: string, networks: string[]): boolean {
  const n = v4ToInt(ip);
  if (n === null) return false;
  return networks.some((net) => {
    const [addr, bits] = net.split("/");
    const base = v4ToInt(addr);
    if (base === null) return false;
    if (bits === undefined) return base === n;
    const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
    return ((n & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

/** What to add for "use my current network": the /24 of a private (office LAN) address, else the exact address. */
export function suggestNetwork(ip: string): string | null {
  if (v4ToInt(ip) === null) return null;
  return isPrivateV4(ip) ? `${ip.split(".").slice(0, 3).join(".")}.0/24` : ip;
}
