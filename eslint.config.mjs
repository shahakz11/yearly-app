import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const UNUSED_VARS_OPTIONS = {
  argsIgnorePattern: '^_',
  varsIgnorePattern: '^_',
  caughtErrorsIgnorePattern: '^_',
};

export default [
  // Global ignores for generated artifacts, docs, and non-source assets
  {
    ignores: [
      'node_modules/**',
      'docs/**',
      'marketing-kit/**',
      'private/**',
      'dist/**',
      'build/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      '.expo/**',
      'scratch/**',
      'mcp_servers/**',
      'internal-docs/**',
      'marketplace-assets/**',
      '*.zip',
    ],
  },

  // Base JavaScript recommended rules
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': ['error', UNUSED_VARS_OPTIONS],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },

  // Scoped TypeScript recommended rules for all .ts / .tsx files
  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: ['**/*.{ts,tsx}'],
  })),
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', UNUSED_VARS_OPTIONS],
    },
  },

  // Target 1: Expo / React Native TypeScript files in app/ and src/
  {
    files: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2021,
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },

  // Target 2: Shared TypeScript modules and Jest / Playwright test suites
  {
    files: [
      'shared/**/*.ts',
      'tests/**/*.ts',
      'gas/__tests__/**/*.ts',
      'src/**/__tests__/**/*.ts',
      'playwright.config.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
        ...globals.browser,
      },
    },
  },
  {
    files: ['shared/**/*.ts'],
    ignores: ['shared/__tests__/**/*.ts'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['**/__tests__/**/*.ts', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': 'off',
    },
  },

  // Target 3: Chrome Extension Manifest V3 files in extension/
  {
    files: ['extension/**/*.js'],
    ignores: ['extension/core/CoreEngine.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        ...globals.webextensions,
        ...globals.commonjs,
        chrome: 'readonly',
        importScripts: 'readonly',
        define: 'readonly',
        AutoGifterCore: 'readonly',
        AutoGifterStorage: 'readonly',
        AutoGifterTelemetry: 'readonly',
        AutoGifterDialogController: 'readonly',
        AutoGifterCalendarDomAdapter: 'readonly',
        AutoGifterPiiRedactor: 'readonly',
        PiiRedactor: 'readonly',
      },
    },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['extension/core/telemetry.js'],
    rules: {
      // Dedicated structured telemetry logger outputs INFO/DEBUG entries to browser console
      'no-console': ['error', { allow: ['log', 'warn', 'error'] }],
    },
  },

  // Target 4: Google Apps Script V8 runtime files in gas/*.js
  {
    files: ['gas/*.js'],
    ignores: ['gas/CoreEngine.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.es2021,
        ...globals.commonjs,
        console: 'readonly',
        Logger: 'readonly',
        Calendar: 'readonly',
        CalendarApp: 'readonly',
        CardService: 'readonly',
        ContentService: 'readonly',
        PropertiesService: 'readonly',
        ScriptApp: 'readonly',
        LockService: 'readonly',
        CacheService: 'readonly',
        Session: 'readonly',
        Utilities: 'readonly',
        UrlFetchApp: 'readonly',
        HtmlService: 'readonly',
        AutoGifterCore: 'readonly',
        Observability: 'readonly',
        PiiRedactor: 'readonly',
        ReminderHelper: 'readonly',
        BatchSyncHelper: 'readonly',
        globalThis: 'readonly',
      },
    },
    rules: {
      // Honor existing /* global ... */ declarations in gas/*.js alongside V8 globals
      'no-redeclare': ['error', { builtinGlobals: false }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['gas/Observability.js'],
    rules: {
      // Dedicated Stackdriver structured logger outputs JSON payloads via console.log
      'no-console': ['error', { allow: ['log', 'warn', 'error'] }],
    },
  },
  {
    files: ['gas/PiiRedactor.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
        define: 'readonly',
      },
    },
  },

  // Target 5: Universal CommonJS / UMD bundles and root JS config files
  {
    files: [
      'shared/CoreEngine.js',
      'extension/core/CoreEngine.js',
      'gas/CoreEngine.js',
      'shared/piiRedactor.js',
      'jest.config.js',
      'tailwind.config.js',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.node,
        ...globals.browser,
        define: 'readonly',
        globalThis: 'readonly',
        self: 'readonly',
        window: 'readonly',
      },
    },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },

  // Node.js tooling & CLI scripts
  {
    files: ['eslint.config.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['scripts/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-console': 'off',
    },
  },

  // Disable ESLint formatting rules that conflict with Prettier
  eslintConfigPrettier,
];
