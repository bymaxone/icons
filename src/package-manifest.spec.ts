/**
 * @fileoverview Pins the zero-dependency contract of the published manifest and the shape of
 * its React Native entries.
 * @layer Tests
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Condition {
  types: string
  default: string
}

interface Manifest {
  dependencies?: Record<string, string>
  sideEffects?: boolean
  engines?: { node?: string }
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
  exports: Record<string, Condition | string>
}

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as Manifest

const NATIVE_SUBPATHS = [
  './native',
  './native/runtime',
  './native/brands',
  './native/flags',
  './native/brands/*',
  './native/flags/*',
  './native/icons/*'
]

describe('package.json', () => {
  it('supports the current Node line only', () => {
    // Scenario: the package states one Node major, the one CI builds and tests on; an older
    // floor would claim a runtime nothing here proves.
    expect(manifest.engines?.node).toBe('>=26.0.0')
  })

  it('declares an explicit, empty dependencies object', () => {
    /**
     * Scenario: the library ships with zero runtime dependencies (React is a peer).
     * The empty object is the stated contract in CLAUDE.md and the README security
     * table, so a missing field or any entry fails here instead of in a review.
     */
    expect(manifest.dependencies).toEqual({})
  })

  it('stays free of side effects', () => {
    /**
     * Scenario: bundlers drop the unused icons of a namespace import only while the
     * manifest says no module has side effects, native entries included.
     */
    expect(manifest.sideEffects).toBe(false)
  })

  it('declares react-native-svg as an optional peer and react-native as none', () => {
    /**
     * Scenario: a web consumer installs nothing new, so the native renderer is an optional
     * peer; react-native is required by react-native-svg and is never declared here. The
     * range stays inside the one supported major.
     */
    expect(manifest.peerDependencies?.['react-native-svg']).toBe('^15.16.2')
    expect(manifest.peerDependenciesMeta).toEqual({ 'react-native-svg': { optional: true } })
    expect(Object.keys(manifest.peerDependencies ?? {})).not.toContain('react-native')
  })

  it.each(Object.entries(manifest.exports).filter(([, entry]) => typeof entry !== 'string'))(
    'exports %s as one ES module with its types',
    (_subpath, entry) => {
      /**
       * Scenario: the package ships ES modules only. `default` and not `import`, so that
       * `require()` of the module still resolves on a Node that loads ESM synchronously.
       */
      const { types, default: file } = entry as Condition
      expect(Object.keys(entry)).toEqual(['types', 'default'])
      expect(file).toMatch(/^\.\/dist\/.*index\.mjs$/)
      expect(types).toBe(file.replace(/\.mjs$/, '.d.ts'))
    }
  )

  it.each(NATIVE_SUBPATHS)('exports %s from dist/native', (subpath) => {
    /**
     * Scenario: every native subpath resolves under dist/native, with no react-native
     * condition (Metro takes `default`).
     */
    const entry = manifest.exports[subpath]
    if (entry === undefined || typeof entry === 'string')
      throw new Error(`${subpath} must be a condition object`)
    expect(entry.default.startsWith('./dist/native/')).toBe(true)
  })
})
