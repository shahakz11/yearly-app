#!/usr/bin/env node
/**
 * Compiles docs/assets/styles.css using the installed Tailwind CSS v3 PostCSS plugin,
 * appends the shared docs stylesheets in cascade order, and minifies the combined
 * output with cssnano, honoring styles/docs.css and tailwind.config.js (including
 * theme extensions and safelist).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const DOCS_ASSETS_DIR = path.join(DOCS_DIR, 'assets');
const INPUT_CSS = path.join(ROOT_DIR, 'styles', 'docs.css');
const OUTPUT_CSS = path.join(DOCS_DIR, 'assets', 'styles.css');

export const SHARED_CSS_SOURCES = [
  path.join(ROOT_DIR, 'styles', 'responsive-base.css'),
  path.join(ROOT_DIR, 'styles', 'shared-layout.css'),
  path.join(ROOT_DIR, 'styles', 'a11y-nav.css'),
  path.join(ROOT_DIR, 'shared', 'tokens', 'contrast-tokens.css'),
];

const require = createRequire(import.meta.url);
const tailwindPkg = require('tailwindcss');
const cssnano = require('cssnano');

function loadPostcss() {
  try {
    return require('postcss');
  } catch {
    const twRequire = createRequire(require.resolve('tailwindcss/package.json'));
    return twRequire('postcss');
  }
}

function resolveV3Config(tailwindConfig) {
  if (!tailwindConfig || !Array.isArray(tailwindConfig.content)) {
    return tailwindConfig;
  }
  return {
    ...tailwindConfig,
    content: tailwindConfig.content.map((entry) => {
      if (typeof entry !== 'string' || path.isAbsolute(entry)) {
        return entry;
      }
      const isNegated = entry.startsWith('!');
      const rawPattern = isNegated ? entry.slice(1) : entry;
      const resolved = path.join(ROOT_DIR, rawPattern).split(path.sep).join('/');
      return isNegated ? `!${resolved}` : resolved;
    }),
  };
}

function isScannableDocsFile(fullPath, name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.html')) return true;
  return fullPath.startsWith(`${DOCS_ASSETS_DIR}${path.sep}`) && lower.endsWith('.js');
}

function findHtmlFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findHtmlFiles(fullPath, results);
    } else if (entry.isFile() && isScannableDocsFile(fullPath, entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function normalizeInputCssForV3(inputCss) {
  if (/@tailwind\s+(base|components|utilities)\b/.test(inputCss)) {
    return inputCss;
  }
  return inputCss
    .replace(/@config\s+['"][^'"]+['"]\s*;?\s*/g, '')
    .replace(
      /@import\s+['"]tailwindcss['"]\s*;?/g,
      '@tailwind base;\n@tailwind components;\n@tailwind utilities;'
    );
}

async function buildCssWithV3(inputCss, tailwindConfig) {
  const postcss = loadPostcss();
  const v3Css = normalizeInputCssForV3(inputCss);
  const resolvedConfig = resolveV3Config(tailwindConfig);
  const result = await postcss([tailwindPkg(resolvedConfig)]).process(v3Css, {
    from: INPUT_CSS,
    to: OUTPUT_CSS,
  });
  return result.css;
}

export async function minifyCss(rawCss) {
  const postcss = loadPostcss();
  const result = await postcss([cssnano()]).process(rawCss, {
    from: INPUT_CSS,
    to: OUTPUT_CSS,
  });
  return result.css;
}

export async function buildCss() {
  const inputCss = fs.readFileSync(INPUT_CSS, 'utf8');
  const configPath = path.join(ROOT_DIR, 'tailwind.config.js');
  delete require.cache[require.resolve(configPath)];
  const tailwindConfig = require(configPath);

  const htmlFiles = findHtmlFiles(DOCS_DIR).sort();
  const compiledTailwindCss = await buildCssWithV3(inputCss, tailwindConfig);

  const sharedCssChunks = SHARED_CSS_SOURCES.map((sourcePath) =>
    fs.readFileSync(sourcePath, 'utf8')
  );
  const combinedCss = [compiledTailwindCss, ...sharedCssChunks].join('\n');
  const minifiedCss = await minifyCss(combinedCss);

  fs.mkdirSync(path.dirname(OUTPUT_CSS), { recursive: true });
  fs.writeFileSync(OUTPUT_CSS, minifiedCss, 'utf8');
  console.log(
    `Built ${path.relative(ROOT_DIR, OUTPUT_CSS)} (${minifiedCss.length} bytes minified from ${htmlFiles.length} HTML files + ${SHARED_CSS_SOURCES.length} shared stylesheets)`
  );
  return minifiedCss;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  await buildCss();

  if (process.argv.includes('--watch')) {
    let timer = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        buildCss().catch((err) => {
          console.error('CSS rebuild failed:', err);
        });
      }, 100);
    };

    fs.watch(DOCS_DIR, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const normalized = filename.split(path.sep).join('/');
      if (
        normalized.endsWith('.html') ||
        (normalized.startsWith('assets/') && normalized.endsWith('.js'))
      ) {
        schedule();
      }
    });
    fs.watch(INPUT_CSS, schedule);
    fs.watch(path.join(ROOT_DIR, 'tailwind.config.js'), schedule);
    for (const sourcePath of SHARED_CSS_SOURCES) {
      fs.watch(sourcePath, schedule);
    }
    const watchedShared = SHARED_CSS_SOURCES.map((p) => path.relative(ROOT_DIR, p)).join(', ');
    console.log(
      `Watching docs/**/*.html, docs/assets/*.js, styles/docs.css, tailwind.config.js, and shared CSS (${watchedShared})...`
    );
  }
}
