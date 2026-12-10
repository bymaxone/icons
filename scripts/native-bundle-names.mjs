/**
 * @fileoverview Reads what a built React Native bundle exports from its text, and where a
 * `./native` subpath resolves. Shared by `check-consumer-runtime.mjs` and
 * `dogfood-smoke-test.mjs`.
 * @layer scripts
 *
 * The React Native entries cannot be loaded under Node: they import `react-native-svg`, whose
 * source is Flow that only Metro compiles. The gates therefore never import them; they resolve
 * the specifier through the package's `exports` map and read the export names off the bundle
 * text, which tsup writes in a fixed shape (`export { A, B }` and `export { A } from '...'`).
 */

import { readFileSync } from 'node:fs'

/**
 * The names a built bundle exports.
 *
 * @param {string} file - An `index.mjs` of the built package.
 * @returns {string[]} The sorted export names.
 */
export function bundleExportNames(file) {
  const source = readFileSync(file, 'utf8')
  const names = new Set()
  for (const match of source.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of match[1].split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
      if (name) names.add(name)
    }
  }
  return [...names].sort()
}

/**
 * The failures of one built package's native subpaths: a resolved file that is not the
 * expected one, or an export list that differs from the expected one. A consumer reaches
 * the same module by `import` and by `require()`, so both resolutions are held to it.
 *
 * @param {Record<string, string[]>} nativeExports - Expected export names per native subpath.
 * @param {Record<string, { import: string, require: string }>} resolved - Absolute paths each
 *   subpath resolved to for `import` and for `require()`, as a consumer's resolver returned them.
 * @param {(subpath: string) => string} expectedFile - The package-relative file the `exports`
 *   map declares for a subpath.
 * @returns {string[]} The failures; empty when every subpath resolves and exports its names.
 */
export function nativeFailures(nativeExports, resolved, expectedFile) {
  const failures = []
  const resolvedBySubpath = new Map(Object.entries(resolved))
  for (const [subpath, names] of Object.entries(nativeExports)) {
    const where = resolvedBySubpath.get(subpath)
    const expected = expectedFile(subpath)
    for (const [loader, actual] of [
      ['import', where?.import],
      ['require()', where?.require]
    ]) {
      if (actual === undefined) failures.push(`${subpath} did not resolve for ${loader}`)
      else if (!actual.endsWith(`/${expected}`)) {
        failures.push(`${subpath} resolved to ${actual} for ${loader}, expected ${expected}`)
      }
    }
    if (!where?.import?.endsWith(`/${expected}`)) continue
    const found = bundleExportNames(where.import)
    if (JSON.stringify(found) !== JSON.stringify([...names].sort())) {
      const missing = names.filter((name) => !found.includes(name))
      const extra = found.filter((name) => !names.includes(name))
      failures.push(
        `${subpath} exports differ: missing ${JSON.stringify(missing.slice(0, 5))}, extra ${JSON.stringify(extra.slice(0, 5))}`
      )
    }
  }
  return failures
}

/**
 * The package-relative file the `exports` map declares for a subpath. An exact key wins;
 * otherwise the pattern key (`./native/icons/*`) whose `*` stands for the rest of the subpath.
 *
 * @param {Record<string, any>} exportsMap - `package.json` "exports".
 * @param {string} subpath - A subpath such as `./native/icons/check`.
 * @returns {string} The file, without a leading `./`.
 */
export function declaredFile(exportsMap, subpath) {
  const table = new Map(Object.entries(exportsMap))
  let entry = table.get(subpath)
  let star = ''
  if (entry === undefined) {
    const key = [...table.keys()].find(
      (candidate) => candidate.endsWith('/*') && subpath.startsWith(candidate.slice(0, -1))
    )
    if (key === undefined) throw new Error(`no exports entry for ${subpath}`)
    entry = table.get(key)
    star = subpath.slice(key.length - 1)
  }
  return entry.default.replace(/^\.\//, '').replaceAll('*', star)
}

/**
 * The files of the native subpaths, relative to `dist/`, for the bundle scans.
 *
 * @param {string[]} subpaths - The native subpaths.
 * @returns {string[]} For `./native/brands`, `native/brands/index`; for `./native`, `native/index`.
 */
export function nativeEntries(subpaths) {
  return subpaths.map((subpath) =>
    subpath === './native' ? 'native/index' : `${subpath.slice(2)}/index`
  )
}
