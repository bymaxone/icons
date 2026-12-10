/**
 * @fileoverview Runs `attw` against the tarball this package would publish.
 * @layer tooling
 *
 * `attw --pack .` packs the tarball itself, and that is why this wrapper exists:
 * `npm publish --dry-run` exports `npm_config_dry_run`, the nested pack inherits
 * it, a dry pack writes no file, and attw fails with
 * `ENOENT: no such file or directory, open '<name>-<version>.tgz'`. attw offers
 * no way to clear the variable, so the gate could not run from inside
 * `prepublishOnly` — which is the one place it most needs to run, since that is
 * what stands between a manual `npm publish` and the registry.
 *
 * Packing here instead: the variable is dropped for the pack child, and attw is
 * handed a real tarball path. The check then holds identically from a shell, from
 * CI, from a dry run and from a real publish.
 *
 * Two kinds of entry point need naming, because attw resolves neither on its own:
 *
 * - The pattern subpath `./icons/*` is listed by attw as "(wildcard)" and never
 *   resolved, so every icon in the built `dist/metadata.json` is passed as an explicit
 *   `./icons/<name>`. An icon whose module was not built then fails as a resolution.
 * - `./sprite.svg` and the files under `./svg/*` are assets. TypeScript resolves no
 *   `.svg` specifier in any mode, so attw reports them as unresolved although they are
 *   delivered as declared; consumers reach them through a bundler's asset handling or a
 *   URL. They are excluded here, and `check:runtime` resolves them through `exports`.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import {
  closeSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { missingEntrypoints, servedProblems } from './attw-problems.mjs'

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const packDir = mkdtempSync(join(tmpdir(), 'attw-pack-'))

try {
  const packEnv = { ...process.env }
  delete packEnv['npm_config_dry_run']

  // `--ignore-scripts`: the artifact under inspection is the one already built,
  // not one this gate rebuilds underneath itself.
  execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', packDir], {
    cwd: rootDir,
    env: packEnv,
    stdio: 'pipe'
  })

  // Read the directory rather than parse stdout: npm writes notices there too, and
  // the last line is not reliably the filename.
  const packed = readdirSync(packDir).filter((name) => name.endsWith('.tgz'))
  if (packed.length !== 1) {
    throw new Error(`expected one tarball in ${packDir}, found ${packed.length}`)
  }

  const metadata = JSON.parse(readFileSync(join(rootDir, 'dist', 'metadata.json'), 'utf8'))
  const icons = Object.keys(metadata.icons).map((name) => `./icons/${name}`)
  // The React Native entries are checked as well: the fixed ones and every icon, not each flag
  // (the web flags are not listed either). attw only reads their declarations, so the optional
  // `react-native-svg` peer need not be installed for it.
  const native = [
    './native',
    './native/runtime',
    './native/brands',
    './native/flags',
    ...Object.keys(metadata.icons).map((name) => `./native/icons/${name}`)
  ]
  const entrypoints = [
    '--include-entrypoints',
    ...icons,
    ...native,
    '--exclude-entrypoints',
    './sprite.svg'
  ]
  // The tarball comes first: the entry-point options are variadic and would take it as one.
  // The JSON report is read here because attw's own exit status counts node10 findings that no
  // option drops without hiding the same rule everywhere (see `attw-problems.mjs`).
  const options = ['--profile', 'esm-only', '--format', 'json']
  // To a file, not a pipe: attw exits before a piped report is flushed, and it arrives cut.
  const reportPath = join(packDir, 'attw.json')
  const report = openSync(reportPath, 'w+')
  const attw = spawnSync('attw', [join(packDir, packed[0]), ...options, ...entrypoints], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', report, 'pipe']
  })
  // Read through the descriptor attw wrote to, from position 0: the path is not opened twice.
  const bytes = Buffer.alloc(fstatSync(report).size)
  readSync(report, bytes, 0, bytes.length, 0)
  closeSync(report)
  const output = bytes.toString('utf8')
  if (attw.error !== undefined || !output.startsWith('{')) {
    throw new Error(`attw did not report: ${attw.error?.message ?? attw.stderr}`)
  }

  const { analysis } = JSON.parse(output)
  const requested = ['.', ...icons, ...native]
  const missing = missingEntrypoints(analysis.entrypoints, requested)
  const failures = servedProblems(analysis.problems)
  if (missing.length > 0 || failures.length > 0) {
    console.error(JSON.stringify({ missing, failures: failures.slice(0, 20) }, null, 2))
    throw new Error(
      `${failures.length} problem(s) and ${missing.length} unanalysed entry point(s) in the published types`
    )
  }
  console.log(
    `✓ ${Object.keys(analysis.entrypoints).length} entry points resolve their types under node16 (from ESM) and bundler.`
  )
} finally {
  rmSync(packDir, { recursive: true, force: true })
}
