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
});
