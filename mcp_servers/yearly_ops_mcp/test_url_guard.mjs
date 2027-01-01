import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { auditYearlySite } from './src/analytics_client.mjs';
import { checkExternalUrls } from './src/github_ops_client.mjs';
import {
  getAllowedSiteHosts,
  isBlockedHostname,
  isBlockedIp,
  pinnedHttpsFetch,
  resolveAndValidateUrl,
  resolveSiteAuditUrl,
  safeFetch,
  UrlValidationError,
  validateUrlSyntax,
} from './src/url_guard.mjs';

test('validateUrlSyntax rejects non-HTTPS schemes, credentials, and non-standard ports', () => {
  const blockedUrls = [
    'http://yearly.click/',
    'http://127.0.0.1:8080/internal-probe',
    'file:///etc/passwd',
    'ftp://example.com/file.txt',
    'javascript:alert(1)',
    'data:text/html,<h1>hi</h1>',
    'https://user:pass@yearly.click/',
    'https://user@yearly.click/',
    'https://yearly.click:8443/',
    'https://yearly.click:80/',
    '',
    'not a url',
  ];

  for (const url of blockedUrls) {
    assert.throws(
      () => validateUrlSyntax(url),
      UrlValidationError,
      `Expected validateUrlSyntax to reject: ${url}`,
    );
  }

  // Valid HTTPS URLs (including explicit :443)
  assert.equal(validateUrlSyntax('https://yearly.click/quiz/').hostname, 'yearly.click');
  assert.equal(validateUrlSyntax('https://yearly.click:443/').hostname, 'yearly.click');
});

test('isBlockedIp blocks IPv4 loopback, RFC1918, link-local, unspecified, CGNAT, and reserved ranges', () => {
  const blockedIpv4 = [
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.254',
    '100.64.0.1',
    '100.127.255.254',
    '127.0.0.1',
    '127.0.0.2',
    '127.255.255.254',
    '169.254.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.0.1',
    '192.168.1.42',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
  ];
  for (const ip of blockedIpv4) {
    assert.equal(isBlockedIp(ip), true, `Expected IPv4 ${ip} to be blocked`);
  }

  const allowedIpv4 = ['1.1.1.1', '8.8.8.8', '172.15.255.254', '172.32.0.1', '185.199.108.153'];
  for (const ip of allowedIpv4) {
    assert.equal(isBlockedIp(ip), false, `Expected public IPv4 ${ip} to be allowed`);
  }
});

test('isBlockedIp blocks IPv6 loopback, unspecified, ULA, link-local, and IPv4-mapped IPv6 ranges', () => {
  const blockedIpv6 = [
    '::',
    '0:0:0:0:0:0:0:0',
    '::1',
    '0:0:0:0:0:0:0:1',
    '[::1]',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    'fe80::1%eth0',
    'febf::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '::ffff:8.8.8.8',
    '0:0:0:0:0:ffff:127.0.0.1',
    '64:ff9b::127.0.0.1',
    '2001:db8::1',
  ];
  for (const ip of blockedIpv6) {
    assert.equal(isBlockedIp(ip), true, `Expected IPv6 ${ip} to be blocked`);
  }

  const allowedIpv6 = ['2606:4700:4700::1111', '2001:4860:4860::8888'];
  for (const ip of allowedIpv6) {
    assert.equal(isBlockedIp(ip), false, `Expected public IPv6 ${ip} to be allowed`);
  }
});

test('isBlockedHostname blocks localhost and cloud metadata hostnames', () => {
  const blocked = [
    'localhost',
    'localhost.',
    'sub.localhost',
    'metadata.google.internal',
    'metadata.google.internal.',
    'metadata.goog',
    'metadata',
    'service.internal',
    'printer.local',
  ];
  for (const host of blocked) {
    assert.equal(isBlockedHostname(host), true, `Expected hostname ${host} to be blocked`);
  }

  assert.equal(isBlockedHostname('yearly.click'), false);
  assert.equal(isBlockedHostname('www.yearly.click'), false);
  assert.equal(isBlockedHostname('chromewebstore.google.com'), false);
});

test('resolveSiteAuditUrl restricts audit_yearly_site to configured siteBaseUrl origin', () => {
  assert.deepEqual(getAllowedSiteHosts('https://yearly.click').sort(), [
    'www.yearly.click',
    'yearly.click',
  ]);

  assert.equal(
    resolveSiteAuditUrl('/', 'https://yearly.click').toString(),
    'https://yearly.click/',
  );
  assert.equal(
    resolveSiteAuditUrl('/quiz/', 'https://yearly.click').toString(),
    'https://yearly.click/quiz/',
  );
  assert.equal(
    resolveSiteAuditUrl('privacy.html', 'https://yearly.click').toString(),
    'https://yearly.click/privacy.html',
  );
  assert.equal(
    resolveSiteAuditUrl('https://www.yearly.click/terms.html', 'https://yearly.click').toString(),
    'https://www.yearly.click/terms.html',
  );

  const disallowed = [
    'https://example.com/',
    'https://evil.yearly.click/',
    '//evil.com/path',
    '/\\evil.com/path',
    'http://yearly.click/',
    'http://127.0.0.1:8080/internal-probe',
    'https://169.254.169.254/',
    'https://user:pass@yearly.click/',
    'https://yearly.click:8443/',
  ];
  for (const input of disallowed) {
    assert.throws(
      () => resolveSiteAuditUrl(input, 'https://yearly.click'),
      UrlValidationError,
      `Expected resolveSiteAuditUrl to reject: ${input}`,
    );
  }
});

test('resolveAndValidateUrl rejects hostnames resolving to any private, loopback, or IPv4-mapped IPv6 address', async () => {
  const mixedDns = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '127.0.0.1', family: 4 },
  ];
  await assert.rejects(
    () => resolveAndValidateUrl('https://rebind.example/', { dnsLookup: mixedDns }),
    UrlValidationError,
  );

  const mappedV6Dns = async () => [{ address: '::ffff:169.254.169.254', family: 6 }];
  await assert.rejects(
    () => resolveAndValidateUrl('https://mapped.example/', { dnsLookup: mappedV6Dns }),
    UrlValidationError,
  );

  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const ok = await resolveAndValidateUrl('https://yearly.click/', { dnsLookup: publicDns });
  assert.equal(ok.url.hostname, 'yearly.click');
  assert.equal(ok.resolvedAddresses[0].address, '185.199.108.153');
});

test('safeFetch follows valid HTTPS redirects and blocks redirects to private IPs, metadata, or >5 hops', async () => {
  const publicDns = async (host) => {
    if (host === 'private-rebind.example') {
      return [{ address: '10.0.0.5', family: 4 }];
    }
    return [{ address: '185.199.108.153', family: 4 }];
  };

  // 1. Safe 1-hop HTTPS redirect succeeds
  const fetchedUrls = [];
  const okFetch = async (url, init) => {
    assert.equal(init.redirect, 'manual');
    fetchedUrls.push(url);
    if (url === 'https://yearly.click/old') {
      return new Response(null, {
        status: 301,
        headers: { location: 'https://www.yearly.click/new' },
      });
    }
    return new Response('<title>Yearly</title>', { status: 200 });
  };

  const okRes = await safeFetch('https://yearly.click/old', {
    allowedHosts: ['yearly.click', 'www.yearly.click'],
    dnsLookup: publicDns,
    fetchImpl: okFetch,
  });
  assert.equal(okRes.response.status, 200);
  assert.equal(okRes.finalUrl, 'https://www.yearly.click/new');
  assert.equal(okRes.redirectCount, 1);
  assert.deepEqual(fetchedUrls, ['https://yearly.click/old', 'https://www.yearly.click/new']);

  // 2. 302 redirect to loopback 127.0.0.1 is blocked before second hop is fetched
  let blockedTargetHits = 0;
  const redirectToLoopback = async (url) => {
    if (url.includes('127.0.0.1')) {
      blockedTargetHits += 1;
      return new Response('SECRET', { status: 200 });
    }
    return new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1:9999/internal-probe' },
    });
  };
  await assert.rejects(
    () =>
      safeFetch('https://partner.example/start', {
        dnsLookup: publicDns,
        fetchImpl: redirectToLoopback,
      }),
    UrlValidationError,
  );
  assert.equal(blockedTargetHits, 0);

  // 3. 302 redirect to hostname resolving to RFC1918 IP is blocked before second hop
  let privateHits = 0;
  const redirectToPrivate = async (url) => {
    if (url.includes('private-rebind.example')) {
      privateHits += 1;
      return new Response('PRIVATE', { status: 200 });
    }
    return new Response(null, {
      status: 302,
      headers: { location: 'https://private-rebind.example/secret' },
    });
  };
  await assert.rejects(
    () =>
      safeFetch('https://partner.example/start', {
        dnsLookup: publicDns,
        fetchImpl: redirectToPrivate,
      }),
    UrlValidationError,
  );
  assert.equal(privateHits, 0);

  // 4. Exceeding max 5 redirect hops fails closed
  let hopCounter = 0;
  const infiniteRedirect = async () => {
    hopCounter += 1;
    return new Response(null, {
      status: 302,
      headers: { location: `https://partner.example/hop-${hopCounter}` },
    });
  };
  await assert.rejects(
    () =>
      safeFetch('https://partner.example/hop-0', {
        dnsLookup: publicDns,
        fetchImpl: infiniteRedirect,
      }),
    /too many redirects/i,
  );
  assert.equal(hopCounter, 6);
});

test('auditYearlySite and checkExternalUrls block SSRF redirects and off-origin pivots', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  let evilHits = 0;

  const mockFetch = async (url) => {
    if (url.includes('evil.example') || url.includes('127.0.0.1')) {
      evilHits += 1;
      return new Response('<title>PWNED</title>', { status: 200 });
    }
    if (url === 'https://yearly.click/redirect-offsite') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example/steal' },
      });
    }
    if (url === 'https://partner.example/redirect-loopback') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://127.0.0.1/internal-probe' },
      });
    }
    return new Response('<title>Yearly Home</title>', { status: 200 });
  };

  const auditRes = await auditYearlySite(['/', '/redirect-offsite', 'https://evil.example/'], {
    dnsLookup: publicDns,
    fetchImpl: mockFetch,
  });
  assert.equal(auditRes.pages[0].ok, true);
  assert.equal(auditRes.pages[0].title, 'Yearly Home');
  assert.equal(auditRes.pages[1].ok, false);
  assert.equal(auditRes.pages[1].blocked, true);
  assert.equal(auditRes.pages[2].ok, false);
  assert.equal(auditRes.pages[2].blocked, true);

  const checkRes = await checkExternalUrls(
    ['https://partner.example/redirect-loopback', 'http://169.254.169.254/latest/meta-data/'],
    { dnsLookup: publicDns, fetchImpl: mockFetch },
  );
  assert.equal(checkRes.results[0].ok, false);
  assert.equal(checkRes.results[0].blocked, true);
  assert.equal(checkRes.results[1].ok, false);
  assert.equal(checkRes.results[1].blocked, true);
  assert.equal(evilHits, 0);
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const LOOPBACK_RESOLVED = [{ address: '127.0.0.1', family: 4 }];

function createSelfSignedCert(hostname = 'yearly.click') {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-url-guard-tls-'));
  const keyPath = path.join(tempDir, 'key.pem');
  const certPath = path.join(tempDir, 'cert.pem');
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        `/CN=${hostname}`,
        '-addext',
        `subjectAltName=DNS:${hostname}`,
      ],
      { stdio: 'ignore' },
    );
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function startLocalHttpsServer(handler) {
  const { key, cert } = createSelfSignedCert('yearly.click');
  const server = https.createServer({ key, cert }, handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    server,
    port,
    ca: cert,
    url: (pathname = '/') => new URL(`https://yearly.click:${port}${pathname}`),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

test('pinnedHttpsFetch sends default Accept-Encoding (br, gzip, deflate) and decompresses br, gzip, x-gzip, deflate, chained, identity, and raw responses', async (t) => {
  const receivedAcceptEncodings = [];
  const sampleHtml = '<!doctype html><html><head><title>Yearly Compression Test</title></head><body>' +
    '<p>Hello from Yearly compressed transport!</p>'.repeat(50) +
    '</body></html>';
  const rawBuffer = Buffer.from(sampleHtml, 'utf8');

  const srv = await startLocalHttpsServer((req, res) => {
    receivedAcceptEncodings.push({ path: req.url, header: req.headers['accept-encoding'] });

    if (req.url === '/br') {
      const body = brotliCompressSync(rawBuffer);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'br',
        'Content-Length': String(body.length),
      });
      res.end(body);
      return;
    }

    if (req.url === '/gzip') {
      const body = gzipSync(rawBuffer);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'gzip',
        'Content-Length': String(body.length),
      });
      res.end(body);
      return;
    }

    if (req.url === '/x-gzip') {
      const body = gzipSync(rawBuffer);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'x-gzip',
        'Content-Length': String(body.length),
      });
      res.end(body);
      return;
    }

    if (req.url === '/deflate') {
      const body = deflateSync(rawBuffer);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'deflate',
        'Content-Length': String(body.length),
      });
      res.end(body);
      return;
    }

    if (req.url === '/chained') {
      // RFC 9110: gzip applied first, then br applied second -> decode br first, then gzip.
      const body = brotliCompressSync(gzipSync(rawBuffer));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'identity, gzip, br',
        'Content-Length': String(body.length),
      });
      res.end(body);
      return;
    }

    if (req.url === '/identity') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'identity',
        'Content-Length': String(rawBuffer.length),
      });
      res.end(rawBuffer);
      return;
    }

    if (req.url === '/unrecognized') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'zstd',
        'Content-Length': String(rawBuffer.length),
      });
      res.end(rawBuffer);
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(rawBuffer.length),
    });
    res.end(rawBuffer);
  });
  t.after(() => srv.close());

  for (const route of ['/br', '/gzip', '/x-gzip', '/deflate', '/chained']) {
    const resp = await pinnedHttpsFetch(srv.url(route), LOOPBACK_RESOLVED, { ca: srv.ca });
    assert.equal(resp.status, 200, `Expected 200 for ${route}`);
    assert.equal(
      resp.headers.get('content-encoding'),
      null,
      `Expected content-encoding header stripped for ${route}`,
    );
    assert.equal(
      resp.headers.get('content-length'),
      null,
      `Expected content-length header stripped for ${route}`,
    );
    const decoded = await resp.text();
    assert.equal(decoded, sampleHtml, `Expected decoded body to match original HTML for ${route}`);
  }

  // Regression check: default Accept-Encoding advertises br, gzip, and deflate.
  assert.ok(receivedAcceptEncodings.length >= 5);
  for (const entry of receivedAcceptEncodings) {
    assert.ok(
      typeof entry.header === 'string',
      `Expected Accept-Encoding header to be sent for ${entry.path}`,
    );
    const tokens = entry.header.split(',').map((token) => token.trim().toLowerCase());
    assert.ok(tokens.includes('br'), `Expected default Accept-Encoding to include br (${entry.header})`);
    assert.ok(
      tokens.includes('gzip'),
      `Expected default Accept-Encoding to include gzip (${entry.header})`,
    );
    assert.ok(
      tokens.includes('deflate'),
      `Expected default Accept-Encoding to include deflate (${entry.header})`,
    );
  }

  // identity, uncompressed, and unrecognized encodings pass through without stripping headers
  const identityResp = await pinnedHttpsFetch(srv.url('/identity'), LOOPBACK_RESOLVED, {
    ca: srv.ca,
  });
  assert.equal(identityResp.headers.get('content-encoding'), 'identity');
  assert.equal(identityResp.headers.get('content-length'), String(rawBuffer.length));
  assert.equal(await identityResp.text(), sampleHtml);

  const rawResp = await pinnedHttpsFetch(srv.url('/raw'), LOOPBACK_RESOLVED, { ca: srv.ca });
  assert.equal(rawResp.headers.get('content-encoding'), null);
  assert.equal(rawResp.headers.get('content-length'), String(rawBuffer.length));
  assert.equal(await rawResp.text(), sampleHtml);

  const unrecognizedResp = await pinnedHttpsFetch(srv.url('/unrecognized'), LOOPBACK_RESOLVED, {
    ca: srv.ca,
  });
  assert.equal(unrecognizedResp.headers.get('content-encoding'), 'zstd');
  assert.equal(unrecognizedResp.headers.get('content-length'), String(rawBuffer.length));
  assert.equal(await unrecognizedResp.text(), sampleHtml);
});

test('pinnedHttpsFetch respects caller Accept-Encoding overrides and returns null body for HEAD, redirects, and 204', async (t) => {
  const seenHeaders = [];
  const srv = await startLocalHttpsServer((req, res) => {
    seenHeaders.push({
      method: req.method,
      path: req.url,
      acceptEncoding: req.headers['accept-encoding'],
    });

    if (req.url === '/redirect') {
      res.writeHead(302, {
        Location: 'https://yearly.click/final',
        'Content-Encoding': 'gzip',
      });
      res.end();
      return;
    }

    if (req.url === '/no-content') {
      res.writeHead(204, { 'Content-Encoding': 'gzip' });
      res.end();
      return;
    }

    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Type': 'text/html',
        'Content-Encoding': 'br',
        'Content-Length': '1234',
      });
      res.end();
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });
  t.after(() => srv.close());

  // Title-case override
  const r1 = await pinnedHttpsFetch(srv.url('/override-1'), LOOPBACK_RESOLVED, {
    headers: { 'Accept-Encoding': 'identity' },
    ca: srv.ca,
  });
  assert.equal(await r1.text(), 'ok');

  // Lowercase override (case-insensitive match)
  const r2 = await pinnedHttpsFetch(srv.url('/override-2'), LOOPBACK_RESOLVED, {
    headers: { 'accept-encoding': 'gzip' },
    ca: srv.ca,
  });
  assert.equal(await r2.text(), 'ok');

  assert.equal(seenHeaders[0].acceptEncoding, 'identity');
  assert.equal(seenHeaders[1].acceptEncoding, 'gzip');

  // HEAD, 302 redirect, and 204 return null body without decompression
  const headResp = await pinnedHttpsFetch(srv.url('/head'), LOOPBACK_RESOLVED, {
    method: 'HEAD',
    ca: srv.ca,
  });
  assert.equal(headResp.status, 200);
  assert.equal(headResp.body, null);
  assert.equal(headResp.headers.get('content-encoding'), 'br');

  const redirectResp = await pinnedHttpsFetch(srv.url('/redirect'), LOOPBACK_RESOLVED, {
    ca: srv.ca,
  });
  assert.equal(redirectResp.status, 302);
  assert.equal(redirectResp.body, null);
  assert.equal(redirectResp.headers.get('location'), 'https://yearly.click/final');

  const noContentResp = await pinnedHttpsFetch(srv.url('/no-content'), LOOPBACK_RESOLVED, {
    ca: srv.ca,
  });
  assert.equal(noContentResp.status, 204);
  assert.equal(noContentResp.body, null);
});

test('pinnedHttpsFetch cancels compressed streams cleanly and rejects corrupt compressed payloads without crashing Node', async (t) => {
  let streamClosedOnServer = false;
  let serverCloseResolver;
  const serverClosePromise = new Promise((resolve) => {
    serverCloseResolver = resolve;
  });

  const srv = await startLocalHttpsServer((req, res) => {
    if (req.url === '/slow-gzip') {
      const firstChunk = gzipSync(Buffer.from('a'.repeat(4096))).subarray(0, 20);
      res.writeHead(200, {
        'Content-Type': 'text/plain',
        'Content-Encoding': 'gzip',
      });
      res.write(firstChunk);
      res.on('close', () => {
        streamClosedOnServer = true;
        serverCloseResolver();
      });
      return;
    }

    if (req.url === '/corrupt-gzip') {
      res.writeHead(200, { 'Content-Encoding': 'gzip' });
      res.end(Buffer.from('this is definitely not valid gzip data'));
      return;
    }

    if (req.url === '/corrupt-br') {
      res.writeHead(200, { 'Content-Encoding': 'br' });
      res.end(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x00, 0x11, 0x22, 0x33]));
      return;
    }

    if (req.url === '/truncated-gzip') {
      const fullGzip = gzipSync(Buffer.from('hello world '.repeat(200)));
      res.writeHead(200, { 'Content-Encoding': 'gzip' });
      res.end(fullGzip.subarray(0, Math.floor(fullGzip.length / 2)));
      return;
    }

    if (req.url === '/corrupt-deflate') {
      res.writeHead(200, { 'Content-Encoding': 'deflate' });
      res.end(Buffer.from('not valid deflate payload'));
      return;
    }

    if (req.url === '/corrupt-chained') {
      // Valid brotli outer layer wrapping corrupt gzip inner payload
      res.writeHead(200, { 'Content-Encoding': 'gzip, br' });
      res.end(brotliCompressSync(Buffer.from('not valid gzip inside brotli')));
      return;
    }

    res.writeHead(404);
    res.end();
  });
  t.after(() => srv.close());

  // 1. Canceling resp.body tears down decoder and closes the underlying socket on the server.
  const cancelResp = await pinnedHttpsFetch(srv.url('/slow-gzip'), LOOPBACK_RESOLVED, {
    ca: srv.ca,
  });
  assert.equal(cancelResp.status, 200);
  await cancelResp.body.cancel();
  await Promise.race([
    serverClosePromise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Server socket did not close after resp.body.cancel()')), 2000),
    ),
  ]);
  assert.equal(streamClosedOnServer, true);

  // 2. Corrupt and truncated compressed payloads reject resp.text() cleanly.
  for (const route of [
    '/corrupt-gzip',
    '/corrupt-br',
    '/truncated-gzip',
    '/corrupt-deflate',
    '/corrupt-chained',
  ]) {
    const resp = await pinnedHttpsFetch(srv.url(route), LOOPBACK_RESOLVED, { ca: srv.ca });
    await assert.rejects(
      () => resp.text(),
      (err) => err instanceof Error,
      `Expected resp.text() to reject cleanly for ${route}`,
    );
  }
});

test('benchmark: pinnedHttpsFetch cuts wire bytes across all 9 docs/ HTML pages with byte-identical output', async (t) => {
  const docsPages = [
    { route: '/', file: 'docs/index.html', inDefaultFour: true },
    { route: '/quiz/', file: 'docs/quiz/index.html', inDefaultFour: true },
    { route: '/privacy.html', file: 'docs/privacy.html', inDefaultFour: true },
    { route: '/terms.html', file: 'docs/terms.html', inDefaultFour: true },
    { route: '/support.html', file: 'docs/support.html', inDefaultFour: false },
    {
      route: '/google-calendar-birthday-reminders/',
      file: 'docs/google-calendar-birthday-reminders/index.html',
      inDefaultFour: false,
    },
    {
      route: '/how-to-never-forget-birthdays/',
      file: 'docs/how-to-never-forget-birthdays/index.html',
      inDefaultFour: false,
    },
    {
      route: '/send-flowers-from-google-calendar/',
      file: 'docs/send-flowers-from-google-calendar/index.html',
      inDefaultFour: false,
    },
    {
      route: '/yearly-vs-calendar-reminders-and-florists/',
      file: 'docs/yearly-vs-calendar-reminders-and-florists/index.html',
      inDefaultFour: false,
    },
  ];

  const pageContentByRoute = new Map();
  for (const page of docsPages) {
    pageContentByRoute.set(page.route, fs.readFileSync(path.join(REPO_ROOT, page.file)));
  }

  let preferredServerEncoding = 'br';
  let wireBytesCounter = 0;

  const srv = await startLocalHttpsServer((req, res) => {
    const raw = pageContentByRoute.get(req.url);
    if (!raw) {
      res.writeHead(404);
      res.end('not found');
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
    let payload = raw;
    const headers = { 'Content-Type': 'text/html; charset=utf-8' };

    if (preferredServerEncoding === 'br' && acceptEncoding.includes('br')) {
      payload = brotliCompressSync(raw);
      headers['Content-Encoding'] = 'br';
    } else if (preferredServerEncoding === 'gzip' && acceptEncoding.includes('gzip')) {
      payload = gzipSync(raw);
      headers['Content-Encoding'] = 'gzip';
    }

    headers['Content-Length'] = String(payload.length);
    wireBytesCounter += payload.length;
    res.writeHead(200, headers);
    res.end(payload);
  });
  t.after(() => srv.close());

  const runPass = async (mode) => {
    preferredServerEncoding = mode;
    let totalWire = 0;
    let defaultFourWire = 0;

    for (const page of docsPages) {
      wireBytesCounter = 0;
      const resp = await pinnedHttpsFetch(srv.url(page.route), LOOPBACK_RESOLVED, {
        headers: mode === 'identity' ? { 'Accept-Encoding': 'identity' } : {},
        ca: srv.ca,
      });
      assert.equal(resp.status, 200);
      const html = await resp.text();
      assert.equal(
        html,
        pageContentByRoute.get(page.route).toString('utf8'),
        `Expected byte-identical HTML for ${page.route} in ${mode} mode`,
      );
      totalWire += wireBytesCounter;
      if (page.inDefaultFour) {
        defaultFourWire += wireBytesCounter;
      }
    }

    return { totalWire, defaultFourWire };
  };

  const beforeRaw = await runPass('identity');
  const afterGzip = await runPass('gzip');
  const afterBrotli = await runPass('br');

  assert.ok(beforeRaw.totalWire > 500_000, `Expected 9 raw docs pages > 500KB, got ${beforeRaw.totalWire}`);
  assert.ok(
    afterGzip.totalWire < beforeRaw.totalWire * 0.25,
    `Expected gzip wire bytes (${afterGzip.totalWire}) to save >75% vs raw (${beforeRaw.totalWire})`,
  );
  assert.ok(
    afterBrotli.totalWire < afterGzip.totalWire && afterBrotli.totalWire < beforeRaw.totalWire * 0.20,
    `Expected brotli wire bytes (${afterBrotli.totalWire}) to beat gzip (${afterGzip.totalWire}) and save >80% vs raw (${beforeRaw.totalWire})`,
  );
  assert.ok(
    afterGzip.defaultFourWire <= 55_100,
    `Expected 4-page gzip wire bytes (${afterGzip.defaultFourWire}) <= 55,100`,
  );
  assert.ok(
    afterBrotli.defaultFourWire <= 43_533,
    `Expected 4-page brotli wire bytes (${afterBrotli.defaultFourWire}) <= 43,533`,
  );
});
