import { describe, expect, it } from 'vitest'
import { cleanCompartments, compartmentProblem, parseCompartments, serialiseCompartments } from './compartments'

describe('compartments', () => {
  it('parses stored JSON and tolerates junk', () => {
    expect(parseCompartments('["Fach 1","Schublade"]')).toEqual(['Fach 1', 'Schublade'])
    expect(parseCompartments('')).toEqual([])
    expect(parseCompartments('not json')).toEqual([])
    expect(parseCompartments('{"a":1}')).toEqual([])
  })

  it('trims, drops empty and duplicate names', () => {
    expect(cleanCompartments([' Fach 1 ', '', 'Fach 1', 'Schublade'])).toEqual(['Fach 1', 'Schublade'])
    expect(serialiseCompartments([' A ', ''])).toBe('["A"]')
  })

  it('refuses more than 12 or long names', () => {
    expect(compartmentProblem(Array.from({ length: 13 }, (_, i) => `F${i}`))).toBe('validation.compartmentCount')
    expect(compartmentProblem(['x'.repeat(41)])).toBe('validation.compartmentName')
    expect(compartmentProblem(['Fach 1'])).toBeNull()
  })
})
