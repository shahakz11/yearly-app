import * as fs from 'fs';
import * as path from 'path';

const PiiRedactor = require('../piiRedactor.js');

describe('Shared PII Redaction Pipeline (shared/piiRedactor.js)', () => {
  it('maintains byte-identical parity across shared/, gas/, and extension/core/', () => {
    const root = path.resolve(__dirname, '../..');
    const sharedBuf = fs.readFileSync(path.join(root, 'shared/piiRedactor.js'));
    const gasBuf = fs.readFileSync(path.join(root, 'gas/PiiRedactor.js'));
    const extBuf = fs.readFileSync(path.join(root, 'extension/core/piiRedactor.js'));

    expect(gasBuf.equals(sharedBuf)).toBe(true);
    expect(extBuf.equals(sharedBuf)).toBe(true);
  });

  it('redacts emails, phone numbers, query URLs, and celebration event titles from strings', () => {
    const input =
      "Failed enriching Sarah Connor's Birthday for sarah.connor@example.com (+1 555-867-5309) at https://calendar.google.com/calendar/u/0/r/eventedit/123?eid=secretToken#frag";
    const redacted = PiiRedactor.redactString(input);

    expect(redacted).not.toContain('Sarah Connor');
    expect(redacted).not.toContain('sarah.connor@example.com');
    expect(redacted).not.toContain('555-867-5309');
    expect(redacted).not.toContain('eid=secretToken');
    expect(redacted).not.toContain('#frag');
    expect(redacted).toContain('[REDACTED_EMAIL]');
    expect(redacted).toContain('[REDACTED_PHONE]');
    expect(redacted).toContain('[REDACTED_URL]');
    expect(redacted).toContain('[REDACTED_EVENT_TITLE]');
  });

  it('sanitizes URLs to origin + pathname without query parameters or hash fragments', () => {
    expect(
      PiiRedactor.sanitizeUrl(
        'https://calendar.google.com/calendar/u/0/r/week?pli=1&eid=abc#section'
      )
    ).toBe('https://calendar.google.com/calendar/u/0/r/week');

    expect(PiiRedactor.sanitizeUrl('https://yearly.click/quiz?utm_source=ig#top')).toBe(
      'https://yearly.click/quiz'
    );

    expect(PiiRedactor.sanitizeUrl('')).toBe('unknown');
  });

  it('redacts sensitive metadata keys and cross-scrubs extracted values from message and stack', () => {
    const entry = {
      traceId: 'abcd1234',
      timestamp: '2026-10-15T12:34:56.789Z',
      severity: 'ERROR',
      component: 'AddOn',
      message: 'Could not enrich event for Elena Rostova (elena@example.com)',
      meta: {
        recipientName: 'Elena Rostova',
        eventTitle: "Elena Rostova's 30th Birthday",
        email: 'elena@example.com',
        token: 'super-secret-token',
        durationMs: 245,
        confidence: 0.95,
      },
      error: {
        name: 'Error',
        message: 'Failed on Elena Rostova at https://calendar.google.com/calendar/r?eid=xyz',
        stack: 'Error: Failed on Elena Rostova\n    at enrich (AddOn.js:10:5)',
      },
    };

    const redacted = PiiRedactor.redactEntry(entry);

    expect(redacted.traceId).toBe('abcd1234');
    expect(redacted.timestamp).toBe('2026-10-15T12:34:56.789Z');
    expect(redacted.meta.durationMs).toBe(245);
    expect(redacted.meta.confidence).toBe(0.95);
    expect(redacted.meta.recipientName).toBe('[REDACTED_NAME]');
    expect(redacted.meta.eventTitle).toBe('[REDACTED_TITLE]');
    expect(redacted.meta.email).toBe('[REDACTED_EMAIL]');
    expect(redacted.meta.token).toBe('[REDACTED_SECRET]');

    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('Elena Rostova');
    expect(serialized).not.toContain('elena@example.com');
    expect(serialized).not.toContain('super-secret-token');
    expect(serialized).not.toContain('eid=xyz');
  });

  it('handles circular references safely without throwing', () => {
    const circular: any = { recipientName: 'Alice', safeCount: 3 };
    circular.self = circular;

    const redacted = PiiRedactor.redactObject(circular);
    expect(redacted.recipientName).toBe('[REDACTED_NAME]');
    expect(redacted.safeCount).toBe(3);
    expect(redacted.self).toBe('[Circular]');
  });

  it('scrubs recipient profile notes, interest tags, and profile maps in logs and diagnostic exports', () => {
    const entry = {
      traceId: 'prof9999',
      timestamp: '2026-10-18T10:00:00.000Z',
      severity: 'INFO',
      component: 'Popup',
      message:
        'Saved profile for Sarah Chen with tag Peonies and note Loves oat lattes and yellow lilies',
      meta: {
        recipientKey: 'sarah chen',
        giftNotes: 'Loves oat lattes and yellow lilies',
        tags: ['Peonies', 'Pour-over coffee'],
        recipientProfiles: {
          'sarah chen': {
            tone: 'fun',
            relationship: 'family',
            notes: 'Prefers experiences over mugs',
            tags: ['Yellow lilies'],
          },
        },
        profileCount: 1,
      },
    };

    const redacted = PiiRedactor.redactEntry(entry);
    expect(redacted.meta.recipientKey).toBe('[REDACTED_NAME]');
    expect(redacted.meta.giftNotes).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.tags).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.recipientProfiles).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.profileCount).toBe(1);

    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('Sarah Chen');
    expect(serialized).not.toContain('sarah chen');
    expect(serialized).not.toContain('Peonies');
    expect(serialized).not.toContain('Pour-over coffee');
    expect(serialized).not.toContain('Loves oat lattes');
    expect(serialized).not.toContain('Yellow lilies');
    expect(serialized).not.toContain('Prefers experiences over mugs');
  });

  it('scrubs Google OAuth2 ya29.* tokens, Bearer headers, JWTs, and raw access_token/refresh_token bodies', () => {
    const oauthToken = 'ya29.a0AfH6SMBx9K8mN2pQ5rT7vW1xY3zA4bC6dE8fG0hI';
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwiZW1haWwiOiJ1c2VyQGV4YW1wbGUuY29tIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    const refreshToken = '1//0gXYZ9876543210abcdef';

    const oauthLog = PiiRedactor.redactString(`OAuth failure with token ${oauthToken}.`);
    expect(oauthLog).toBe('OAuth failure with token [REDACTED_SECRET].');
    expect(oauthLog).not.toContain('ya29.');

    const bearerJwtLog = PiiRedactor.redactString(`Authorization: Bearer ${jwt}`);
    expect(bearerJwtLog).toBe('Authorization: Bearer [REDACTED_SECRET]');
    expect(bearerJwtLog).not.toContain('eyJhbGci');

    const bearerOpaqueLog = PiiRedactor.redactString('Header Bearer tok_live_9876543210abcdef');
    expect(bearerOpaqueLog).toBe('Header Bearer [REDACTED_SECRET]');
    expect(bearerOpaqueLog).not.toContain('tok_live_9876543210abcdef');

    const bareJwtLog = PiiRedactor.redactString(`Decoded payload from ${jwt} failed`);
    expect(bareJwtLog).toBe('Decoded payload from [REDACTED_SECRET] failed');
    expect(bareJwtLog).not.toContain('eyJhbGci');

    const formBodyLog = PiiRedactor.redactString(
      `POST /token body: access_token=${oauthToken}&refresh_token=${refreshToken}&token_type=Bearer`
    );
    expect(formBodyLog).toBe(
      'POST /token body: access_token=[REDACTED_SECRET]&refresh_token=[REDACTED_SECRET]&token_type=Bearer'
    );
    expect(formBodyLog).not.toContain(oauthToken);
    expect(formBodyLog).not.toContain(refreshToken);

    const jsonBodyLog = PiiRedactor.redactString(
      `{"access_token": "${oauthToken}", "refresh_token": "${refreshToken}", "expires_in": 3600}`
    );
    expect(jsonBodyLog).not.toContain(oauthToken);
    expect(jsonBodyLog).not.toContain(refreshToken);
    expect(jsonBodyLog).toContain('[REDACTED_SECRET]');
    expect(jsonBodyLog).toContain('"expires_in": 3600');

    // Structured object keys for access_token / refresh_token
    const objRedacted = PiiRedactor.redactObject({
      access_token: 'short-tok',
      refresh_token: 'short-ref',
      status: 200,
    });
    expect(objRedacted.access_token).toBe('[REDACTED_SECRET]');
    expect(objRedacted.refresh_token).toBe('[REDACTED_SECRET]');
    expect(objRedacted.status).toBe(200);
  });

  it('captures multi-word unquoted names in KV_NAME_RE up to delimiters without leaking surnames', () => {
    expect(PiiRedactor.redactString('recipient: Sarah Connor, celebrant=Juan Carlos Mendez')).toBe(
      'recipient:[REDACTED_NAME], celebrant=[REDACTED_NAME]'
    );

    expect(PiiRedactor.redactString('recipient: Sarah Connor | traceId=abc123')).toBe(
      'recipient:[REDACTED_NAME] | traceId=abc123'
    );

    expect(PiiRedactor.redactString('{recipientName: Elena Maria Rostova}')).toBe(
      '{recipientName:[REDACTED_NAME]}'
    );

    expect(PiiRedactor.redactString('[celebrantName=Jean Luc Picard]')).toBe(
      '[celebrantName=[REDACTED_NAME]]'
    );

    expect(PiiRedactor.redactString('(recipient: Maria Garcia); status=ok')).toBe(
      '(recipient:[REDACTED_NAME]); status=ok'
    );

    expect(PiiRedactor.redactString('recipient: Sarah Connor\nstatus=200')).toBe(
      'recipient:[REDACTED_NAME]\nstatus=200'
    );

    // Idempotent on already-redacted output
    const once = PiiRedactor.redactString('recipient: Sarah Connor, celebrant=Juan Carlos Mendez');
    expect(PiiRedactor.redactString(once)).toBe(once);
  });

  it('scrubs multilingual celebration titles across es, fr, de, it, pt, and he locales', () => {
    const cases: Array<{ input: string; leaked: string[] }> = [
      // Spanish
      { input: 'Failed syncing Cumpleaños de Valentina', leaked: ['Valentina'] },
      { input: 'Event Cumple de Carlos Mendez, status=500', leaked: ['Carlos', 'Mendez'] },
      { input: 'Aniversario de bodas de Ana y Luis', leaked: ['Ana', 'Luis'] },
      // French
      { input: 'Sync error on Anniversaire de Camille', leaked: ['Camille'] },
      { input: "Sync error on Anniversaire d'Antoine", leaked: ['Antoine'] },
      { input: 'Anniversaire de mariage de Claire et Paul', leaked: ['Claire', 'Paul'] },
      { input: 'Joyeux anniversaire Léa', leaked: ['Léa'] },
      { input: 'Départ à la retraite de Marc', leaked: ['Marc'] },
      // German
      { input: 'Error on Geburtstag von Max Müller', leaked: ['Max', 'Müller'] },
      { input: 'Annas Geburtstag', leaked: ['Annas'] },
      { input: 'Annas 30. Geburtstag', leaked: ['Annas'] },
      { input: 'Hochzeitstag von Anna und Tom', leaked: ['Anna', 'Tom'] },
      // Italian
      { input: 'Compleanno di Giulia Rossi', leaked: ['Giulia', 'Rossi'] },
      { input: 'Buon compleanno Matteo!', leaked: ['Matteo'] },
      { input: 'Anniversario di Marco e Sara', leaked: ['Marco', 'Sara'] },
      // Portuguese
      { input: 'Aniversário de João Silva', leaked: ['João', 'Silva'] },
      { input: 'Aniversário da Maria Oliveira', leaked: ['Maria', 'Oliveira'] },
      // Hebrew
      { input: 'יום הולדת 40 לנועה', leaked: ['נועה'] },
      { input: 'יום הולדת לשי בוש', leaked: ['שי', 'בוש'] },
      { input: 'יומולדת של דנה', leaked: ['דנה'] },
      { input: 'יום נישואין של דני ומיכל', leaked: ['דני', 'מיכל'] },
    ];

    for (const tc of cases) {
      const redacted = PiiRedactor.redactString(tc.input);
      expect(redacted).toContain('[REDACTED_EVENT_TITLE]');
      for (const fragment of tc.leaked) {
        expect(redacted).not.toContain(fragment);
      }
    }
  });

  it('preserves non-PII log messages, safe telemetry fields, and runs in linear time on long strings', () => {
    const safeMessages = [
      'Calendar sync completed in 142ms (count=12, locale=fr)',
      'Missing Bearer Token in request headers',
      'Invalid bearer header format detected',
      'Meeting with engineering team on Monday at 10:00',
      'Fetched 5 events from primary calendar',
    ];
    for (const msg of safeMessages) {
      expect(PiiRedactor.redactString(msg)).toBe(msg);
    }

    const longInput = 'status=ok '.repeat(5000) + 'ya29.a0AfH6SMBx9K8mN2pQ5rT7vW1xY3zA4bC6dE8fG0hI';
    const start = Date.now();
    const redacted = PiiRedactor.redactString(longInput);
    const elapsedMs = Date.now() - start;
    expect(redacted).not.toContain('ya29.');
    expect(redacted).toContain('[REDACTED_SECRET]');
    expect(elapsedMs).toBeLessThan(1000);
  });

  it('scrubs delivery zip, floral preferences, thank-you note, and gift name profile keys and cross-scrubs free text', () => {
    const entry = {
      traceId: 'prof-new-1',
      timestamp: '2026-10-20T12:00:00.000Z',
      severity: 'INFO',
      component: 'Popup',
      message:
        'Shipped Sunset Orchids Deluxe to 94107 (zip 10001 / 60611) with No lilies allergic and Happy 40th Mom!',
      meta: {
        deliveryZip: '94107',
        zip: '10001',
        zipCode: '60611',
        floralPreferences: 'No lilies allergic',
        thankYouNote: 'Happy 40th Mom!',
        giftName: 'Sunset Orchids Deluxe',
        itemCount: 3,
      },
      error: {
        name: 'Error',
        message: 'Failed checkout for Sunset Orchids Deluxe to 94107',
        stack: 'Error: Happy 40th Mom!\n    at submit (popup.js:12:4)',
      },
    };

    const redacted = PiiRedactor.redactEntry(entry);
    expect(redacted.meta.deliveryZip).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.zip).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.zipCode).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.floralPreferences).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.thankYouNote).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.giftName).toBe('[REDACTED_PROFILE]');
    expect(redacted.meta.itemCount).toBe(3);

    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('94107');
    expect(serialized).not.toContain('10001');
    expect(serialized).not.toContain('60611');
    expect(serialized).not.toContain('No lilies allergic');
    expect(serialized).not.toContain('Happy 40th Mom!');
    expect(serialized).not.toContain('Sunset Orchids Deluxe');
  });

  it('redacts path-based trackingUrl, reorderUrl, and htmlLink while keeping standard URL_KEYS sanitized', () => {
    const trackingUrl = 'https://track.carrier.example/package/1Z999AA10123456784';
    const reorderUrl = 'https://www.floristone.com/reorder/order-987654321';
    const htmlLink = 'https://www.google.com/calendar/event/abc123privateToken';

    const entry = {
      traceId: 'url-new-1',
      timestamp: '2026-10-20T12:05:00.000Z',
      severity: 'WARN',
      component: 'Storage',
      message: `Links: ${trackingUrl}, ${reorderUrl}, ${htmlLink}`,
      meta: {
        trackingUrl,
        reorderUrl,
        htmlLink,
        url: 'https://calendar.google.com/calendar/u/0/r/week?eid=secret#top',
        href: 'https://yearly.click/quiz?utm_source=ig#section',
        pageUrl: 'https://calendar.google.com/calendar/u/0/r/day?pli=1',
        location: 'https://yearly.click/support.html#faq',
      },
      error: {
        name: 'Error',
        message: `Failed opening ${htmlLink}`,
        stack: `Error: ${trackingUrl}`,
      },
    };

    const redacted = PiiRedactor.redactEntry(entry);
    expect(redacted.meta.trackingUrl).toBe('[REDACTED_URL]');
    expect(redacted.meta.reorderUrl).toBe('[REDACTED_URL]');
    expect(redacted.meta.htmlLink).toBe('[REDACTED_URL]');

    // Standard URL_KEYS still preserve origin + pathname via sanitizeUrl
    expect(redacted.meta.url).toBe('https://calendar.google.com/calendar/u/0/r/week');
    expect(redacted.meta.href).toBe('https://yearly.click/quiz');
    expect(redacted.meta.pageUrl).toBe('https://calendar.google.com/calendar/u/0/r/day');
    expect(redacted.meta.location).toBe('https://yearly.click/support.html');

    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('1Z999AA10123456784');
    expect(serialized).not.toContain('order-987654321');
    expect(serialized).not.toContain('abc123privateToken');
  });

  it('redacts PII in object property names and deterministically disambiguates colliding keys', () => {
    const nested = PiiRedactor.redactObject({
      calendarErrors: {
        'alice@gmail.com': 'timeout',
        'bob@gmail.com': 'rate_limit',
        'carol@gmail.com': 'forbidden',
      },
      safeMetric: 42,
      recipientName: 'David Park',
    });

    expect(nested.safeMetric).toBe(42);
    expect(nested.recipientName).toBe('[REDACTED_NAME]');
    expect(nested.calendarErrors).toEqual({
      '[REDACTED_EMAIL]': 'timeout',
      '[REDACTED_EMAIL]#2': 'rate_limit',
      '[REDACTED_EMAIL]#3': 'forbidden',
    });

    const entry = {
      traceId: 'key-collide-1',
      timestamp: '2026-10-20T12:10:00.000Z',
      severity: 'ERROR',
      component: 'CalendarSync',
      message: 'Sync failed for calendars',
      meta: {
        recipientName: 'Elena Rostova',
        perRecipient: {
          'Elena Rostova': 'retry',
          'alice@example.com': 'http_500',
          'bob@example.com': 'http_503',
        },
      },
      'first@example.com': 'err_a',
      'second@example.com': 'err_b',
      '[REDACTED_EMAIL]#2': 'preexisting',
      'third@example.com': 'err_c',
    };

    const redacted = PiiRedactor.redactEntry(entry);
    expect(redacted.meta.recipientName).toBe('[REDACTED_NAME]');
    expect(redacted.meta.perRecipient).toEqual({
      '[REDACTED_PII]': 'retry',
      '[REDACTED_EMAIL]': 'http_500',
      '[REDACTED_EMAIL]#2': 'http_503',
    });
    expect(redacted['[REDACTED_EMAIL]']).toBe('err_a');
    expect(redacted['[REDACTED_EMAIL]#2']).toBe('err_b');
    expect(redacted['[REDACTED_EMAIL]#2#2']).toBe('preexisting');
    expect(redacted['[REDACTED_EMAIL]#3']).toBe('err_c');

    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('alice@example.com');
    expect(serialized).not.toContain('bob@example.com');
    expect(serialized).not.toContain('first@example.com');
    expect(serialized).not.toContain('second@example.com');
    expect(serialized).not.toContain('third@example.com');
    expect(serialized).not.toContain('Elena Rostova');
  });

  describe.each([
    ['extension/core/piiRedactor.js', require('../../extension/core/piiRedactor.js')],
    ['gas/PiiRedactor.js', require('../../gas/PiiRedactor.js')],
  ])('Synced runtime target parity & branch coverage (%s)', (_label, Redactor) => {
    it('scrubs tokens, unquoted multi-word names, and multilingual titles identically on synced bundles', () => {
      expect(
        Redactor.redactString(
          'Authorization: Bearer ya29.a0AfH6SMBx1234567890, recipient: Sarah Connor, Cumpleaños de Valentina, יום הולדת לשי בוש'
        )
      ).toBe(
        'Authorization: Bearer [REDACTED_SECRET], recipient:[REDACTED_NAME], [REDACTED_EVENT_TITLE], [REDACTED_EVENT_TITLE]'
      );
    });
    it('sanitizes edge-case URLs including non-http protocols, invalid strings, and empty values', () => {
      expect(Redactor.sanitizeUrl(null)).toBe('unknown');
      expect(Redactor.sanitizeUrl('   ')).toBe('unknown');
      const extSanitized = Redactor.sanitizeUrl('chrome-extension://abcdef/popup.html?token=1#sec');
      expect(extSanitized).toMatch(/\/popup\.html$/);
      expect(extSanitized).not.toContain('token=1');
      expect(extSanitized).not.toContain('#sec');
      expect(Redactor.sanitizeUrl('mailto:user@example.com?subject=hi')).toBe(
        'mailto://user@example.com'
      );
      expect(Redactor.sanitizeUrl('not a valid url?secret=1#hash')).toBe('not a valid url');
      expect(Redactor.sanitizeUrl('?onlyquery=1')).toBe('unknown');
    });

    it('redacts null/empty strings and key-value celebrant/title patterns', () => {
      expect(Redactor.redactString(null)).toBe('');
      expect(Redactor.redactString(undefined)).toBe('');
      expect(Redactor.redactString('')).toBe('');
      expect(
        Redactor.redactString('recipientName="Jane Doe", eventTitle=\'Jane Party\'', ['Jane Doe'])
      ).toBe('recipientName=[REDACTED_NAME], eventTitle=[REDACTED_TITLE]');
      expect(Redactor.redactString('Birthday for Marcus Vance')).toBe('[REDACTED_EVENT_TITLE]');
    });

    it('redacts primitives, Dates, nested arrays, deep truncation, phone/url keys, and profile arrays', () => {
      expect(Redactor.redactObject(null)).toBeNull();
      expect(Redactor.redactObject(undefined)).toBeUndefined();
      expect(Redactor.redactObject('email user@example.com')).toBe('email [REDACTED_EMAIL]');
      expect(Redactor.redactObject(42)).toBe(42);

      const d = new Date('2026-10-12T00:00:00.000Z');
      const deep: any = {
        a: { b: { c: { d: { e: { f: { g: { tooDeep: 'secret' } } } } } } },
        when: d,
        phone: '(555) 123-4567',
        pageUrl: 'https://calendar.google.com/calendar/r?eid=123#top',
        items: ['ok', { email: 'nested@example.com' }],
        fn: () => 'ignored',
      };
      const redacted = Redactor.redactObject(deep);
      expect(redacted.when).toBe('2026-10-12T00:00:00.000Z');
      expect(redacted.phone).toBe('[REDACTED_PHONE]');
      expect(redacted.pageUrl).toBe('https://calendar.google.com/calendar/r');
      expect(redacted.items[1].email).toBe('[REDACTED_EMAIL]');
      expect(redacted.a.b.c.d.e.f).toBe('[REDACTED_TRUNCATED]');
      expect(typeof redacted.fn).toBe('string');

      const circular: any = { recipientName: 'Alice' };
      circular.self = circular;
      const circularRedacted = Redactor.redactObject(circular);
      expect(circularRedacted.self).toBe('[Circular]');
    });

    it('handles non-object entries, extra top-level keys, array meta, and minimal error objects in redactEntry', () => {
      expect(Redactor.redactEntry(null)).toBeNull();
      expect(Redactor.redactEntry('raw')).toBe('raw');

      const entry = {
        traceId: 't-1',
        timestamp: '2026-10-15T00:00:00Z',
        surface: 'extension',
        severity: 'WARN',
        durationMs: 12,
        component: 'Popup',
        message: 'Issue with Bob Smith and Sunflower tag at nested object',
        extraSecret: 'top-secret',
        token: 'raw-token',
        meta: {
          tags: ['Sunflower', { recipientName: 'Bob Smith' }],
          list: [{ email: 'bob@example.com' }],
          autogifter_recipient_profiles: {
            'bob smith': { notes: 'Likes jazz' },
          },
        },
        error: {},
      };
      const redacted = Redactor.redactEntry(entry);
      expect(redacted.token).toBe('[REDACTED_SECRET]');
      expect(redacted.error).toEqual({ name: 'Error', message: '', stack: null });
      const serialized = JSON.stringify(redacted);
      expect(serialized).not.toContain('Bob Smith');
      expect(serialized).not.toContain('bob smith');
      expect(serialized).not.toContain('Sunflower');
      expect(serialized).not.toContain('raw-token');
    });
  });
});
