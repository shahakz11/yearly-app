module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts', '**/?(*.)+(spec|test).ts'],
  testPathIgnorePatterns: ['/node_modules/', '/tests/playwright/'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'extension/**/*.js',
    'gas/**/*.js',
    '!**/__tests__/**',
    '!extension/fixtures/**',
  ],
  coverageThreshold: {
    global: {
      branches: 50,
      lines: 68,
      statements: 66,
      functions: 72,
    },
    './extension/background.js': {
      branches: 80,
      lines: 80,
      statements: 80,
      functions: 80,
    },
  },
};
