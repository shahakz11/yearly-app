#!/usr/bin/env node
/**
 * Synchronizes the shared <header> and <footer> chrome across all public
 * static HTML pages under docs/ (yearly.click).
 *
 * Usage:
 *   node scripts/sync-docs-chrome.mjs          # Write canonical header & footer in place
 *   node scripts/sync-docs-chrome.mjs --check  # Fail (exit 1) if any page has drifted
 *
 * Zero external dependencies — runs cleanly in Node.js >= 20.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITEMAP_URL_FILE_MAP } from './sync-sitemap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_DOCS_DIR = path.join(DEFAULT_ROOT_DIR, 'docs');

export const HEADER_START_MARKER = '<!-- SYNC:HEADER:START -->';
export const HEADER_END_MARKER = '<!-- SYNC:HEADER:END -->';
export const FOOTER_START_MARKER = '<!-- SYNC:FOOTER:START -->';
export const FOOTER_END_MARKER = '<!-- SYNC:FOOTER:END -->';

const CHROME_WEB_STORE_URL =
  'https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn';
const WORKSPACE_MARKETPLACE_URL =
  'https://workspace.google.com/marketplace/app/yearly/729862306327';

const DOCS_CHROME_METADATA_BY_FILE = {
  'index.html': {
    assetPrefix: 'assets/',
    pagePrefix: '',
    homeAnchorPrefix: '#',
    activeNav: 'home',
    ctaVariant: 'landing',
  },
  'about.html': {
    assetPrefix: 'assets/',
    pagePrefix: '',
    homeAnchorPrefix: '/#',
    activeNav: 'about',
    ctaVariant: 'trust',
  },
  'support.html': {
    assetPrefix: 'assets/',
    pagePrefix: '',
    homeAnchorPrefix: '/#',
    activeNav: 'support',
    ctaVariant: 'trust',
  },
  'privacy.html': {
    assetPrefix: 'assets/',
    pagePrefix: '',
    homeAnchorPrefix: '/#',
    activeNav: 'privacy',
    ctaVariant: 'trust',
  },
  'terms.html': {
    assetPrefix: 'assets/',
    pagePrefix: '',
    homeAnchorPrefix: '/#',
    activeNav: 'terms',
    ctaVariant: 'trust',
  },
  'quiz/index.html': {
    assetPrefix: '../assets/',
    pagePrefix: '../',
    homeAnchorPrefix: '/#',
    activeNav: 'quiz',
    ctaVariant: 'quiz',
  },
  'google-calendar-birthday-reminders/index.html': {
    assetPrefix: '../assets/',
    pagePrefix: '../',
    homeAnchorPrefix: '/#',
    activeNav: 'guides',
    activeGuideSlug: 'google-calendar-birthday-reminders',
    ctaVariant: 'landing',
  },
  'send-flowers-from-google-calendar/index.html': {
    assetPrefix: '../assets/',
    pagePrefix: '../',
    homeAnchorPrefix: '/#',
    activeNav: 'guides',
    activeGuideSlug: 'send-flowers-from-google-calendar',
    ctaVariant: 'landing',
  },
  'how-to-never-forget-birthdays/index.html': {
    assetPrefix: '../assets/',
    pagePrefix: '../',
    homeAnchorPrefix: '/#',
    activeNav: 'guides',
    activeGuideSlug: 'how-to-never-forget-birthdays',
    ctaVariant: 'landing',
  },
  'yearly-vs-calendar-reminders-and-florists/index.html': {
    assetPrefix: '../assets/',
    pagePrefix: '../',
    homeAnchorPrefix: '/#',
    activeNav: 'guides',
    activeGuideSlug: 'yearly-vs-calendar-reminders-and-florists',
    ctaVariant: 'landing',
  },
};

export const DOCS_CHROME_PAGES = SITEMAP_URL_FILE_MAP.map(({ file }) => {
  if (!Object.prototype.hasOwnProperty.call(DOCS_CHROME_METADATA_BY_FILE, file)) {
    throw new Error(
      `Missing docs chrome metadata in scripts/sync-docs-chrome.mjs for sitemap page: ${file}`
    );
  }
  return {
    relPath: file,
    ...DOCS_CHROME_METADATA_BY_FILE[file],
  };
});

function getNavItems(page) {
  const { pagePrefix, homeAnchorPrefix } = page;
  return [
    { key: 'home', label: 'Home', mobileLabel: 'Home', href: '/' },
    {
      key: 'how-it-works',
      label: 'How It Works',
      mobileLabel: 'How It Works',
      href: `${homeAnchorPrefix}how-it-works`,
    },
    {
      key: 'bouquets',
      label: 'Curated Bouquets',
      mobileLabel: 'Curated Bouquets',
      href: `${homeAnchorPrefix}bouquets`,
    },
    {
      key: 'guides',
      label: 'Guides',
      mobileLabel: 'Guides &amp; Comparisons',
      href: `${homeAnchorPrefix}guides`,
    },
    {
      key: 'quiz',
      label: 'Memory Quiz',
      mobileLabel: 'Memory Quiz',
      href: `${pagePrefix}quiz/`,
    },
    {
      key: 'support',
      label: 'Support &amp; FAQ',
      mobileLabel: 'Support &amp; FAQ',
      href: `${pagePrefix}support.html`,
    },
    {
      key: 'privacy',
      label: 'Privacy',
      mobileLabel: 'Privacy',
      href: `${pagePrefix}privacy.html`,
    },
    {
      key: 'terms',
      label: 'Terms',
      mobileLabel: 'Terms',
      href: `${pagePrefix}terms.html`,
    },
  ];
}

function renderDesktopCtas(page) {
  if (page.ctaVariant === 'quiz') {
    return `        <!-- CTA & Mobile Toggle -->
        <div class="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button id="btn-toggle-motion" type="button" aria-pressed="false" aria-label="Pause animations"
            class="inline-flex items-center justify-center gap-1.5 w-11 h-11 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 rounded-full text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200/80 border border-slate-200/80 transition-colors whitespace-nowrap cursor-pointer">
            <svg focusable="false" id="motion-toggle-icon" aria-hidden="true" class="w-3.5 h-3.5 text-slate-500 shrink-0" fill="currentColor" viewBox="0 0 24 24">
              <rect x="6" y="4" width="4" height="16" rx="1"></rect>
              <rect x="14" y="4" width="4" height="16" rx="1"></rect>
            </svg>
            <span id="motion-toggle-label" class="hidden sm:inline lg:hidden 2xl:inline">Pause animations</span>
          </button>
          <div data-install-slot="quiz_header" class="hidden sm:inline-flex items-center gap-2">
            <a href="${WORKSPACE_MARKETPLACE_URL}" target="_blank" rel="noopener noreferrer"
              data-gwm-cta="header" data-gwm-responsive-show="xl:inline-flex"
              data-install-role="secondary" data-cta-location="header" data-cta-target="workspace_marketplace"
              data-install-quiet-class="hidden xl:inline-flex items-center text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap transition-colors"
              class="hidden xl:inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold px-3 py-2 rounded-xl transition border border-slate-300/80 whitespace-nowrap">
              <span data-install-label>Google Workspace™ Add-on</span>
            </a>
            <a id="header-primary-cta" href="${CHROME_WEB_STORE_URL}" target="_blank" rel="noopener noreferrer"
              data-install-role="primary" data-cta-location="header" data-cta-target="chrome_web_store"
              class="hidden sm:inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold px-3 py-2 rounded-xl shadow-sm transition whitespace-nowrap">
              <svg focusable="false" id="header-cta-chrome-icon" data-install-icon="chrome" class="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 0C5.372 0 0 5.373 0 12s5.372 12 12 12c6.626 0 12-5.373 12-12S18.626 0 12 0zm0 17.5c-3.038 0-5.5-2.462-5.5-5.5s2.462-5.5 5.5-5.5 5.5 2.462 5.5 5.5-2.462 5.5-5.5 5.5z"/>
              </svg>
              <svg focusable="false" id="header-cta-workspace-icon" data-install-icon="workspace" class="hidden w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z"></path>
              </svg>
              <span id="header-cta-label" data-install-label>Add to Chrome</span>
            </a>
          </div>
          <button id="mobile-menu-btn" type="button" aria-label="Toggle navigation" aria-expanded="false" aria-controls="mobile-menu"
            class="lg:hidden p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100">
            <svg aria-hidden="true" focusable="false" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"></path>
            </svg>
          </button>
        </div>`;
  }

  if (page.ctaVariant === 'trust') {
    return `        <!-- CTA & Mobile Toggle -->
        <div class="flex items-center gap-2 shrink-0" data-install-slot="header">
          <a href="${WORKSPACE_MARKETPLACE_URL}" target="_blank" rel="noopener noreferrer"
            data-gwm-cta="header" data-gwm-responsive-show="xl:inline-flex"
            data-install-role="secondary" data-cta-location="header" data-cta-target="workspace_marketplace"
            data-install-quiet-class="hidden xl:inline-flex items-center text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap transition-colors"
            class="hidden xl:inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold px-3 py-2 rounded-xl transition border border-slate-300/80 whitespace-nowrap">
            <span data-install-label>Google Workspace™ Add-on</span>
          </a>
          <a href="/#install"
            data-install-role="primary" data-cta-location="header"
            class="hidden sm:inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold px-3 py-2 rounded-xl shadow-sm transition whitespace-nowrap">
            <span data-install-label>Add to Calendar</span>
          </a>
          <button id="mobile-menu-btn" type="button" aria-label="Toggle navigation" aria-expanded="false" aria-controls="mobile-menu"
            class="lg:hidden p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100">
            <svg aria-hidden="true" focusable="false" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"></path>
            </svg>
          </button>
        </div>`;
  }

  return `        <!-- CTA & Mobile Toggle -->
        <div class="flex items-center gap-2 sm:gap-3 shrink-0" data-install-slot="header">
          <a href="${WORKSPACE_MARKETPLACE_URL}" target="_blank" rel="noopener noreferrer"
            data-gwm-cta="header" data-gwm-responsive-show="xl:inline-flex"
            data-install-role="secondary" data-cta-location="header" data-cta-target="workspace_marketplace"
            data-install-quiet-class="hidden xl:inline-flex items-center text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap transition-colors"
            class="hidden xl:inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold px-3 py-2 rounded-xl transition border border-slate-300/80 whitespace-nowrap">
            <span data-install-label>Google Workspace™ Add-on</span>
          </a>
          <a href="${CHROME_WEB_STORE_URL}" target="_blank" rel="noopener noreferrer"
            data-install-role="primary" data-cta-location="header" data-cta-target="chrome_web_store"
            class="hidden sm:inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold px-3 py-2 rounded-xl shadow-sm transition whitespace-nowrap">
            <svg aria-hidden="true" focusable="false" data-install-icon="workspace" class="hidden w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z"></path>
            </svg>
            <span data-install-label>Add to Chrome</span>
          </a>
          <button id="mobile-menu-btn" type="button" aria-label="Toggle navigation" aria-expanded="false" aria-controls="mobile-menu"
            class="lg:hidden p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100">
            <svg aria-hidden="true" focusable="false" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"></path>
            </svg>
          </button>
        </div>`;
}

function renderMobileCtas(page) {
  if (page.ctaVariant === 'trust') {
    return `        <div class="pt-2 space-y-2" data-install-slot="mobile_menu">
          <a href="/#install"
            data-install-role="primary" data-cta-location="mobile_menu"
            class="block w-full text-center bg-rose-600 hover:bg-rose-700 text-white font-semibold px-4 py-2.5 rounded-xl shadow-sm transition">
            <span data-install-label>Add to Calendar</span>
          </a>
          <a href="${WORKSPACE_MARKETPLACE_URL}" target="_blank" rel="noopener noreferrer"
            data-gwm-cta="mobile" data-gwm-show-class="block"
            data-install-role="secondary" data-cta-location="mobile_menu" data-cta-target="workspace_marketplace"
            data-install-quiet-class="block w-full text-center text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline py-1.5 transition"
            class="block w-full text-center bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold px-4 py-2.5 rounded-xl border border-slate-300 transition">
            <span data-install-label>Get Google Workspace™ Add-on</span>
          </a>
          <p data-install-note class="hidden text-xs text-slate-600 text-center pt-0.5"></p>
        </div>`;
  }

  return `        <div class="pt-2 space-y-2" data-install-slot="mobile_menu">
          <a href="${CHROME_WEB_STORE_URL}" target="_blank" rel="noopener noreferrer"
            data-install-role="primary" data-cta-location="mobile_menu" data-cta-target="chrome_web_store"
            class="flex items-center justify-center gap-2 w-full text-center bg-rose-600 hover:bg-rose-700 text-white font-semibold px-4 py-2.5 rounded-xl shadow-sm transition">
            <svg aria-hidden="true" focusable="false" data-install-icon="workspace" class="hidden w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z"></path>
            </svg>
            <span data-install-label>Add to Chrome (Free)</span>
          </a>
          <a href="${WORKSPACE_MARKETPLACE_URL}" target="_blank" rel="noopener noreferrer"
            data-gwm-cta="mobile" data-gwm-show-class="block"
            data-install-role="secondary" data-cta-location="mobile_menu" data-cta-target="workspace_marketplace"
            data-install-quiet-class="block w-full text-center text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline py-1.5 transition"
            class="block w-full text-center bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold px-4 py-2.5 rounded-xl border border-slate-300 transition">
            <span data-install-label>Get Google Workspace™ Add-on</span>
          </a>
          <p data-install-note class="hidden text-xs text-slate-600 text-center pt-0.5"></p>
        </div>`;
}

export function renderHeader(page) {
  const navItems = getNavItems(page);
  const desktopLinks = navItems
    .map((item) => {
      const isActive = item.key === page.activeNav;
      if (isActive) {
        return `          <a href="${item.href}" class="text-rose-700 yearly-text-rose-accent font-semibold whitespace-nowrap" aria-current="page">${item.label}</a>`;
      }
      return `          <a href="${item.href}" class="hover:text-rose-700 transition whitespace-nowrap">${item.label}</a>`;
    })
    .join('\n');

  const mobileLinks = navItems
    .map((item) => {
      const isActive = item.key === page.activeNav;
      if (isActive) {
        return `        <a href="${item.href}" class="block px-3 py-2 rounded-lg text-base font-semibold text-rose-700 yearly-text-rose-accent bg-rose-50" aria-current="page">${item.mobileLabel}</a>`;
      }
      return `        <a href="${item.href}" class="block px-3 py-2 rounded-lg text-base font-medium text-slate-700 hover:bg-slate-100">${item.mobileLabel}</a>`;
    })
    .join('\n');

  const brandBadge =
    page.ctaVariant === 'quiz'
      ? `\n            <span class="hidden sm:inline-flex text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded-full">Quiz</span>`
      : '';

  return `${HEADER_START_MARKER}
  <header class="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="flex items-center justify-between h-16">
        <!-- Brand -->
        <a href="/" class="flex items-center gap-2.5 group shrink-0">
          <img
            src="${page.assetPrefix}icon-128.png"
            alt=""
            width="36"
            height="36"
            class="w-9 h-9 rounded-xl shadow-sm group-hover:scale-105 transition-transform object-contain"
          />
          <div class="flex items-center gap-1.5">
            <span class="font-extrabold text-xl text-slate-900 tracking-tight">Yearly</span>${brandBadge}
          </div>
        </a>

        <!-- Desktop Nav -->
        <nav aria-label="Primary" class="hidden lg:flex items-center space-x-3 xl:space-x-4 text-xs xl:text-sm font-medium text-slate-600 whitespace-nowrap">
${desktopLinks}
        </nav>

${renderDesktopCtas(page)}
      </div>
    </div>

    <!-- Mobile Drawer -->
    <div id="mobile-menu" class="hidden lg:hidden px-4 pt-2 pb-4 border-b border-slate-200 bg-white">
      <nav aria-label="Mobile navigation" class="space-y-2">
${mobileLinks}
${renderMobileCtas(page)}
        <p class="mobile-menu-esc-hint keyboard-only-hint">Press Esc to close</p>
      </nav>
    </div>
  </header>
  ${HEADER_END_MARKER}`;
}

export function renderFooter(page) {
  const { assetPrefix, pagePrefix, homeAnchorPrefix, activeGuideSlug } = page;

  const guides = [
    {
      slug: 'google-calendar-birthday-reminders',
      label: 'Google Calendar™ Birthday Reminders',
    },
    {
      slug: 'send-flowers-from-google-calendar',
      label: 'Send Flowers From Google Calendar™',
    },
    {
      slug: 'how-to-never-forget-birthdays',
      label: 'How to Never Forget Birthdays',
    },
    {
      slug: 'yearly-vs-calendar-reminders-and-florists',
      label: 'Yearly vs Reminders &amp; Florists',
    },
  ];

  const guideItems = guides
    .map((g) => {
      const isActive = g.slug === activeGuideSlug;
      const cls = isActive ? 'text-white font-semibold' : 'hover:text-white transition';
      const aria = isActive ? ' aria-current="page"' : '';
      return `            <li><a href="${pagePrefix}${g.slug}/" class="${cls}"${aria}>${g.label}</a></li>`;
    })
    .join('\n');

  const isAboutActive = page.activeNav === 'about';
  const aboutCls = isAboutActive ? 'text-white font-semibold' : 'hover:text-white transition';
  const aboutAria = isAboutActive ? ' aria-current="page"' : '';

  return `${FOOTER_START_MARKER}
  <footer class="bg-slate-950 text-slate-300 yearly-text-muted-on-dark py-12 md:py-16 border-t border-slate-800">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 mb-12">
        <!-- Brand -->
        <div class="space-y-3">
          <div class="flex items-center gap-2.5">
            <img src="${assetPrefix}icon-128.png" alt="" width="32" height="32" loading="lazy" class="w-8 h-8 rounded-lg shadow-sm object-contain" />
            <span class="font-bold text-xl text-white">Yearly</span>
          </div>
          <p class="text-xs leading-relaxed text-slate-300 yearly-text-muted-on-dark">
            Never miss a milestone. Thoughtful gifts in one click directly from Google Calendar™.
          </p>
          <div class="text-xs text-slate-300 yearly-text-muted-on-dark">
            Support: <a href="mailto:support@yearly.click"
              class="text-slate-200 hover:text-white underline">support@yearly.click</a>
          </div>
        </div>

        <!-- Product -->
        <div>
          <h3 class="text-xs font-semibold text-white uppercase tracking-wider mb-3">Product</h3>
          <ul class="space-y-2 text-xs">
            <li><a href="/" class="hover:text-white transition">Home</a></li>
            <li><a href="${homeAnchorPrefix}how-it-works" class="hover:text-white transition">How It Works</a></li>
            <li><a href="${homeAnchorPrefix}bouquets" class="hover:text-white transition">Curated Bouquets</a></li>
            <li><a href="${homeAnchorPrefix}reminders" class="hover:text-white transition">Milestone Alerts</a></li>
            <li><a href="${pagePrefix}quiz/" class="hover:text-white transition">Memory Quiz</a></li>
            <li><a href="${homeAnchorPrefix}integrations" class="hover:text-white transition">Chrome Extension</a></li>
            <li data-gwm-cta-container="footer"><a href="${WORKSPACE_MARKETPLACE_URL}" target="_blank" rel="noopener noreferrer" data-gwm-cta="footer" class="hover:text-white transition">Google Workspace™ Add-on</a></li>
            <li><a href="${homeAnchorPrefix}install" class="hover:text-white transition">Installation</a></li>
          </ul>
        </div>

        <!-- Guides & Comparisons -->
        <div>
          <h3 class="text-xs font-semibold text-white uppercase tracking-wider mb-3">Guides &amp; Comparisons</h3>
          <ul class="space-y-2 text-xs">
${guideItems}
          </ul>
        </div>

        <!-- Compliance & Legal -->
        <div>
          <h3 class="text-xs font-semibold text-white uppercase tracking-wider mb-3">Compliance &amp; Legal</h3>
          <ul class="space-y-2 text-xs">
            <li><a href="${pagePrefix}privacy.html" class="hover:text-white transition">Privacy Policy</a></li>
            <li><a href="${pagePrefix}terms.html" class="hover:text-white transition">Terms of Service</a></li>
            <li><a href="${pagePrefix}privacy.html#google-limited-use" class="hover:text-white transition">Google Limited Use</a></li>
            <li><a href="${pagePrefix}terms.html#affiliate-disclosure" class="hover:text-white transition">FTC Disclosure</a></li>
            <li><a href="${pagePrefix}privacy.html#oauth-scopes" class="hover:text-white transition">OAuth Scopes</a></li>
          </ul>
        </div>

        <!-- Support & Trust -->
        <div>
          <h3 class="text-xs font-semibold text-white uppercase tracking-wider mb-3">Support &amp; Trust</h3>
          <ul class="space-y-2 text-xs">
            <li><a href="${pagePrefix}about.html" class="${aboutCls}"${aboutAria}>About</a></li>
            <li><a href="${homeAnchorPrefix}faq" class="hover:text-white transition">Quick FAQ</a></li>
            <li><a href="${pagePrefix}support.html" class="hover:text-white transition">Support &amp; FAQ</a></li>
            <li><a href="${pagePrefix}support.html#contact" class="hover:text-white transition">Contact Support</a></li>
            <li><a href="${pagePrefix}support.html#faq-permissions" class="hover:text-white transition">Permissions FAQ</a></li>
            <li><a href="${pagePrefix}support.html#faq-florist" class="hover:text-white transition">FloristOne FAQ</a></li>
          </ul>
        </div>
      </div>

      <div class="pt-8 border-t border-slate-800 text-xs text-slate-300 yearly-text-muted-on-dark space-y-3">
        <p>
          Google Workspace™, Google Calendar™, and Google Chrome™ are trademarks of Google LLC.
          FloristOne is a trademark of Florist One. Yearly is an independent software application.
        </p>
        <p>
          &copy; 2026 Yearly (yearly.click). All rights reserved.
        </p>
      </div>
    </div>
  </footer>
  ${FOOTER_END_MARKER}`;
}

function replaceMarkedSection(html, startMarker, endMarker, replacement, label, relPath) {
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(
      `docs/${relPath}: missing or malformed ${label} sync markers (${startMarker} ... ${endMarker})`
    );
  }
  return html.slice(0, startIdx) + replacement + html.slice(endIdx + endMarker.length);
}

export function syncDocsChrome({ docsDir = DEFAULT_DOCS_DIR, check = false } = {}) {
  const results = [];
  const drifted = [];
  const errors = [];

  for (const page of DOCS_CHROME_PAGES) {
    const fullPath = path.join(docsDir, page.relPath);
    if (!fs.existsSync(fullPath)) {
      errors.push(`docs/${page.relPath}: file not found`);
      continue;
    }

    const original = fs.readFileSync(fullPath, 'utf8');
    let updated;
    try {
      updated = replaceMarkedSection(
        original,
        HEADER_START_MARKER,
        HEADER_END_MARKER,
        renderHeader(page),
        'header',
        page.relPath
      );
      updated = replaceMarkedSection(
        updated,
        FOOTER_START_MARKER,
        FOOTER_END_MARKER,
        renderFooter(page),
        'footer',
        page.relPath
      );
    } catch (err) {
      errors.push(err.message);
      continue;
    }

    const changed = updated !== original;
    if (changed) {
      drifted.push(page.relPath);
      if (!check) {
        fs.writeFileSync(fullPath, updated, 'utf8');
      }
    }
    results.push({ relPath: page.relPath, changed });
  }

  return {
    ok: errors.length === 0 && (!check || drifted.length === 0),
    results,
    drifted,
    errors,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  let docsDir = DEFAULT_DOCS_DIR;
  const dirFlagIdx = args.indexOf('--docs-dir');
  if (dirFlagIdx !== -1 && args[dirFlagIdx + 1]) {
    docsDir = path.resolve(args[dirFlagIdx + 1]);
  }

  const outcome = syncDocsChrome({ docsDir, check });

  if (outcome.errors.length > 0) {
    for (const err of outcome.errors) {
      console.error(`  ✗ ${err}`);
    }
    process.exit(1);
  }

  if (check) {
    if (outcome.drifted.length > 0) {
      console.error(
        `Shared docs chrome drift detected in ${outcome.drifted.length} page(s): ${outcome.drifted.join(', ')}`
      );
      console.error('Run `npm run sync:docs:chrome` to synchronize headers and footers.');
      process.exit(1);
    }
    console.log(
      `✓ All ${outcome.results.length} docs/ HTML pages match the canonical shared header and footer.`
    );
    return;
  }

  const updatedCount = outcome.drifted.length;
  console.log(
    `Synced shared header and footer across ${outcome.results.length} docs/ HTML pages (${updatedCount} updated).`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli();
}
