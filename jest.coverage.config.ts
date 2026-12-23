import type { Config } from 'jest'

// jest-worker puts FORCE_COLOR=1 in a worker's environment when stdout is a terminal and
// supports-color has not been told otherwise, and Node then colours what a program spawned by
// a spec prints, so a spec comparing it with a literal reads escape codes. CI has no terminal
// and never sees it. Setting this while the config loads is early enough, because jest-worker
// reads the colour support when it starts its first worker; a later `globalSetup` is too late.
process.env.FORCE_COLOR = '0'
process.env.NO_COLOR = '1'

/**
 * Aggregated Jest configuration for release-time coverage.
 *
 * Scans the whole project (`rootDir: '.'`) rather than `src/` alone so that a
 * future integration or end-to-end suite added outside `src/` is picked up by
 * the same coverage run without a second config fork. Use this for
 * release-time validation (`pnpm test:cov:all`) and CI gates. Day-to-day
 * development should still prefer the faster `pnpm test:cov`, which only
 * runs the unit suite via `jest.config.ts`.
 */
// Dependencies that ship only ES modules, which this CommonJS runtime cannot require, so Jest
// transpiles them: css-what, and the DOM packages css-select reads through svgo. The major is
// named so that the CommonJS majors of domhandler and domelementtype stay untouched.
const ESM_ONLY_PNPM =
  'css-what|domutils@4|dom-serializer@3|domhandler@6|domelementtype@3|entities@9'
const ESM_ONLY_PACKAGE = 'css-what|domutils|dom-serializer|domhandler|domelementtype|entities'

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  testMatch: [
    '<rootDir>/src/**/*.spec.ts',
    '<rootDir>/src/**/*.spec.tsx',
    '<rootDir>/src/**/*.test.ts'
  ],
  // This config scans the whole project (rootDir '.'), so exclude build output
  // and Stryker sandboxes: both hold copies of `src/` that share the package's
  // Haste module name, which otherwise crashes jest-haste-map with
  // "dupMap.get is not a function" on the `@bymax-one/icons` alias.
  modulePathIgnorePatterns: ['<rootDir>/dist/', '<rootDir>/.stryker-tmp/'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'json'],
  // Mirror the subpath aliases declared in tsconfig.json "paths" so tests and
  // production code resolve the same module instance; a dual-package hazard
  // would make identity checks fail across subpath boundaries.
  moduleNameMapper: {
    '^@bymax-one/icons$': '<rootDir>/src/index.ts',
    '^@bymax-one/icons/brands$': '<rootDir>/src/brands/index.ts',
    '^@bymax-one/icons/brands/([a-z0-9-]+)$': '<rootDir>/src/brands/generated/$1.ts',
    '^@bymax-one/icons/flags$': '<rootDir>/src/flags/index.ts',
    '^@bymax-one/icons/flags/([a-z0-9-]+)$': '<rootDir>/src/flags/generated/$1.ts',
    '^@bymax-one/icons/icons/([a-z0-9-]+)$': '<rootDir>/src/icons/generated/$1/index.ts',
    '^@bymax-one/icons/grid$': '<rootDir>/src/grid/index.ts',
    '^@bymax-one/icons/meta$': '<rootDir>/src/meta/index.ts',
    '^@bymax-one/icons/native$': '<rootDir>/src/native/index.ts',
    '^@bymax-one/icons/native/brands$': '<rootDir>/src/native/brands/index.ts',
    '^@bymax-one/icons/native/brands/([a-z0-9-]+)$': '<rootDir>/src/native/generated/brands/$1.ts',
    '^@bymax-one/icons/native/flags$': '<rootDir>/src/native/flags/index.ts',
    '^@bymax-one/icons/native/flags/([a-z0-9-]+)$': '<rootDir>/src/native/generated/flags/$1.ts',
    '^@bymax-one/icons/native/icons/([a-z0-9-]+)$':
      '<rootDir>/src/native/generated/icons/$1/index.ts',
    '^@bymax-one/icons/native/runtime$': '<rootDir>/src/native/runtime/index.ts',
    '^@bymax-one/icons/runtime$': '<rootDir>/src/runtime/index.ts'
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.jest.json'
      }
    ],
    // The ES-module-only dependencies named above are the ones transpiled.
    [`\\.pnpm/(${ESM_ONLY_PNPM})[^/]*/.+\\.js$`]: [
      'ts-jest',
      { tsconfig: { allowJs: true }, diagnostics: false }
    ]
  },
  transformIgnorePatterns: [`/node_modules/(?!\\.pnpm/(${ESM_ONLY_PNPM})|(${ESM_ONLY_PACKAGE})/)`],
  collectCoverageFrom: [
    'src/**/*.ts',
    'src/**/*.tsx',
    '!src/**/*.spec.ts',
    '!src/**/*.spec.tsx',
    '!src/**/*.test.ts',
    '!src/**/__tests__/**',
    '!src/**/index.ts',
    '!src/**/*.d.ts',
    // Written by the generator; proven by the render smoke test, not by line coverage.
    '!src/**/generated/**'
  ],
  coverageReporters: ['text', 'lcov', 'clover'],
  coverageThreshold: {
    global: {
      branches: 100,
      functions: 100,
      lines: 100,
      statements: 100
    }
  },
  testTimeout: 30_000,
  maxWorkers: '50%',
  workerIdleMemoryLimit: '1GB',
  clearMocks: true,
  restoreMocks: true,
  passWithNoTests: process.env['CI'] !== 'true'
}

export default config
