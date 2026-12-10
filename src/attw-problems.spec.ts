/**
 * @fileoverview The choice of `attw` findings that fail the published-types gate.
 * @layer tooling
 */

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const MODULE = resolve(__dirname, '..', 'scripts', 'attw-problems.mjs')

/** Calls one export of the ES module in a child process, the way the gate loads it. */
function call(name: string, ...args: readonly unknown[]): unknown {
  const program = `import * as gate from ${JSON.stringify(MODULE)}
console.log(JSON.stringify(gate.${name}(...${JSON.stringify(args)})))`
  const run = spawnSync('node', ['--input-type=module', '-e', program], { encoding: 'utf8' })
  return JSON.parse(run.stdout)
}

describe('servedProblems', () => {
  it('drops what only node10 and node16 require() see', () => {
    // These are the two modes an ES-module package with an `exports` map does not serve.
    const problems = [
      { kind: 'NoResolution', resolutionKind: 'node10' },
      { kind: 'CJSResolvesToESM', resolutionKind: 'node16-cjs' },
      { kind: 'InternalResolutionError', resolutionOption: 'node10' }
    ]

    expect(call('servedProblems', problems)).toEqual([])
  })

  it('keeps the same findings under node16 ESM and bundler', () => {
    // A failed import in a declaration file must still fail where consumers resolve.
    const problems = [
      { kind: 'NoResolution', resolutionKind: 'node16-esm' },
      { kind: 'NoResolution', resolutionKind: 'bundler' },
      { kind: 'InternalResolutionError', resolutionOption: 'node16' },
      { kind: 'InternalResolutionError', resolutionOption: 'bundler' }
    ]

    expect(call('servedProblems', problems)).toEqual(problems)
  })
})

describe('missingEntrypoints', () => {
  it('names a requested subpath the analysis does not hold', () => {
    // A subpath silently left out of the analysis would otherwise pass the gate.
    expect(call('missingEntrypoints', { './a': {} }, ['./a', './b'])).toEqual(['./b'])
  })
})
