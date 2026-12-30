import assert from 'node:assert/strict';
import test from 'node:test';
import { auditYearlySite } from './src/analytics_client.mjs';
import { checkExternalUrls } from './src/github_ops_client.mjs';
import {
  getAllowedSiteHosts,
  isBlockedHostname,
  isBlockedIp,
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
