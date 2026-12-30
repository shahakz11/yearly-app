const CoreEngine = require('../CoreEngine.js');

describe('CoreEngine.resolveShareGiftContext()', () => {
  afterEach(() => {
    CoreEngine.resetPartnerCredentials();
  });

  const sampleBouquet = {
    id: 'F1-120',
    name: 'Happy Birthday Balloon Bouquet',
    cartUrl: 'https://www.floristone.com/cart.cfm?dcode=F1-120',
  };

  it('returns empty giftLink when includeGiftLink is false even in US Flowers mode', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: false,
      selectedItem: sampleBouquet,
      surface: 'ext_modal',
      occasion: 'birthday',
    });

    expect(ctx.giftLink).toBe('');
    expect(ctx.source).toBe('none');
    expect(ctx.isNorthAmerica).toBe(true);
  });

  it('never returns a raw FloristOne cart URL in North America flowers mode even when includeGiftLink is true', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      selectedItem: sampleBouquet,
      surface: 'ext_modal',
      occasion: 'birthday',
      slot: 'slot1',
    });

    expect(ctx.source).toBe('none');
    expect(ctx.giftLink).toBe('');
    expect(ctx.giftLink).not.toContain('floristone.com');
    expect(ctx.brandName).toBeUndefined();
    expect(ctx.amount).toBeUndefined();
  });

  it('returns empty giftLink in flowers tab for CA/US when no bouquet is selected', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'CA',
      activeTab: 'flowers',
      includeGiftLink: true,
      selectedItem: null,
      surface: 'ext_modal',
    });

    expect(ctx.giftLink).toBe('');
    expect(ctx.source).toBe('none');
    expect(ctx.isNorthAmerica).toBe(true);
  });

  it('never returns a FloristOne URL for non-North-America regions or locales', () => {
    for (const regionOrLocale of ['GLOBAL', 'UK', 'en-GB', 'fr-FR', 'de-DE', 'he-IL']) {
      const ctx = CoreEngine.resolveShareGiftContext({
        locale: regionOrLocale,
        activeTab: 'flowers',
        includeGiftLink: true,
        selectedItem: sampleBouquet,
        surface: 'gas_addon',
      });

      expect(ctx.isNorthAmerica).toBe(false);
      expect(ctx.giftLink).toBe('');
      expect(ctx.giftLink).not.toContain('floristone.com');
      expect(ctx.source).toBe('none');
    }
  });

  it('returns empty giftLink on giftcards tab when no digital partner is enabled (never falls through to FloristOne)', () => {
    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'giftcards',
      includeGiftLink: true,
      digitalPartners: [],
      selectedItem: sampleBouquet,
      surface: 'ext_popup',
    });

    expect(ctx.giftLink).toBe('');
    expect(ctx.giftLink).not.toContain('floristone.com');
    expect(ctx.source).toBe('none');
  });

  it('returns HTTPS digital partner URL on giftcards tab when an enabled partner exists', () => {
    CoreEngine.configurePartnerCredentials({ giftcards_com: 'test_gc_aff_123' });
    const surfaceInfo = CoreEngine.getPartnersForSurface({ region: 'GLOBAL' });
    expect(surfaceInfo.digitalGiftCards.length).toBeGreaterThan(0);

    const ctx = CoreEngine.resolveShareGiftContext({
      region: 'GLOBAL',
      activeTab: 'giftcards',
      includeGiftLink: true,
      digitalPartners: surfaceInfo.digitalGiftCards,
      selectedBrandId: surfaceInfo.digitalGiftCards[0].id,
      selectedAmount: 50,
      selectedItem: sampleBouquet,
      surface: 'chrome_popup',
      occasion: 'birthday',
      recipientName: 'Sarah',
    });

    expect(ctx.source).toBe('giftcard');
    expect(ctx.giftLink).toMatch(/^https:\/\//);
    expect(ctx.giftLink).not.toContain('floristone.com');
    expect(ctx.brandName).toBe(surfaceInfo.digitalGiftCards[0].name);
    expect(ctx.amount).toBe(50);
  });

  it('returns pasted HTTPS claimUrl as claim_link and rejects non-HTTPS or FloristOne cart URLs', () => {
    const validCtx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: 'https://www.ongoody.com/claim/gift-123',
      selectedItem: sampleBouquet,
    });
    expect(validCtx.source).toBe('claim_link');
    expect(validCtx.giftLink).toBe('https://www.ongoody.com/claim/gift-123');

    const httpCtx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: 'http://www.ongoody.com/claim/gift-123',
    });
    expect(httpCtx.source).toBe('none');
    expect(httpCtx.giftLink).toBe('');

    const cartCtx = CoreEngine.resolveShareGiftContext({
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: 'https://www.floristone.com/cart.cfm?dcode=B07',
    });
    expect(cartCtx.source).toBe('none');
    expect(cartCtx.giftLink).toBe('');
  });
});

describe('CoreEngine.resolveShareState()', () => {
  afterEach(() => {
    CoreEngine.resetPartnerCredentials();
  });

  const baseGreeting = 'Happy Birthday, Sarah! Wishing you a wonderful year ahead.';

  it('returns empty state (unchecked, disabled, Greeting only) when no gift link is available', () => {
    const res = CoreEngine.resolveShareState({
      greeting: baseGreeting,
      subject: 'Happy Celebration, Sarah!',
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl: '',
    });

    expect(res.state).toBe('empty');
    expect(res.checked).toBe(false);
    expect(res.disabled).toBe(true);
    expect(res.badgeText).toBe('Greeting only');
    expect(res.isGreetingOnly).toBe(true);
    expect(res.isError).toBe(false);
    expect(res.hintText).toContain('Copy');
    expect(res.hintText).toContain('WhatsApp');
    expect(res.hintText).toContain('Email');
    expect(res.copyText).toBe(baseGreeting);
    expect(decodeURIComponent(res.whatsappUrl)).toContain(baseGreeting);
    expect(decodeURIComponent(res.emailUrl)).toContain(baseGreeting);
  });

  it('returns invalid state (unchecked, disabled, error hint) for non-HTTPS or FloristOne cart URLs', () => {
    for (const badUrl of [
      'http://gifts.example.com/claim/abc123',
      'https://www.floristone.com/cart.cfm?dcode=B07',
      'not-a-valid-url',
    ]) {
      const res = CoreEngine.resolveShareState({
        greeting: baseGreeting,
        subject: 'Happy Celebration, Sarah!',
        region: 'US',
        activeTab: 'flowers',
        includeGiftLink: true,
        claimUrl: badUrl,
      });

      expect(res.state).toBe('invalid');
      expect(res.checked).toBe(false);
      expect(res.disabled).toBe(true);
      expect(res.badgeText).toBe('Greeting only');
      expect(res.isGreetingOnly).toBe(true);
      expect(res.isError).toBe(true);
      expect(res.hintText).toContain('https://');
      expect(res.copyText).toBe(baseGreeting);
      expect(res.copyText).not.toContain('floristone.com');
      expect(res.copyText).not.toContain(badUrl);
    }
  });

  it('returns included state with formatted gift link in copyText, whatsappUrl, and emailUrl for valid HTTPS claim URL', () => {
    const claimUrl = 'https://gifts.example.com/claim/abc123';
    const res = CoreEngine.resolveShareState({
      greeting: baseGreeting,
      subject: 'Happy Celebration, Sarah!',
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: true,
      claimUrl,
    });

    expect(res.state).toBe('included');
    expect(res.checked).toBe(true);
    expect(res.disabled).toBe(false);
    expect(res.badgeText).toBe('Gift link included');
    expect(res.isGreetingOnly).toBe(false);
    expect(res.isError).toBe(false);
    expect(res.hintText).toBe('Gift claim link attached to Copy, WhatsApp & Email');
    expect(res.copyText).toBe(`${baseGreeting}\n\n🎁 Claim your gift: ${claimUrl}`);
    expect(decodeURIComponent(res.whatsappUrl)).toContain(res.copyText);
    expect(decodeURIComponent(res.emailUrl)).toContain(res.copyText);
  });

  it('returns paused state (unchecked, enabled, distinct paused hint, greeting-only payload) when user unchecks with valid claim URL', () => {
    const claimUrl = 'https://gifts.example.com/claim/abc123';
    const res = CoreEngine.resolveShareState({
      greeting: baseGreeting,
      subject: 'Happy Celebration, Sarah!',
      region: 'US',
      activeTab: 'flowers',
      includeGiftLink: false,
      claimUrl,
    });

    expect(res.state).toBe('paused');
    expect(res.checked).toBe(false);
    expect(res.disabled).toBe(false);
    expect(res.badgeText).toBe('Greeting only');
    expect(res.isGreetingOnly).toBe(true);
    expect(res.isError).toBe(false);
    expect(res.hintText.toLowerCase()).toContain('paused');
    expect(res.hintText).not.toContain('until you paste');
    expect(res.copyText).toBe(baseGreeting);
    expect(res.copyText).not.toContain(claimUrl);
    expect(decodeURIComponent(res.whatsappUrl)).not.toContain(claimUrl);
    expect(decodeURIComponent(res.emailUrl)).not.toContain(claimUrl);
  });

  it('supports enabled digital partner gift card links and paused partner state', () => {
    CoreEngine.configurePartnerCredentials({ giftcards_com: 'test_gc_aff_456' });
    const surfaceInfo = CoreEngine.getPartnersForSurface({ region: 'GLOBAL' });
    const partner = surfaceInfo.digitalGiftCards[0];

    const included = CoreEngine.resolveShareState({
      greeting: baseGreeting,
      region: 'GLOBAL',
      activeTab: 'giftcards',
      includeGiftLink: true,
      digitalPartners: surfaceInfo.digitalGiftCards,
      selectedBrandId: partner.id,
      selectedAmount: 50,
      surface: 'chrome_popup',
      occasion: 'birthday',
      recipientName: 'Sarah',
    });

    expect(included.state).toBe('included');
    expect(included.checked).toBe(true);
    expect(included.disabled).toBe(false);
    expect(included.hintText).toBe('Gift link included in Copy, WhatsApp & Email');
    expect(included.copyText).toContain(partner.name);
    expect(included.copyText).toContain('$50');
    expect(included.copyText).toContain('https://');

    const paused = CoreEngine.resolveShareState({
      greeting: baseGreeting,
      region: 'GLOBAL',
      activeTab: 'giftcards',
      includeGiftLink: false,
      digitalPartners: surfaceInfo.digitalGiftCards,
      selectedBrandId: partner.id,
      selectedAmount: 50,
      surface: 'chrome_popup',
      occasion: 'birthday',
      recipientName: 'Sarah',
    });

    expect(paused.state).toBe('paused');
    expect(paused.checked).toBe(false);
    expect(paused.disabled).toBe(false);
    expect(paused.copyText).toBe(baseGreeting);
  });
});
