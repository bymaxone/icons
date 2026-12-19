/**
 * Parity of every generated component literal with the static SVG it was drawn from.
 *
 * Layer: integration, over every generated icon, brand and flag.
 * Goal: a value the generator writes into a component is the value the source SVG holds, so
 * the React and React Native components draw what the raw files, the sprite and the preview
 * show. A numeric attribute is a number literal only when its SVG text is a plain number
 * with that exact value, and every other attribute is the SVG text itself. The files are read
 * from `icons/`, the components from the generated modules with the runtimes replaced by
 * recorders; nothing runs a child process.
 * Mocks: both runtimes, replaced by recorders.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { BRAND_NAMES, FLAG_NAMES, ICON_NAMES } from '@bymax-one/icons/meta'

import { parseSvg, svgRoot } from './pipeline/svg.ts'
import type { SvgElementNode } from './pipeline/svg.ts'

jest.mock('@bymax-one/icons/runtime', () => ({
  createIcon: (name: string, node: unknown, options: unknown) => ({ name, node, options }),
  createFlag: (name: string, viewBox: string, node: unknown) => ({ name, viewBox, node })
}))

type Literal = readonly (readonly [string, Readonly<Record<string, string | number>>])[]
interface Recorded {
  readonly name: string
  readonly node: Literal
  readonly viewBox?: string
}

const ICONS = join(__dirname, '..', 'icons')

/** A number as SVG writes it, spelled here on its own so the check does not share the emitter's. */
const SVG_NUMBER = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?$/

/** The root of a source drawing. */
const rootOf = (kind: string, name: string): SvgElementNode | undefined => {
  const path = join(ICONS, kind, `${name}.svg`)
  return existsSync(path) ? svgRoot(parseSvg(readFileSync(path, 'utf8'))) : undefined
}

/** The component prop name of an SVG attribute: `stroke-width` is `strokeWidth`. */
const prop = (attribute: string): string =>
  attribute.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())

/** Whether one literal value is what the SVG text says, and a number only when it reads as one. */
const sameValue = (literal: string | number, text: string): boolean =>
  typeof literal === 'number' ? SVG_NUMBER.test(text) && Number(text) === literal : literal === text

/** The distinct recorded components of a module's exports, an alias being its target again. */
const recordedOf = (exports: Record<string, unknown>): Recorded[] => [
  ...new Set(Object.values(exports) as Recorded[])
]

/** The drawing elements a root holds, in order. */
const elementsOf = (root: SvgElementNode): SvgElementNode[] =>
  root.children.filter((child): child is SvgElementNode => child.type === 'element')

/** The disagreements between one literal and the elements of one source drawing. */
const differences = (literal: Literal, root: SvgElementNode): string[] => {
  const elements = elementsOf(root)
  if (literal.length !== elements.length) {
    return [`${literal.length} literal elements against ${elements.length} in the SVG`]
  }
  return literal.flatMap(([tag, attributes], index) => {
    const element = elements[index] as SvgElementNode
    const expected = Object.keys(element.attributes).map(prop).sort()
    const actual = Object.keys(attributes).sort()
    if (tag !== element.name || expected.join() !== actual.join()) {
      return [
        `element ${index}: <${tag}> ${actual.join()} against <${element.name}> ${expected.join()}`
      ]
    }
    return Object.entries(element.attributes)
      .filter(([name, text]) => !sameValue(attributes[prop(name)] as string | number, text))
      .map(
        ([name, text]) =>
          `element ${index}: ${name}="${text}" against ${String(attributes[prop(name)])}`
      )
  })
}

describe('component literals against their source SVG', () => {
  it('draws every icon variant exactly as its SVG does', () => {
    /**
     * Scenario: for every icon, each of its line, filled and sm drawings is matched by one
     * component, element by element, attribute by attribute, and no component is left over.
     */
    const failures: string[] = []
    for (const name of ICON_NAMES as readonly string[]) {
      const roots = ['line', 'filled', 'sm'].flatMap((kind) => rootOf(kind, name) ?? [])
      const recorded = recordedOf(
        require(`@bymax-one/icons/icons/${name}`) as Record<string, unknown>
      )
      if (recorded.length !== roots.length) {
        failures.push(`${name}: ${recorded.length} components for ${roots.length} drawings`)
        continue
      }
      for (const root of roots) {
        if (!recorded.some(({ node }) => differences(node, root).length === 0)) {
          failures.push(`${name}: no component draws ${JSON.stringify(root.attributes)}`)
        }
      }
    }
    expect(failures).toStrictEqual([])
  })

  it('draws every brand mark exactly as its SVG does', () => {
    /**
     * Scenario: each brand name has one component whose elements and attributes are its
     * SVG's, aliases of the entry being the same component again.
     */
    const recorded = recordedOf(require('@bymax-one/icons/brands') as Record<string, unknown>)
    const failures = (BRAND_NAMES as readonly string[]).flatMap((name) => {
      const root = rootOf('brands', name) as SvgElementNode
      const marks = recorded.filter((mark) => mark.name === `${name}-brand`)
      return marks.length === 1
        ? differences((marks[0] as Recorded).node, root).map((line) => `${name}: ${line}`)
        : [`${name}: ${marks.length} components`]
    })
    expect(failures).toStrictEqual([])
  })

  it('draws every flag with the values its SVG holds, on its own view box', () => {
    /**
     * Scenario: a flag flattens the groups of its source, so each literal attribute is
     * compared with the values of that attribute anywhere in the SVG: a number only where the
     * SVG holds a plain number of that value, a string only where the SVG holds that text.
     */
    const failures: string[] = []
    for (const name of FLAG_NAMES as readonly string[]) {
      const root = rootOf('flags', name) as SvgElementNode
      const [flag] = recordedOf(
        require(`@bymax-one/icons/flags/${name}`) as Record<string, unknown>
      )
      const texts = new Map<string, string[]>()
      const collect = (element: SvgElementNode): void => {
        for (const [attribute, text] of Object.entries(element.attributes)) {
          texts.set(prop(attribute), [...(texts.get(prop(attribute)) ?? []), text])
        }
        elementsOf(element).forEach(collect)
      }
      collect(root)
      if (flag?.viewBox !== root.attributes['viewBox']) failures.push(`${name}: view box`)
      for (const [, attributes] of flag?.node ?? []) {
        for (const [attribute, literal] of Object.entries(attributes)) {
          if (!(texts.get(attribute) ?? []).some((text) => sameValue(literal, text))) {
            failures.push(`${name}: ${attribute}=${String(literal)} is no value of the SVG`)
          }
        }
      }
    }
    expect(failures).toStrictEqual([])
  })
})
