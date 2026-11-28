/**
 * Working out which network a request comes from, and matching it against the office networks.
 *
 * Trust: Next.js fills `x-forwarded-for` from the connection's address, but only if the client did not
 * send that header itself. Behind a normal reverse proxy / host the proxy adds the real address as the
 * LAST entry, so we always read the last entry (a faked first entry is ignored). When people reach the
 * Node server directly with no proxy in front, a header-editing tool could fake it.
 */

/** Strips IPv6 brackets and zone ids, the "::ffff:" prefix of IPv4-mapped addresses, and a ":port" on IPv4. */
export function normalizeIp(raw: string | null | undefined): string {
  let ip = (raw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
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

/**
 * An IPv6 address as its 8 groups of 16 bits, or null if it is not one.
 * Handles "::" shortening and a trailing IPv4 part ("64:ff9b::1.2.3.4").
 */
function v6ToGroups(raw: string): number[] | null {
  let ip = raw.split("%")[0];
  if (!ip.includes(":")) return null;
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (tail) {
    const n = v4ToInt(tail[2]);
    if (n === null) return null;
    ip = `${tail[1]}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parts = (h: string) => (h === "" ? [] : h.split(":"));
  const head = parts(halves[0]);
  const rest = halves.length === 2 ? parts(halves[1]) : [];
  const gap = 8 - head.length - rest.length;
  if (halves.length === 2 ? gap < 1 : gap !== 0) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? gap : 0).fill("0"), ...rest];
  if (all.length !== 8 || !all.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

/** Do the first `bits` bits of two IPv6 addresses (as 16-bit groups) match? */
function v6PrefixEqual(a: number[], b: number[], bits: number): boolean {
  const whole = Math.floor(bits / 16);
  for (let i = 0; i < whole; i++) if (a[i] !== b[i]) return false;
  const rem = bits % 16;
  if (!rem) return true;
  const mask = (0xffff << (16 - rem)) & 0xffff;
  return (a[whole] & mask) === (b[whole] & mask);
}

/** A hostname such as "office.duckdns.org": letters, digits and hyphens in dot-separated parts, ending in a non-numeric part. */
export function isHostname(entry: string): boolean {
  const h = entry.trim().toLowerCase();
  if (h.length > 253 || !h.includes(".")) return false;
  const labels = h.split(".");
  if (!labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return false;
  return /[a-z]/.test(labels[labels.length - 1]); // "300.1.1.1" is a bad address, not a hostname
}

/**
 * A tidy form of an allowed entry, or null if it is not valid. One of:
 * an IPv4 address ("1.2.3.4") or range ("1.2.3.0/24"), an IPv6 address or range ("2401:4900:1:2::/64"),
 * or a hostname ("office.duckdns.org") whose current address is looked up when someone punches in.
 */
export function parseNetwork(entry: string): string | null {
  const [addr, bits, ...rest] = entry.trim().toLowerCase().split("/");
  if (rest.length) return null;
  if (bits === undefined && isHostname(addr)) return addr;
  const max = v4ToInt(addr) !== null ? 32 : v6ToGroups(addr) ? 128 : null;
  if (max === null) return null;
  if (bits === undefined) return addr;
  if (!/^\d{1,3}$/.test(bits) || Number(bits) > max) return null;
  return `${addr}/${Number(bits)}`;
}

/** Is `ip` (IPv4 or IPv6) one of the allowed addresses or inside one of the allowed ranges? Hostnames are ignored here (see expandNetworks). */
export function ipInNetworks(ip: string, networks: string[]): boolean {
  const n4 = v4ToInt(ip);
  const n6 = n4 === null ? v6ToGroups(ip) : null;
  if (n4 === null && !n6) return false;
  return networks.some((net) => {
    const [addr, bits] = net.split("/");
    if (n4 !== null) {
      const base = v4ToInt(addr);
      if (base === null) return false;
      if (bits === undefined) return base === n4;
      const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
      return ((n4 & mask) >>> 0) === ((base & mask) >>> 0);
    }
    const base = v6ToGroups(addr);
    return !!base && v6PrefixEqual(n6!, base, bits === undefined ? 128 : Number(bits));
  });
}

/**
 * What to add for "use my current network": the /24 of a private (office LAN) IPv4 address, else the exact
 * IPv4 address. For IPv6 it is the /64: a device's own IPv6 address changes on its own, but the first 64 bits
 * (the network part) stay the same for everyone on that Wi-Fi.
 */
export function suggestNetwork(ip: string): string | null {
  if (isLoopback(ip)) return null; // "localhost" says nothing about the Wi-Fi: there is nothing useful to add
  if (v4ToInt(ip) !== null) return isPrivateV4(ip) ? `${ip.split(".").slice(0, 3).join(".")}.0/24` : ip;
  return v6Network(ip);
}

/** The IPv6 network (/64) an address is in, e.g. "2401:4900:1:2::/64"; null if it is not IPv6. */
export function v6Network(ip: string): string | null {
  const g = v6ToGroups(ip);
  return g ? `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64` : null;
}

/** "192.168.1.6/24" → "192.168.1.0/24": the network an interface address belongs to (IPv4 only). */
export function networkOfCidr(cidr: string): string | null {
  const [addr, bits] = cidr.split("/");
  const n = v4ToInt(addr);
  if (n === null || !/^\d{1,2}$/.test(bits ?? "") || Number(bits) > 32) return null;
  const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
  const base = (n & mask) >>> 0;
  return `${[base >>> 24, (base >>> 16) & 255, (base >>> 8) & 255, base & 255].join(".")}/${Number(bits)}`;
}

/**
 * An entry that only covers the server computer itself (127.x, ::1, or the all-zero IPv6 network).
 * The server itself is always allowed, so saving one does nothing, and it is never the office Wi-Fi.
 */
export function isLoopbackEntry(entry: string): boolean {
  const [addr, bits] = entry.split("/");
  if (addr.startsWith("127.")) return true;
  const g = v6ToGroups(addr);
  return !!g && g.slice(0, 4).every((x) => x === 0) && (bits === undefined || Number(bits) >= 64);
}
