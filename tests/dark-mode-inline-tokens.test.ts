import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(__dirname, '..');
const TOKENS_JSON_PATH = path.join(ROOT_DIR, 'shared', 'tokens.json');
const TOKENS_CSS_PATH = path.join(ROOT_DIR, 'extension', 'shared', 'tokens.css');
const POPUP_CSS_PATH = path.join(ROOT_DIR, 'extension', 'popup', 'popup.css');
const CONTENT_JS_PATH = path.join(ROOT_DIR, 'extension', 'content', 'content.js');

function normalizeHex(hex: string): string {
  const lower = hex.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(lower)) {
    return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
  }
  return lower;
}

function relativeLuminance(hex: string): number {
  const clean = normalizeHex(hex).replace(/^#/, '');
  const channels = [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ].map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractDarkMediaBlocks(cssText: string): string {
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const darkMediaRe = /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/gi;
  let blocks = '';
  let match: RegExpExecArray | null;

  while ((match = darkMediaRe.exec(withoutComments)) !== null) {
    let depth = 1;
    let i = match.index + match[0].length;
    const start = i;
    while (i < withoutComments.length && depth > 0) {
      if (withoutComments[i] === '{') depth += 1;
      else if (withoutComments[i] === '}') depth -= 1;
      i += 1;
    }
    blocks += withoutComments.slice(start, i - 1) + '\n';
    darkMediaRe.lastIndex = i;
  }

  return blocks;
}

function extractShadowStylesText(contentJs: string): string {
  const start = contentJs.indexOf('function getModalShadowStyles()');
  expect(start).toBeGreaterThan(-1);
  const end = contentJs.indexOf("].join('\\n');", start);
  expect(end).toBeGreaterThan(start);
  return contentJs.slice(start, end);
}

function parseShadowBlockTokens(blockText: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const re = /(--ag-[a-z0-9-]+)\s*:\s*([^;']+);/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(blockText)) !== null) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

describe('Semantic dark-mode tokens for inline edit & delete controls', () => {
  const tokensJson = JSON.parse(fs.readFileSync(TOKENS_JSON_PATH, 'utf8'));
  const tokensCss = fs.readFileSync(TOKENS_CSS_PATH, 'utf8');
  const popupCss = fs.readFileSync(POPUP_CSS_PATH, 'utf8');
  const contentJs = fs.readFileSync(CONTENT_JS_PATH, 'utf8');

  const requiredInlineSemanticKeys = [
    'inlineSurface',
    'inlineSurfaceHover',
    'inlineBorder',
    'inlineInputBg',
    'inlineInputText',
    'inlineLabelText',
    'inlineIconHover',
    'inlineSecondaryBg',
    'inlineSecondaryText',
    'inlineReadonlyBg',
    'inlineReadonlyText',
    'actionPrimaryBg',
    'actionPrimaryHover',
    'actionPrimaryText',
    'dangerSurface',
    'dangerBorder',
    'dangerText',
    'dangerTextStrong',
    'dangerButtonBg',
    'dangerButtonHover',
    'dangerButtonBorder',
    'dangerConfirmBg',
    'dangerConfirmHover',
    'dangerConfirmText',
    'roseAccentText',
    'borderControl',
  ];

  test('shared/tokens.json defines all inline edit and destructive semantic tokens for both light and dark modes and syncs into extension/shared/tokens.css', () => {
    const semantic = tokensJson.colors.semantic as Record<string, string>;
    const dark = tokensJson.colors.dark as Record<string, string>;
    const darkCssBlock = extractDarkMediaBlocks(tokensCss);

    for (const key of requiredInlineSemanticKeys) {
      expect(semantic[key]).toBeDefined();
      expect(dark[key]).toBeDefined();
      const kebab = key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
      expect(tokensCss).toContain(`--yearly-${kebab}: ${semantic[key]};`);
      expect(tokensCss).toContain(`--yearly-dark-${kebab}: ${dark[key]};`);
      expect(darkCssBlock).toContain(`--yearly-${kebab}: var(--yearly-dark-${kebab});`);
    }
  });

  const lightPopupPairs: Array<{ label: string; fg: string; bg: string; min: number }> = [
    {
      label: 'light card edit icon on white card',
      fg: 'inlineLabelText',
      bg: 'inlineInputBg',
      min: 4.5,
    },
    {
      label: 'light edit icon hover on hover bg',
      fg: 'inlineIconHover',
      bg: 'inlineSurfaceHover',
      min: 4.5,
    },
    {
      label: 'light form label on inline surface',
      fg: 'inlineLabelText',
      bg: 'inlineSurface',
      min: 4.5,
    },
    { label: 'light input text on input bg', fg: 'inlineInputText', bg: 'inlineInputBg', min: 4.5 },
    {
      label: 'light checkbox label on inline surface',
      fg: 'inlineInputText',
      bg: 'inlineSurface',
      min: 4.5,
    },
    {
      label: 'light primary save button text',
      fg: 'actionPrimaryText',
      bg: 'actionPrimaryBg',
      min: 4.5,
    },
    {
      label: 'light primary save hover text',
      fg: 'actionPrimaryText',
      bg: 'actionPrimaryHover',
      min: 4.5,
    },
    {
      label: 'light secondary cancel text',
      fg: 'inlineSecondaryText',
      bg: 'inlineSecondaryBg',
      min: 4.5,
    },
    { label: 'light delete trigger text', fg: 'dangerText', bg: 'dangerButtonBg', min: 4.5 },
    {
      label: 'light feedback error text on danger surface',
      fg: 'dangerText',
      bg: 'dangerSurface',
      min: 4.5,
    },
    {
      label: 'light delete confirm warning text',
      fg: 'dangerTextStrong',
      bg: 'dangerSurface',
      min: 4.5,
    },
    {
      label: 'light confirm delete button text',
      fg: 'dangerConfirmText',
      bg: 'dangerConfirmBg',
      min: 4.5,
    },
    {
      label: 'light readonly badge text',
      fg: 'inlineReadonlyText',
      bg: 'inlineReadonlyBg',
      min: 4.5,
    },
    {
      label: 'light rose accent text on white surface',
      fg: 'roseAccentText',
      bg: 'inlineInputBg',
      min: 4.5,
    },
    {
      label: 'light interactive control border on white surface (non-text)',
      fg: 'borderControl',
      bg: 'inlineInputBg',
      min: 3.0,
    },
  ];

  test.each(lightPopupPairs)(
    'Light mode popup semantic token contrast (>= $min:1): $label',
    ({ fg, bg, min }) => {
      const semantic = tokensJson.colors.semantic as Record<string, string>;
      expect(contrastRatio(semantic[fg], semantic[bg])).toBeGreaterThanOrEqual(min);
    }
  );

  const darkPopupPairs: Array<{ label: string; fg: string; bg: string; min: number }> = [
    {
      label: 'dark card edit icon on dark card surface',
      fg: 'inlineLabelText',
      bg: 'surface',
      min: 4.5,
    },
    {
      label: 'dark edit icon hover on hover surface',
      fg: 'inlineIconHover',
      bg: 'inlineSurfaceHover',
      min: 4.5,
    },
    {
      label: 'dark form label on inline surface',
      fg: 'inlineLabelText',
      bg: 'inlineSurface',
      min: 4.5,
    },
    {
      label: 'dark input text on deep dark input bg',
      fg: 'inlineInputText',
      bg: 'inlineInputBg',
      min: 4.5,
    },
    {
      label: 'dark input border on inline surface (non-text)',
      fg: 'inlineBorder',
      bg: 'inlineSurface',
      min: 3.0,
    },
    {
      label: 'dark checkbox label on inline surface',
      fg: 'inlineInputText',
      bg: 'inlineSurface',
      min: 4.5,
    },
    {
      label: 'dark primary save button text',
      fg: 'actionPrimaryText',
      bg: 'actionPrimaryBg',
      min: 4.5,
    },
    {
      label: 'dark primary save hover text',
      fg: 'actionPrimaryText',
      bg: 'actionPrimaryHover',
      min: 4.5,
    },
    {
      label: 'dark secondary cancel text',
      fg: 'inlineSecondaryText',
      bg: 'inlineSecondaryBg',
      min: 4.5,
    },
    { label: 'dark delete trigger text', fg: 'dangerText', bg: 'dangerButtonBg', min: 4.5 },
    {
      label: 'dark delete trigger hover text',
      fg: 'dangerText',
      bg: 'dangerButtonHover',
      min: 4.5,
    },
    {
      label: 'dark delete trigger border (non-text)',
      fg: 'dangerButtonBorder',
      bg: 'dangerButtonBg',
      min: 3.0,
    },
    {
      label: 'dark feedback error text on danger surface',
      fg: 'dangerText',
      bg: 'dangerSurface',
      min: 4.5,
    },
    {
      label: 'dark delete confirm warning text',
      fg: 'dangerTextStrong',
      bg: 'dangerSurface',
      min: 4.5,
    },
    {
      label: 'dark delete confirm border on inline surface (non-text)',
      fg: 'dangerBorder',
      bg: 'inlineSurface',
      min: 3.0,
    },
    {
      label: 'dark confirm delete button text',
      fg: 'dangerConfirmText',
      bg: 'dangerConfirmBg',
      min: 4.5,
    },
    {
      label: 'dark confirm delete hover button text',
      fg: 'dangerConfirmText',
      bg: 'dangerConfirmHover',
      min: 4.5,
    },
    {
      label: 'dark readonly badge text',
      fg: 'inlineReadonlyText',
      bg: 'inlineReadonlyBg',
      min: 4.5,
    },
    {
      label: 'dark rose accent text on dark card surface (#1e293b)',
      fg: 'roseAccentText',
      bg: 'surface',
      min: 4.5,
    },
    {
      label: 'dark rose accent text on deep dark surface (#0f172a)',
      fg: 'roseAccentText',
      bg: 'inlineInputBg',
      min: 4.5,
    },
    {
      label: 'dark rose accent text on dark hover surface (#4c1629)',
      fg: 'roseAccentText',
      bg: 'accentButtonHoverBg',
      min: 4.5,
    },
    {
      label: 'dark interactive control border on dark card surface (#1e293b)',
      fg: 'borderControl',
      bg: 'surface',
      min: 3.0,
    },
    {
      label: 'dark interactive control border on deep dark surface (#0f172a)',
      fg: 'borderControl',
      bg: 'inlineInputBg',
      min: 3.0,
    },
  ];

  test.each(darkPopupPairs)(
    'Dark mode popup semantic token contrast (>= $min:1): $label',
    ({ fg, bg, min }) => {
      const dark = tokensJson.colors.dark as Record<string, string>;
      expect(contrastRatio(dark[fg], dark[bg])).toBeGreaterThanOrEqual(min);
    }
  );

  test('popup.css consumes semantic tokens for inline edit & delete rules and removes duplicate cascade-dependent dark overrides', () => {
    const darkBlocks = extractDarkMediaBlocks(popupCss);
    const removedDuplicateSelectors = [
      '.inline-edit-form',
      '.inline-edit-input',
      '.inline-edit-select',
      '.inline-delete-confirm',
      '.inline-delete-confirm-text',
      '.btn-inline-cancel',
      '.btn-cancel-delete',
      '.btn-edit-event-inline',
      '.btn-edit-copy',
      '.btn-open-calendar-link',
      '.card-readonly-badge',
    ];
    for (const selector of removedDuplicateSelectors) {
      expect(darkBlocks).not.toContain(selector);
    }

    const sectionStart = popupCss.indexOf(
      '/* =========================================================\n   Inline Edit & Two-Step Delete Confirmation'
    );
    const sectionEnd = popupCss.indexOf(
      '/* Inline Destination ZIP & Collapsible Floral Facet Filters */'
    );
    expect(sectionStart).toBeGreaterThan(-1);
    expect(sectionEnd).toBeGreaterThan(sectionStart);

    const inlineSection = popupCss.slice(sectionStart, sectionEnd);
    const expectedTokenRefs = [
      'var(--yearly-inline-surface',
      'var(--yearly-inline-surface-hover',
      'var(--yearly-inline-border',
      'var(--yearly-inline-input-bg',
      'var(--yearly-inline-input-text',
      'var(--yearly-inline-label-text',
      'var(--yearly-inline-icon-hover',
      'var(--yearly-inline-secondary-bg',
      'var(--yearly-inline-secondary-text',
      'var(--yearly-inline-readonly-bg',
      'var(--yearly-inline-readonly-text',
      'var(--yearly-action-primary-bg',
      'var(--yearly-action-primary-hover',
      'var(--yearly-action-primary-text',
      'var(--yearly-danger-surface',
      'var(--yearly-danger-border',
      'var(--yearly-danger-text',
      'var(--yearly-danger-text-strong',
      'var(--yearly-danger-button-bg',
      'var(--yearly-danger-button-hover',
      'var(--yearly-danger-button-border',
      'var(--yearly-danger-confirm-bg',
      'var(--yearly-danger-confirm-hover',
      'var(--yearly-danger-confirm-text',
    ];
    for (const tokenRef of expectedTokenRefs) {
      expect(inlineSection).toContain(tokenRef);
    }

    // Ensure no raw un-tokenized light hex declarations remain outside var(..., fallback)
    const withoutVarFallbacks = inlineSection.replace(/var\([^)]*\)/g, 'var(--token)');
    expect(withoutVarFallbacks).not.toMatch(
      /#(?:faf8ff|fef2f2|fecaca|7f1d1d|b91c1c|5c3f40|e5bdbe|eff4ff|991b1b)\b/i
    );
  });

  test('content.js Shadow DOM styles define and consume semantic light and dark tokens for modal inline edit & delete controls', () => {
    const shadowStyles = extractShadowStylesText(contentJs);

    const hostIdx = shadowStyles.indexOf("':host {'");
    const darkAttrIdx = shadowStyles.indexOf(
      '\':host([data-theme="dark"]), .autogifter-modal-backdrop[data-theme="dark"] {\''
    );
    const darkMediaIdx = shadowStyles.indexOf("'@media (prefers-color-scheme: dark) {'");
    const rulesIdx = shadowStyles.indexOf("'* , *::before'");
    const resetIdx = rulesIdx > -1 ? rulesIdx : shadowStyles.indexOf("'*, *::before, *::after");

    expect(hostIdx).toBeGreaterThan(-1);
    expect(darkAttrIdx).toBeGreaterThan(hostIdx);
    expect(darkMediaIdx).toBeGreaterThan(darkAttrIdx);
    expect(resetIdx).toBeGreaterThan(darkMediaIdx);

    const lightTokens = parseShadowBlockTokens(shadowStyles.slice(hostIdx, darkAttrIdx));
    const darkAttrTokens = parseShadowBlockTokens(shadowStyles.slice(darkAttrIdx, darkMediaIdx));
    const darkMediaTokens = parseShadowBlockTokens(shadowStyles.slice(darkMediaIdx, resetIdx));

    const requiredShadowTokens = [
      '--ag-primary-btn-bg',
      '--ag-primary-btn-hover',
      '--ag-primary-btn-text',
      '--ag-danger-bg',
      '--ag-danger-border',
      '--ag-danger-text',
      '--ag-danger-text-strong',
      '--ag-danger-btn-bg',
      '--ag-danger-btn-hover',
      '--ag-danger-btn-border',
      '--ag-danger-confirm-bg',
      '--ag-danger-confirm-hover',
      '--ag-danger-confirm-text',
    ];

    for (const token of requiredShadowTokens) {
      expect(lightTokens[token]).toBeDefined();
      expect(darkAttrTokens[token]).toBeDefined();
      expect(darkMediaTokens[token]).toBe(darkAttrTokens[token]);
    }

    // Verify WCAG AA contrast on dark Shadow DOM modal tokens
    expect(
      contrastRatio(darkAttrTokens['--ag-primary-btn-text'], darkAttrTokens['--ag-primary-btn-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        darkAttrTokens['--ag-primary-btn-text'],
        darkAttrTokens['--ag-primary-btn-hover']
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkAttrTokens['--ag-danger-text'], darkAttrTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkAttrTokens['--ag-danger-text'], darkAttrTokens['--ag-danger-btn-hover'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkAttrTokens['--ag-danger-btn-border'], darkAttrTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(darkAttrTokens['--ag-danger-text'], darkAttrTokens['--ag-danger-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkAttrTokens['--ag-danger-text-strong'], darkAttrTokens['--ag-danger-bg'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkAttrTokens['--ag-danger-border'], darkAttrTokens['--ag-surface-low'])
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(
        darkAttrTokens['--ag-danger-confirm-text'],
        darkAttrTokens['--ag-danger-confirm-bg']
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        darkAttrTokens['--ag-danger-confirm-text'],
        darkAttrTokens['--ag-danger-confirm-hover']
      )
    ).toBeGreaterThanOrEqual(4.5);

    // Verify modal inline edit & delete rules consume Shadow DOM tokens (no hardcoded light hexes)
    const inlineStart = shadowStyles.indexOf('/* Inline Event Edit & Delete Controls */');
    const inlineEnd = shadowStyles.indexOf('.autogifter-modal-undo-banner');
    expect(inlineStart).toBeGreaterThan(-1);
    expect(inlineEnd).toBeGreaterThan(inlineStart);
    const modalInlineRules = shadowStyles.slice(inlineStart, inlineEnd);

    expect(modalInlineRules).toContain('var(--ag-danger-btn-border)');
    expect(modalInlineRules).toContain('var(--ag-danger-btn-bg)');
    expect(modalInlineRules).toContain('var(--ag-danger-text)');
    expect(modalInlineRules).toContain('var(--ag-danger-btn-hover)');
    expect(modalInlineRules).toContain('var(--ag-primary-btn-bg)');
    expect(modalInlineRules).toContain('var(--ag-primary-btn-text)');
    expect(modalInlineRules).toContain('var(--ag-danger-bg)');
    expect(modalInlineRules).toContain('var(--ag-danger-border)');
    expect(modalInlineRules).toContain('var(--ag-danger-text-strong)');
    expect(modalInlineRules).toContain('var(--ag-danger-confirm-bg)');
    expect(modalInlineRules).toContain('var(--ag-danger-confirm-text)');
    expect(modalInlineRules).not.toMatch(/#(?:b91c1c|fef2f2|fecaca|7f1d1d|ffffff)\b/i);

    // Verify unified light/dark modal active chip fill, interactive borders (>= 3.0:1), and reduced-motion guard
    expect(lightTokens['--ag-accent']).toBe('#be123c');
    expect(
      contrastRatio(lightTokens['--ag-cta-text'], lightTokens['--ag-accent'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(lightTokens['--ag-copied-border'], lightTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(lightTokens['--ag-danger-btn-border'], lightTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(lightTokens['--ag-border-strong'], lightTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(3.0);

    expect(darkMediaTokens['--ag-border-strong']).toBe(darkAttrTokens['--ag-border-strong']);
    expect(
      contrastRatio(darkAttrTokens['--ag-border-strong'], darkAttrTokens['--ag-surface-bg'])
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(darkAttrTokens['--ag-border-strong'], darkAttrTokens['--ag-modal-bg'])
    ).toBeGreaterThanOrEqual(3.0);

    expect(shadowStyles).toContain(
      '.autogifter-tab-btn { flex: 1 1 auto; min-width: 0; padding: 6px 10px; font-size: 12px; font-weight: 700; border-radius: 10px; border: 1.5px solid var(--ag-border-strong);'
    );
    expect(shadowStyles).toContain(
      '.autogifter-addressless-chip { appearance: none; padding: 9px 6px; border-radius: 8px; border: 1px solid var(--ag-border-strong);'
    );
    expect(shadowStyles).toContain('@media (prefers-reduced-motion: reduce)');
    expect(shadowStyles).toContain('.autogifter-modal-card { animation: none; }');
  });
});
