import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import { pipeline, Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_ACCEPT_ENCODING = 'br, gzip, deflate';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

const BLOCKED_EXACT_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
]);

const BLOCKED_HOSTNAME_SUFFIXES = ['.localhost', '.local', '.internal'];

export class UrlValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UrlValidationError';
  }
}

function normalizeHostname(hostname) {
  return String(hostname || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/\.+$/, '');
}

function parseIpv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value;
}

function isBlockedIpv4(ip) {
  const value = parseIpv4ToInt(ip);
  if (value === null) return true;

  const first = (value >>> 24) & 0xff;
  const second = (value >>> 16) & 0xff;
  const third = (value >>> 8) & 0xff;

  // 0.0.0.0/8 (unspecified / "this network")
  if (first === 0) return true;
  // 10.0.0.0/8 (RFC 1918 private)
  if (first === 10) return true;
  // 100.64.0.0/10 (CGNAT / shared address space)
  if (first === 100 && second >= 64 && second <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (first === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (first === 169 && second === 254) return true;
  // 172.16.0.0/12 (RFC 1918 private)
  if (first === 172 && second >= 16 && second <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (first === 192 && second === 0 && third === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (first === 192 && second === 0 && third === 2) return true;
  // 192.168.0.0/16 (RFC 1918 private)
  if (first === 192 && second === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (first === 198 && (second === 18 || second === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (first === 198 && second === 51 && third === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (first === 203 && second === 0 && third === 113) return true;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved / broadcast)
  if (first >= 224) return true;

  return false;
}

function parseIpv6ToGroups(ip) {
  const withoutZone = ip.split('%')[0];
  const halves = withoutZone.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side) => {
    if (!side) return [];
    const tokens = side.split(':');
    const groups = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4ToInt(token);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0]);
  const right = parseSide(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function isBlockedIpv6(ip) {
  const groups = parseIpv6ToGroups(ip);
  if (!groups) return true;

  const allZeroPrefix =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;

  // ::/96 (includes :: unspecified, ::1 loopback, and deprecated IPv4-compatible)
  if (allZeroPrefix && groups[5] === 0) return true;
  // ::ffff:0:0/96 (IPv4-mapped IPv6 addresses)
  if (allZeroPrefix && groups[5] === 0xffff) return true;
  // ::ffff:0:0:0/96 (IPv4-translated addresses)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0xffff &&
    groups[5] === 0
  ) {
    return true;
  }
  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
  if (groups[0] === 0x0064 && groups[1] === 0xff9b) return true;
  // 100::/64 (discard-only)
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true;
  // 2001:db8::/32 (documentation)
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;
  // fc00::/7 (unique local / private)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // fec0::/10 (deprecated site-local)
  if ((groups[0] & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (multicast)
  if ((groups[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedIp(rawIp) {
  const cleaned = String(rawIp || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  const family = net.isIP(cleaned);
  if (family === 4) return isBlockedIpv4(cleaned);
  if (family === 6) return isBlockedIpv6(cleaned);
  return true;
}

export function isBlockedHostname(hostname) {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return true;
  if (BLOCKED_EXACT_HOSTNAMES.has(normalized)) return true;
  for (const suffix of BLOCKED_HOSTNAME_SUFFIXES) {
    if (normalized.endsWith(suffix)) return true;
  }
  return false;
}

export function getAllowedSiteHosts(siteBaseUrl) {
  let parsed;
  try {
    parsed = new URL(siteBaseUrl);
  } catch {
    throw new UrlValidationError('Blocked URL: invalid configured site base URL.');
  }
  const host = normalizeHostname(parsed.hostname);
  if (!host) {
    throw new UrlValidationError('Blocked URL: invalid configured site base host.');
  }
  const hosts = new Set([host]);
  if (host.startsWith('www.')) {
    hosts.add(host.slice(4));
  } else {
    hosts.add(`www.${host}`);
  }
  return [...hosts];
}

export function validateUrlSyntax(rawUrl, { allowedHosts } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new UrlValidationError('Blocked URL: URL must be a non-empty string.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UrlValidationError('Blocked URL: malformed URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new UrlValidationError('Blocked URL: only HTTPS URLs are allowed.');
  }

  if (parsed.username || parsed.password) {
    throw new UrlValidationError('Blocked URL: credentials in URLs are not allowed.');
  }

  if (parsed.port && parsed.port !== '443') {
    throw new UrlValidationError('Blocked URL: non-standard ports are not allowed.');
  }

  const normalizedHost = normalizeHostname(parsed.hostname);
  if (!normalizedHost) {
    throw new UrlValidationError('Blocked URL: missing hostname.');
  }

  if (isBlockedHostname(normalizedHost)) {
    throw new UrlValidationError('Blocked URL: destination host is not allowed.');
  }

  if (net.isIP(normalizedHost) && isBlockedIp(normalizedHost)) {
    throw new UrlValidationError('Blocked URL: destination IP address is not allowed.');
  }

  if (allowedHosts && allowedHosts.length > 0) {
    const allowedSet = new Set(allowedHosts.map(normalizeHostname));
    if (!allowedSet.has(normalizedHost)) {
      throw new UrlValidationError('Blocked URL: destination host is outside the allowed origin.');
    }
  }

  return parsed;
}

export function resolveSiteAuditUrl(rawPath, siteBaseUrl) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new UrlValidationError('Blocked URL: path must be a non-empty string.');
  }

  const trimmed = rawPath.trim();
  const allowedHosts = getAllowedSiteHosts(siteBaseUrl);
  let baseUrl;
  try {
    baseUrl = validateUrlSyntax(siteBaseUrl, { allowedHosts });
  } catch {
    throw new UrlValidationError('Blocked URL: configured site base URL is not a valid HTTPS origin.');
  }

  let resolved;
  try {
    if (trimmed.startsWith('/')) {
      // Prevent protocol-relative pivots (//evil.com) and backslash pivots (/\evil.com)
      if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
        throw new UrlValidationError('Blocked URL: protocol-relative paths are not allowed.');
      }
      resolved = new URL(trimmed, baseUrl);
    } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
      resolved = new URL(trimmed);
    } else {
      resolved = new URL(`/${trimmed}`, baseUrl);
    }
  } catch (err) {
    if (err instanceof UrlValidationError) throw err;
    throw new UrlValidationError('Blocked URL: malformed path or URL.');
  }

  return validateUrlSyntax(resolved.toString(), { allowedHosts });
}

export async function resolveAndValidateUrl(
  rawUrl,
  { allowedHosts, dnsLookup = dns.lookup } = {},
) {
  const parsed = validateUrlSyntax(rawUrl, { allowedHosts });
  const normalizedHost = normalizeHostname(parsed.hostname);
  const literalFamily = net.isIP(normalizedHost);

  if (literalFamily) {
    if (isBlockedIp(normalizedHost)) {
      throw new UrlValidationError('Blocked URL: destination IP address is not allowed.');
    }
    return {
      url: parsed,
      resolvedAddresses: [{ address: normalizedHost, family: literalFamily }],
    };
  }

  let records;
  try {
    records = await dnsLookup(normalizedHost, { all: true, verbatim: true });
  } catch {
    throw new UrlValidationError('Blocked URL: unable to resolve destination hostname.');
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new UrlValidationError('Blocked URL: destination hostname resolved to no addresses.');
  }

  const resolvedAddresses = [];
  for (const record of records) {
    const address = typeof record === 'string' ? record : record?.address;
    const family =
      typeof record === 'object' && record?.family ? record.family : net.isIP(String(address || ''));
    if (!address || isBlockedIp(address)) {
      throw new UrlValidationError(
        'Blocked URL: destination resolves to a private or reserved IP address.',
      );
    }
    resolvedAddresses.push({ address, family });
  }

  return { url: parsed, resolvedAddresses };
}

function hasHeaderCaseInsensitive(headers, targetName) {
  if (!headers || typeof headers !== 'object') return false;
  const lowerTarget = targetName.toLowerCase();
  return Object.entries(headers).some(
    ([key, value]) => key.toLowerCase() === lowerTarget && value !== undefined,
  );
}

function buildDecompressionStreams(contentEncodingHeader) {
  if (!contentEncodingHeader || typeof contentEncodingHeader !== 'string') {
    return null;
  }

  const encodings = contentEncodingHeader
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0 && token !== 'identity');

  if (encodings.length === 0) {
    return null;
  }

  const decoders = [];
  // RFC 9110 Section 8.4: decode chained content-codings in reverse order of application.
  for (let i = encodings.length - 1; i >= 0; i -= 1) {
    const encoding = encodings[i];
    if (encoding === 'br') {
      decoders.push(createBrotliDecompress());
    } else if (encoding === 'gzip' || encoding === 'x-gzip') {
      decoders.push(createGunzip());
    } else if (encoding === 'deflate') {
      decoders.push(createInflate());
    } else {
      // Unrecognized encoding: destroy any already-created decoders and pass body through raw.
      for (const decoder of decoders) {
        decoder.destroy();
      }
      return null;
    }
  }

  return decoders;
}

export function pinnedHttpsFetch(
  parsedUrl,
  resolvedAddresses,
  { method = 'GET', headers = {}, signal, ca } = {},
) {
  return new Promise((resolve, reject) => {
    const lookup = (_hostname, options, callback) => {
      const cb = typeof options === 'function' ? options : callback;
      const opts = typeof options === 'object' && options !== null ? options : {};
      if (opts.all) {
        cb(null, resolvedAddresses);
      } else {
        const first = resolvedAddresses[0];
        cb(null, first.address, first.family);
      }
    };

    const requestHeaders = {
      Connection: 'close',
      ...(hasHeaderCaseInsensitive(headers, 'accept-encoding')
        ? {}
        : { 'Accept-Encoding': DEFAULT_ACCEPT_ENCODING }),
      ...headers,
    };

    const requestOptions = {
      method,
      headers: requestHeaders,
      lookup,
      agent: false,
      signal,
    };
    if (ca !== undefined) {
      requestOptions.ca = ca;
    }

    const req = https.request(parsedUrl, requestOptions, (res) => {
      const status = res.statusCode || 500;
      const responseHeaders = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            responseHeaders.append(key, item);
          }
        } else {
          responseHeaders.set(key, String(value));
        }
      }

      if (
        REDIRECT_STATUSES.has(status) ||
        NULL_BODY_STATUSES.has(status) ||
        String(method).toUpperCase() === 'HEAD'
      ) {
        res.resume();
        const response = new Response(null, {
          status,
          statusText: res.statusMessage || '',
          headers: responseHeaders,
        });
        resolve(response);
        return;
      }

      const decoders = buildDecompressionStreams(responseHeaders.get('content-encoding'));
      let bodyStream = res;

      if (decoders && decoders.length > 0) {
        responseHeaders.delete('content-encoding');
        responseHeaders.delete('content-length');
        bodyStream = decoders[decoders.length - 1];
        pipeline(res, ...decoders, () => {
          // Errors are propagated through bodyStream to Readable.toWeb and rejected on consumers;
          // premature close from resp.body.cancel() tears down upstream decoders and socket cleanly.
        });
      }

      const webStream = Readable.toWeb(bodyStream);
      const response = new Response(webStream, {
        status,
        statusText: res.statusMessage || '',
        headers: responseHeaders,
      });
      resolve(response);
    });

    req.on('error', (err) => {
      if (signal?.aborted) {
        const reason = signal.reason;
        reject(reason instanceof Error ? reason : new Error('Request timed out.'));
        return;
      }
      reject(new Error(`Outbound HTTPS request failed: ${err.code || 'network error'}`));
    });

    req.end();
  });
}

export async function safeFetch(
  rawUrl,
  {
    method = 'GET',
    headers = {},
    allowedHosts,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    dnsLookup = dns.lookup,
    fetchImpl,
  } = {},
) {
  let currentUrl = rawUrl;
  let currentMethod = method;
  let redirectCount = 0;

  while (true) {
    const { url: parsedUrl, resolvedAddresses } = await resolveAndValidateUrl(currentUrl, {
      allowedHosts,
      dnsLookup,
    });
    const validatedUrlStr = parsedUrl.toString();
    const signal = AbortSignal.timeout(timeoutMs);

    let response;
    try {
      if (fetchImpl) {
        response = await fetchImpl(validatedUrlStr, {
          method: currentMethod,
          headers,
          redirect: 'manual',
          signal,
        });
      } else {
        response = await pinnedHttpsFetch(parsedUrl, resolvedAddresses, {
          method: currentMethod,
          headers,
          signal,
        });
      }
    } catch (err) {
      if (err instanceof UrlValidationError) throw err;
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new Error(`Request timed out after ${timeoutMs}ms.`);
      }
      throw new Error(err?.message || 'Outbound request failed.');
    }

    if (!REDIRECT_STATUSES.has(response.status)) {
      return {
        response,
        finalUrl: validatedUrlStr,
        redirectCount,
      };
    }

    const location = response.headers.get('location');
    if (!location) {
      return {
        response,
        finalUrl: validatedUrlStr,
        redirectCount,
      };
    }

    response.body?.cancel?.().catch(() => {});

    if (redirectCount >= maxRedirects) {
      throw new UrlValidationError(
        `Blocked URL: too many redirects (maximum ${maxRedirects} hops exceeded).`,
      );
    }

    let nextUrl;
    try {
      nextUrl = new URL(location, validatedUrlStr).toString();
    } catch {
      throw new UrlValidationError('Blocked URL: invalid redirect Location header.');
    }

    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) &&
        currentMethod !== 'GET' &&
        currentMethod !== 'HEAD')
    ) {
      currentMethod = 'GET';
    }

    currentUrl = nextUrl;
    redirectCount += 1;
  }
}
