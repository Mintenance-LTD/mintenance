/** @type {import('@jest/types').Config.InitialOptions} */
module.exports = {
  rootDir: '..',
  // Keep the absolute checkout path out of glob syntax. On Windows a
  // hidden parent directory can otherwise make the entire suite disappear.
  roots: ['<rootDir>/e2e'],
  testMatch: ['**/*.test.{ts,js}'],
  // Detox drives the app from Node. The Expo Babel preset rewrites public
  // env reads to expo/virtual/env, which can only be resolved in the app.
  // Detox's JSON log readers ship as ES modules. Transform only these
  // packages for Jest 29's CommonJS runtime, without the Expo app preset.
  transformIgnorePatterns: ['node_modules/(?!stream-(?:json|chain)/)'],
  transform: {
    '[/\\\\]stream-(?:json|chain)[/\\\\].+\\.js$': [
      'babel-jest',
      {
        babelrc: false,
        configFile: false,
        plugins: ['@babel/plugin-transform-modules-commonjs'],
      },
    ],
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
