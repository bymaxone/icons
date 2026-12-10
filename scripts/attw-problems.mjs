/**
 * @fileoverview Chooses which `attw` findings fail the gate for a package of ES modules only.
 * @layer tooling
 */

/** The resolution modes this package does not serve: node10, and `require` under node16 types. */
const UNSERVED_KINDS = new Set(['node10', 'node16-cjs'])

/**
 * The findings that reach a consumer this package serves.
 *
 * `attw --profile esm-only` drops the findings of one resolution kind, but keeps the failed
 * imports inside declaration files, which carry a resolution option instead. Under node10 every
 * subpath specifier fails that way, since node10 does not read `exports`. Ignoring the rule by
 * name would also hide it under node16 and bundler, so the findings are chosen here.
 *
 * @param {ReadonlyArray<{ kind: string, resolutionKind?: string, resolutionOption?: string }>} problems
 *   The `analysis.problems` list of `attw -f json`.
 * @returns {Array<{ kind: string, resolutionKind?: string, resolutionOption?: string }>} Those that fail.
 */
export function servedProblems(problems) {
  return problems.filter(
    ({ resolutionKind, resolutionOption }) =>
      !UNSERVED_KINDS.has(resolutionKind) && resolutionOption !== 'node10'
  )
}

/**
 * The requested entry points that `attw` did not analyse.
 *
 * @param {Readonly<Record<string, unknown>>} analysed The `analysis.entrypoints` map.
 * @param {readonly string[]} requested The subpaths passed to `attw`, as `./name`.
 * @returns {string[]} The subpaths missing from the analysis.
 */
export function missingEntrypoints(analysed, requested) {
  return requested.filter((subpath) => !Object.hasOwn(analysed, subpath))
}
