#!/usr/bin/env node
/**
 * Compiles docs/assets/styles.css using Tailwind CSS (supports both v4 JS API
 * and v3 PostCSS plugin). Honors styles/docs.css and tailwind.config.js
 * (including theme extensions and safelist).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const INPUT_CSS = path.join(ROOT_DIR, 'styles', 'docs.css');
const OUTPUT_CSS = path.join(DOCS_DIR, 'assets', 'styles.css');
const TAILWIND_DIR = path.join(ROOT_DIR, 'node_modules', 'tailwindcss');

const require = createRequire(import.meta.url);

function findHtmlFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findHtmlFiles(fullPath, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractCandidates(htmlFiles, safelist = []) {
  const candidates = new Set();

  for (const item of safelist) {
    if (typeof item === 'string' && item.trim()) {
      candidates.add(item.trim());
    }
  }

  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, 'utf8');
    // Split on whitespace, quotes, and HTML tag delimiters while keeping arbitrary values intact.
    const rawTokens = content.split(/[\s"'`<>]+/);
    for (const token of rawTokens) {
      if (!token) continue;
      candidates.add(token);
      // Also add tokens stripped of trailing punctuation or split by common JS/CSS delimiters.
      if (/[,;(){}]/.test(token)) {
        for (const part of token.split(/[,;(){}]+/)) {
          if (part) candidates.add(part);
        }
      }
    }
  }

  return Array.from(candidates);
}

async function buildWithTailwindV4(compile, inputCss, tailwindConfig, htmlFiles) {
  const compiler = await compile(inputCss, {
    base: path.dirname(INPUT_CSS),
    from: INPUT_CSS,
    loadStylesheet: async (id, base) => {
      if (id === 'tailwindcss') {
        const sheetPath = path.join(TAILWIND_DIR, 'index.css');
        return {
          path: sheetPath,
          base: TAILWIND_DIR,
          content: fs.readFileSync(sheetPath, 'utf8'),
        };
      }
      if (id.startsWith('tailwindcss/')) {
        const rel = id.slice('tailwindcss/'.length);
        const sheetPath = path.join(TAILWIND_DIR, rel.endsWith('.css') ? rel : `${rel}.css`);
        return {
          path: sheetPath,
          base: path.dirname(sheetPath),
          content: fs.readFileSync(sheetPath, 'utf8'),
        };
      }
      const resolved = path.resolve(base, id);
      return {
        path: resolved,
        base: path.dirname(resolved),
        content: fs.readFileSync(resolved, 'utf8'),
      };
    },
    loadModule: async (id, base) => {
      const resolved = path.resolve(base, id);
      delete require.cache[require.resolve(resolved)];
      const mod = require(resolved);
      return {
        path: resolved,
        base: path.dirname(resolved),
        module: mod?.default ?? mod,
      };
    },
  });

  const candidates = extractCandidates(htmlFiles, tailwindConfig?.safelist);
  return compiler.build(candidates);
}

async function buildWithTailwindV3(tailwindcssPlugin, inputCss, tailwindConfig) {
  const postcss = require('postcss');
  const v3InputCss = inputCss
    .replace(
      /@import\s+['"]tailwindcss['"];?/g,
      '@tailwind base;\n@tailwind components;\n@tailwind utilities;'
    )
    .replace(/@config\s+['"][^'"]+['"];?/g, '');

  const resolvedConfig = {
    ...tailwindConfig,
    content: Array.isArray(tailwindConfig?.content)
      ? tailwindConfig.content.map((entry) =>
          typeof entry === 'string' && !path.isAbsolute(entry)
            ? path.resolve(ROOT_DIR, entry)
            : entry
        )
      : tailwindConfig?.content,
  };

  const result = await postcss([tailwindcssPlugin(resolvedConfig)]).process(v3InputCss, {
    from: INPUT_CSS,
    to: OUTPUT_CSS,
  });
  return result.css;
}

async function buildCss() {
  const inputCss = fs.readFileSync(INPUT_CSS, 'utf8');
  const configPath = path.join(ROOT_DIR, 'tailwind.config.js');
  delete require.cache[require.resolve(configPath)];
  const tailwindConfig = require(configPath);
  const htmlFiles = findHtmlFiles(DOCS_DIR).sort();

  const tailwindMod = await import('tailwindcss');
  const compiledCss =
    typeof tailwindMod.compile === 'function'
      ? await buildWithTailwindV4(tailwindMod.compile, inputCss, tailwindConfig, htmlFiles)
      : await buildWithTailwindV3(tailwindMod.default ?? tailwindMod, inputCss, tailwindConfig);

  fs.mkdirSync(path.dirname(OUTPUT_CSS), { recursive: true });
  fs.writeFileSync(OUTPUT_CSS, compiledCss, 'utf8');
  console.log(
    `Built ${path.relative(ROOT_DIR, OUTPUT_CSS)} (${compiledCss.length} bytes from ${htmlFiles.length} HTML files)`
  );
}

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
    if (filename && filename.endsWith('.html')) {
      schedule();
    }
  });
  fs.watch(INPUT_CSS, schedule);
  fs.watch(path.join(ROOT_DIR, 'tailwind.config.js'), schedule);
  console.log('Watching docs/**/*.html, styles/docs.css, and tailwind.config.js...');
}
