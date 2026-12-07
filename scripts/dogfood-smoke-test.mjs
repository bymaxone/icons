#!/usr/bin/env node
/**
 * Dogfood smoke test: validates the published package shape before tagging.
 *
 * What this script validates:
 *   1. Build artifacts exist for every subpath (ESM, CJS, .d.ts)
 *   2. Named exports resolve from ESM for every subpath
 *   3. Named exports resolve from CJS for every subpath
 *   4. The packed tarball contains only dist/ + meta files
 *   5. A minimal consumer, scaffolded in an OS temp dir, installs the packed
 *      tarball via a `file:` dependency and resolves every subpath from both
 *      ESM and CJS through the published `exports` map
 *   6. The same consumer renders a fixture icon made with the installed
 *      `createIcon`, and every generated component, through `react-dom/server`
 *
 * The subpaths and the names each must export are read from the built
 * `dist/metadata.json` (see `package-expectations.mjs`), so every icon and brand the
 * build holds is covered, and a build with none still checks the runtime, `./meta` and
 * `./brands`.
 *
 * Exit codes:
 *   0: all assertions pass
 *   1: one or more assertions failed (details printed to stderr)
 *   2: build artifacts missing (run `pnpm build` first)
 *
 * Usage:
 *   pnpm build && node scripts/dogfood-smoke-test.mjs
 *
 * With `PACKAGE_TARBALL` set, that tarball is checked and installed instead of a fresh pack.
 */

import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFileSync, execSync, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

import { describeFailure, runProbe } from './consumer-probe.mjs'
import { bundleExportNames } from './native-bundle-names.mjs'
import { packageExpectations } from './package-expectations.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const pkg = require(resolve(ROOT, 'package.json'))

if (!existsSync(resolve(ROOT, 'dist', 'metadata.json'))) {
  console.error('Missing build artifact: dist/metadata.json. Run "pnpm build" first.')
  process.exit(2)
}

// Named runtime exports each subpath must resolve to, one subpath per JavaScript entry of
// package.json "exports" and one per icon of the build. Type-only exports are erased in
// the emitted JS and so are intentionally absent here; the structural checks below (build
// artifacts, subpath resolution, tarball contents) gate the rest of the package shape.
const EXPECTED = packageExpectations(ROOT)
const EXPECTED_EXPORTS = EXPECTED.exports
const SUBPATHS = Object.keys(EXPECTED_EXPORTS)
// The React Native subpaths. They import `react-native-svg`, Flow source that Node cannot run
// and that the consumer below does not install, so they are checked for their artifacts, for
// the names their bundles export (read from the text) and for resolution, never loaded.
const NATIVE_EXPORTS = EXPECTED.nativeExports
const NATIVE_SUBPATHS = Object.keys(NATIVE_EXPORTS)

// React is the package's peer, so the consumer installs it beside the tarball, at
// the versions this repository tests against: the render below then exercises the
// same React the specs do.
const REACT_VERSIONS = {
  react: require('react/package.json').version,
  'react-dom': require('react-dom/package.json').version
}

const ALLOWED_TARBALL_PATHS = [
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'TRADEMARKS.md',
  'dist/'
]

let failures = 0
let consumerDir
let packOutDir

function fail(msg) {
  console.error(`  FAIL: ${msg}`)
  failures++
}

function pass(msg) {
  console.log(`  PASS: ${msg}`)
}

function section(title) {
  console.log(`\n${title}`)
}

function specifierFor(subpath) {
  return subpath === '.' ? pkg.name : `${pkg.name}${subpath.slice(1)}`
}

/**
 * Resolve a subpath's artifacts from the `exports` map as declared.
 *
 * `types` is declared per condition — `import` resolves `.d.ts`, `require`
 * resolves `.d.cts` — so a CommonJS consumer lands on declarations for the right
 * module format. Reading both is what makes this check notice a `.d.cts` that was
 * never emitted, which is the half a single shared `types` entry used to hide.
 */
function distArtifactsFor(subpath) {
  // `./icons/<name>`, `./brands/<name>`, `./flags/<name>` and their `./native/` counterparts are served by
  // the matching `*` patterns: the `*` stands for the name.
  const declared = new Map(Object.entries(pkg.exports))
  const patternKey = [
    './icons/',
    './brands/',
    './flags/',
    './native/icons/',
    './native/brands/',
    './native/flags/'
  ]
    .map((prefix) => `${prefix}*`)
    .find((key) => subpath.startsWith(key.slice(0, -1)))
  const pattern = patternKey === undefined ? undefined : declared.get(patternKey)
  const name = patternKey === undefined ? '' : subpath.slice(patternKey.length - 1)
  const entry =
    pattern === undefined
      ? declared.get(subpath)
      : JSON.parse(JSON.stringify(pattern).replaceAll('*', name))
  const strip = (value, where) => {
    // A clear failure beats `p.replace is not a function`: the shape of the
    // `exports` map is exactly what this script exists to check, so a malformed
    // one has to say which subpath and which condition is wrong.
    if (typeof value !== 'string') {
      console.error(
        `Malformed exports entry for "${subpath}": ${where} is ${JSON.stringify(value)}, expected a path string.`
      )
      process.exit(2)
    }
    return value.replace(/^\.\//, '')
  }
  if (entry === undefined || entry.import === undefined || entry.require === undefined) {
    console.error(
      `Missing exports entry for "${subpath}": expected per-condition "import" and "require" objects.`
    )
    process.exit(2)
  }
  return {
    esmTypes: strip(entry.import.types, 'import.types'),
    cjsTypes: strip(entry.require.types, 'require.types'),
    esm: strip(entry.import.default, 'import.default'),
    cjs: strip(entry.require.default, 'require.default')
  }
}

function checkBuildArtifacts() {
  section('1. Build artifacts')
  for (const subpath of [...SUBPATHS, ...NATIVE_SUBPATHS]) {
    const { esmTypes, cjsTypes, esm, cjs } = distArtifactsFor(subpath)
    for (const f of [esmTypes, cjsTypes, esm, cjs]) {
      const abs = resolve(ROOT, f)
      if (!existsSync(abs)) {
        console.error(`Missing build artifact: ${f}. Run "pnpm build" first.`)
        process.exit(2)
      }
      pass(f)
    }
  }
}

async function checkNamedExports() {
  for (const [subpath, expected] of Object.entries(EXPECTED_EXPORTS)) {
    const { esm, cjs } = distArtifactsFor(subpath)

    section(`2. ESM named exports: ${subpath}`)
    const esmModule = await import(resolve(ROOT, esm))
    for (const name of expected) {
      if (name in esmModule) pass(`export ${name}`)
      else fail(`Missing export: ${name}`)
    }
    if (expected.length === 0) pass('no named exports declared yet')

    section(`3. CJS named exports: ${subpath}`)
    const cjsModule = require(resolve(ROOT, cjs))
    for (const name of expected) {
      if (name in cjsModule) pass(`cjs export ${name}`)
      else fail(`Missing CJS export: ${name}`)
    }
    if (expected.length === 0) pass('no named exports declared yet')
  }
}

function checkNativeNamedExports() {
  for (const [subpath, expected] of Object.entries(NATIVE_EXPORTS)) {
    const { esm, cjs } = distArtifactsFor(subpath)
    section(`2/3. Native export names read from the bundles: ${subpath}`)
    for (const [label, file] of [
      ['ESM', esm],
      ['CJS', cjs]
    ]) {
      const found = bundleExportNames(resolve(ROOT, file))
      const missing = expected.filter((name) => !found.includes(name))
      const extra = found.filter((name) => !expected.includes(name))
      if (missing.length === 0 && extra.length === 0) {
        pass(`${label} bundle exports exactly ${expected.length} name(s)`)
      } else {
        fail(
          `${label} ${subpath}: missing ${JSON.stringify(missing.slice(0, 5))}, extra ${JSON.stringify(extra.slice(0, 5))}`
        )
      }
    }
  }
}

function listTarball(tarballPath) {
  const listing = execFileSync('tar', ['-tzf', tarballPath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  // npm puts every entry under `package/`.
  const entries = listing.split('\n').filter(Boolean)
  return { tarballPath, files: entries.map((entry) => ({ path: entry.replace(/^package\//, '') })) }
}

function packTarball() {
  const given = process.env['PACKAGE_TARBALL']
  if (given) return listTarball(resolve(given))
  packOutDir = mkdtempSync(join(tmpdir(), 'dogfood-pack-'))
  const packJson = execSync(`npm pack --json --pack-destination "${packOutDir}"`, {
    cwd: ROOT,
    encoding: 'utf8',
    // The JSON lists every packed file, and the list outgrew the 1 MiB default.
    maxBuffer: 64 * 1024 * 1024
  })
  const [result] = JSON.parse(packJson)
  return { tarballPath: resolve(packOutDir, result.filename), files: result.files }
}

function checkTarballContents(files) {
  section('4. Tarball contents')
  const unexpectedFiles = files
    .map((f) => f.path)
    .filter((f) => !ALLOWED_TARBALL_PATHS.some((prefix) => f === prefix || f.startsWith(prefix)))
  if (unexpectedFiles.length === 0) {
    pass(`Tarball contains only dist/ + meta files (${files.length} entries)`)
  } else {
    for (const f of unexpectedFiles) fail(`Unexpected file in tarball: ${f}`)
  }
}

function scaffoldConsumer(tarballPath) {
  consumerDir = mkdtempSync(join(tmpdir(), 'dogfood-consumer-'))
  const consumerPkgJson = {
    name: 'dogfood-consumer',
    version: '0.0.1',
    type: 'module',
    dependencies: { [pkg.name]: `file:${tarballPath}`, ...REACT_VERSIONS }
  }
  writeFileSync(resolve(consumerDir, 'package.json'), JSON.stringify(consumerPkgJson, null, 2))
  return spawnSync('pnpm', ['install', '--no-frozen-lockfile'], {
    cwd: consumerDir,
    encoding: 'utf8',
    timeout: 60_000
  })
}

function checkConsumerResolution() {
  const esmScript = SUBPATHS.map((s) => `import(${JSON.stringify(specifierFor(s))})`)
  const esmProbe = [
    `Promise.all([${esmScript.join(', ')}])`,
    '.then(() => process.exit(0))',
    '.catch((e) => { console.error(e); process.exit(5) })'
  ].join('')
  const esmResult = runProbe(consumerDir, 'probe-esm.mjs', esmProbe)
  if (esmResult.status === 0) pass('ESM specifiers resolve via exports map from consumer cwd')
  else fail(`Consumer ESM import failed (${describeFailure(esmResult)})`)

  const cjsLines = SUBPATHS.map((s) => `require(${JSON.stringify(specifierFor(s))})`).join('\n')
  const cjsResult = runProbe(consumerDir, 'probe-cjs.cjs', cjsLines)
  if (cjsResult.status === 0) pass('CJS specifiers resolve via exports map from consumer cwd')
  else fail(`Consumer CJS require failed (${describeFailure(cjsResult)})`)

  // Native subpaths are resolved, not loaded (see NATIVE_SUBPATHS), and the resolved file must exist.
  const nativeSpecifiers = JSON.stringify(NATIVE_SUBPATHS.map(specifierFor))
  const nativeEsmProbe = [
    "import { existsSync } from 'node:fs'",
    "import { fileURLToPath } from 'node:url'",
    `for (const s of ${nativeSpecifiers}) {`,
    '  if (!existsSync(fileURLToPath(import.meta.resolve(s)))) { console.error(s); process.exit(5) }',
    '}'
  ].join('\n')
  const nativeEsm = runProbe(consumerDir, 'probe-native-esm.mjs', nativeEsmProbe)
  if (nativeEsm.status === 0) {
    pass(
      `${NATIVE_SUBPATHS.length} native specifiers resolve in ESM without react-native-svg installed`
    )
  } else fail(`Consumer native ESM resolve failed (${describeFailure(nativeEsm)})`)
  const nativeCjs = runProbe(
    consumerDir,
    'probe-native-cjs.cjs',
    `${nativeSpecifiers}.forEach((s) => { if (!require('node:fs').existsSync(require.resolve(s))) process.exit(5) })`
  )
  if (nativeCjs.status === 0) {
    pass(
      `${NATIVE_SUBPATHS.length} native specifiers resolve in CJS without react-native-svg installed`
    )
  } else fail(`Consumer native CJS resolve failed (${describeFailure(nativeCjs)})`)
}

function checkConsumerRender() {
  section('6. Consumer render smoke (react-dom/server)')
  const probe = [
    "import { createElement } from 'react'",
    "import { renderToStaticMarkup } from 'react-dom/server'",
    `import { createIcon } from ${JSON.stringify(pkg.name)}`,
    "const FixtureIcon = createIcon('fixture', [['path', { d: 'M4 12h16' }]])",
    "const html = renderToStaticMarkup(createElement(FixtureIcon, { title: 'Fixture' }))",
    'const expected = [\'viewBox="0 0 24 24"\', \'role="img"\', \'aria-label="Fixture"\',',
    '  \'class="bx-icon bx-icon-fixture"\', \'<title>Fixture</title><path d="M4 12h16"></path>\']',
    'const missing = expected.filter((part) => !html.includes(part))',
    'if (missing.length) { console.error(html); process.exit(6) }',
    `for (const { subpath, name, className } of ${JSON.stringify(EXPECTED.components)}) {`,
    `  const module = await import(${JSON.stringify(pkg.name)} + subpath.slice(1))`,
    "  const markup = renderToStaticMarkup(createElement(module[name], { title: 'Named' }))",
    "  const named = markup.includes('role=\"img\"') && markup.includes('<title>Named</title>')",
    '  if (!named || !markup.includes(`class="${className}"`)) { console.error(markup); process.exit(7) }',
    '}'
  ].join('\n')
  const result = runProbe(consumerDir, 'probe-render.mjs', probe)
  if (result.status === 0) {
    pass(
      `a fixture icon and ${EXPECTED.components.length} generated component(s) render from the installed tarball`
    )
  } else fail(`Consumer render failed (${describeFailure(result)})`)
}

function checkConsumerInstall() {
  section('5. Consumer file: install smoke (packed tarball)')
  const { tarballPath, files } = packTarball()
  checkTarballContents(files)

  const installResult = scaffoldConsumer(tarballPath)
  if (installResult.status !== 0) {
    fail(`pnpm install in consumer failed: ${installResult.stderr}`)
    return
  }
  pass('pnpm install with packed tarball succeeded')
  checkConsumerResolution()
  checkConsumerRender()
}

function cleanup() {
  for (const dir of [consumerDir, packOutDir]) {
    if (!dir) continue
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Best-effort cleanup: a leftover temp dir does not affect correctness.
    }
  }
}

checkBuildArtifacts()
await checkNamedExports()
checkNativeNamedExports()
try {
  checkConsumerInstall()
} catch (err) {
  fail(`Consumer scaffolding failed: ${err instanceof Error ? err.message : String(err)}`)
} finally {
  cleanup()
}

console.log('')
if (failures === 0) {
  console.log('All dogfood smoke assertions passed.')
  process.exit(0)
} else {
  console.error(`${failures} assertion(s) failed.`)
  process.exit(1)
}
