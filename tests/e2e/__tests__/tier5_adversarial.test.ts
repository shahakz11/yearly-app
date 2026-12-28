/**
 * Tier 5: Adversarial Coverage Hardening & Cross-Surface Parity (Shipped Modules)
 */
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { setupMockEnvironment } from '../../extension/helpers/domMock';
import { setupGasGlobals, resetGasGlobals } from '../../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

const sharedCore = require(path.resolve(__dirname, '../../../shared/CoreEngine.js'));
const gasCore = require(path.resolve(__dirname, '../../../gas/CoreEngine.js'));
const extCore = require(path.resolve(__dirname, '../../../extension/core/CoreEngine.js'));
const Observability = require(path.resolve(__dirname, '../../../gas/Observability.js'));

describe('Tier 5: Adversarial Coverage Hardening & Cross-Surface Parity (Shipped Code)', () => {
  beforeEach(() => {
    jest.resetModules();
    resetGasGlobals();
    setupMockEnvironment();
    (global as any).AutoGifterCore = extCore;
  });

  it('maintains byte-identical CoreEngine.js across shared/, gas/, and extension/core/', () => {
    const hash = (rel: string) =>
      crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.resolve(__dirname, rel)))
        .digest('hex');

    const sharedHash = hash('../../../shared/CoreEngine.js');
    expect(hash('../../../gas/CoreEngine.js')).toBe(sharedHash);
    expect(hash('../../../extension/core/CoreEngine.js')).toBe(sharedHash);
  });

  it('handles zero-width characters, BOM, bracketed tags, and punctuation consistently across all 3 surfaces', () => {
    const cases: Array<[string, string]> = [
      ["Sarah\u200B's Birthday 🎂", 'Sarah'],
      ["\uFEFFSarah's Birthday 🎂", 'Sarah'],
      ["Sarah\u200D's Birthday 🎂", 'Sarah'],
      ["Dave\u200B & \u200BAlice's Wedding Anniversary 💍", 'Dave & Alice'],
      ["🎉✨ [VIP] Sarah's 30th Birthday Party!!! 🎂🥂", 'Sarah'],
      ["~*~ Maya's Bday ~*~ 🎈", 'Maya'],
      ['🎁 Happy Birthday, Carlos! 🎂🎉', 'Carlos'],
      ['Cumpleaños de Valentina 🎂', 'Valentina'],
      ['Anniversaire de Luc 💍', 'Luc'],
      ["D'Angelo's Birthday Party 🎂", "D'Angelo"]
    ];

    for (const [title, expectedName] of cases) {
      expect(sharedCore.classifyEvent(title).recipientName).toBe(expectedName);
      expect(gasCore.classifyEvent(title).recipientName).toBe(expectedName);
      expect(extCore.classifyEvent(title).recipientName).toBe(expectedName);
    }
  });

  it('safely encodes special characters and apostrophes in WhatsApp URLs without corrupting query parameters', () => {
    const content = require('../../../extension/content/content.js');
    const modal = content.openGiftModal({
      recipientName: "D'Angelo",
      celebrationType: 'birthday',
      rawTitle: "D'Angelo's Birthday Party 🎂"
    });

    const waHref = modal.querySelector('.autogifter-btn-whatsapp')?.getAttribute('href') || '';
    expect(waHref.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(decodeURIComponent(waHref)).toContain("D'Angelo");
    content.closeGiftModal();
  });

  it('Observability.isAllowedWebhookUrl rejects untrusted domains and allows manifest-whitelisted hosts', () => {
    expect(Observability.isAllowedWebhookUrl('https://chat.googleapis.com/v1/spaces/x/messages')).toBe(true);
    expect(Observability.isAllowedWebhookUrl('https://hooks.slack.com/services/T/B/X')).toBe(true);
    expect(Observability.isAllowedWebhookUrl('https://discord.com/api/webhooks/1/a')).toBe(true);
    expect(Observability.isAllowedWebhookUrl('https://ntfy.sh/yearly-alerts')).toBe(true);
    expect(Observability.isAllowedWebhookUrl('https://evil.example.com/steal')).toBe(false);
    expect(Observability.isAllowedWebhookUrl('javascript:alert(1)')).toBe(false);
  });
});
