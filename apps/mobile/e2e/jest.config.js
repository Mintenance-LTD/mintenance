/** @type {import('@jest/types').Config.InitialOptions} */
module.exports = {
  rootDir: '..',
  testMatch: ['<rootDir>/e2e/**/*.test.{ts,js}'],
  // Detox drives the app from Node. The Expo Babel preset rewrites public
  // env reads to expo/virtual/env, which can only be resolved in the app.
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      { tsconfig: '<rootDir>/e2e/tsconfig.json', babelConfig: false },
    ],
  },
  // Includes cold simulator installation, welcome and first-run prompts.
  testTimeout: 240000,
  maxWorkers: 1,
  globalSetup: 'detox/runners/jest/globalSetup',
  globalTeardown: 'detox/runners/jest/globalTeardown',
  reporters: ['detox/runners/jest/reporter'],
  testEnvironment: 'detox/runners/jest/testEnvironment',
  verbose: true,
};
