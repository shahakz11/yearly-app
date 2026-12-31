module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts', '**/?(*.)+(spec|test).ts'],
  testPathIgnorePatterns: ['/node_modules/', '/tests/playwright/'],
  collectCoverageFrom: ['extension/**/*.js', 'gas/**/*.js', '!**/__tests__/**'],
  coverageThreshold: {
    global: {
      branches: 62,
      lines: 80,
      statements: 78,
      functions: 86,
    },
    './extension/background.js': {
      branches: 80,
      lines: 80,
      statements: 80,
      functions: 80,
    },
    './extension/content/dialogController.js': {
      branches: 73,
      lines: 92,
      statements: 88,
      functions: 96,
    },
    './extension/popup/popup.js': {
      branches: 63,
      lines: 84,
      statements: 82,
      functions: 79,
    },
    './extension/core/telemetry.js': {
      branches: 65,
      lines: 90,
      statements: 86,
      functions: 89,
    },
    './gas/AddOn.js': {
      branches: 60,
      lines: 77,
      statements: 76,
      functions: 86,
    },
    './extension/content/calendarDomAdapter.js': {
      branches: 80,
      lines: 85,
      statements: 85,
      functions: 85,
    },
    './extension/core/piiRedactor.js': {
      branches: 80,
      lines: 85,
      statements: 85,
      functions: 85,
    },
    './gas/PiiRedactor.js': {
      branches: 80,
      lines: 85,
      statements: 85,
      functions: 85,
    },
    './gas/BatchSyncHelper.js': {
      branches: 80,
      lines: 85,
      statements: 85,
      functions: 85,
    },
  },
};
