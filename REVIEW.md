# Review instructions

This is an npm icon library, not an application. Components are generated from SVG and
metadata sources; the published package has zero direct dependencies.

## What Important means here

Reserve 🔴 Important for findings that would break behavior, leak data, or break a consumer:
incorrect logic with a concrete trigger, markup built from a string, a silent rename or
removed alias, a hand edit to generated code, or a drawing that is not an original Bymax
work (brand marks and country flags excepted). Wording, naming and refactoring suggestions are Nit at most, except under
"Escalations".

## Escalations

Treat these as 🔴 Important even though they look stylistic:

- Any new suppression: `eslint-disable` in any form, `@ts-ignore`, `@ts-expect-error`,
  `@ts-nocheck`, `as any`, `as unknown as <T>` hiding a real type error, `istanbul ignore`.
  A `// Stryker disable next-line <Mutator>: <reason>` directive is required, not a
  suppression; one with no reason, or over a mutant a test could kill, is the finding.
- A diff that weakens a gate: a deleted lint rule, a lowered coverage or mutation threshold,
  a widened ignore glob, or a React import or `lib` entry added to `src/meta/`.
- Hardcoded credentials, tokens or keys, anywhere.
- `--no-verify` or `--skip-checks` added to a script, hook or workflow.
- A pull request that adds or changes an SVG under `icons/` (`icons/brands/` excepted)
  without the checked box "This drawing is an original Bymax work." in its description.

## Always check

- Components never use `dangerouslySetInnerHTML`, `innerHTML`, JSX strings or runtime SVG
  parsing, and no consumer prop becomes markup; `title` is text and an attribute value only.
- Components are pure: no hook, no context, no `'use client'`, no `forwardRef`.
- A change under `src/**/generated/` has a matching change in `icons/` or the generator;
  otherwise the next `pnpm generate` reverts it.
- SVG sources use only `path`, `line`, `polyline`, `polygon`, `circle`, `ellipse`, `rect`,
  with no `transform`, `style`, `id`, `class`, `filter`, `<use>`, gradient or mask.
- A drawing reproducing the construction of a known open-source icon (Lucide, Tabler,
  Phosphor, Heroicons) is a finding with the two named; primitive glyphs (plus, close,
  chevrons, arrows) may coincide. Outside brand marks and country flags, a pasted, traced
  or modified third-party path never passes. A flag keeps the path data of the pinned
  `country-flag-icons` version byte for byte, so its geometry being third-party is by design.
- An icon renamed without its old name kept as a deprecated alias with
  `toBeRemovedInVersion`, or a removed alias, is a breaking change shipped silently.
- A brand mark is the owner's geometry, filled, monochrome `currentColor`, with `source`,
  `guidelines`, `license` and `retrievedAt` in its metadata and a line in `TRADEMARKS.md`; a
  brand name outside `icons/brands/` is a finding.
- A change to `README.md`, `CHANGELOG.md` or `TRADEMARKS.md` ships in the package, so it
  needs a version bump and a `## [x.y.z]` CHANGELOG section in the same pull request.
- No new direct dependency: `"dependencies"` stays empty and `react` is the only required peer (`react-native-svg` is an optional peer).
- Everything published is English: code, comments, JSDoc, tests, errors, docs, commit and
  pull request text. No text attributes authorship to an AI tool.
- A claim in a finding about a library cites the file read in this tree, with file and line.

## Settled, do not report

- Do not propose a major version bump for a breaking change, and do not assert strict
  SemVer: the `CHANGELOG.md` entry is the compatibility contract.
- Do not propose pinning `bymaxone/.github` reusable workflows to a SHA; third-party actions
  are pinned by SHA. The one exception is `agents-sync.yml`: it is handed the sync App's
  private key, so its caller pins it to a release commit; do not propose moving it back to
  `@v1`.
- Do not report the pull request template as drift from other libraries.

## Cap the nits

Report at most 5 Nits per review; for more, say "plus N similar items" in the summary.
After the first review round on a pull request, suppress new nits and post Important
findings only. Lead the summary with the finding counts per severity.

## Do not report

- Anything CI already enforces: lint, formatting, type errors, coverage, mutation score.
- The style of generated files (a hand edit to one is covered above), `pnpm-lock.yaml`,
  vendored code and build output.
- A commit's author or committer identity; it is not text the diff introduces.
- Missing test coverage, which a separate gate measures at 100%.
