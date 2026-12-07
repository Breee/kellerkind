// F21 compartments: a box (say a deep freezer) can list its compartments, and
// each item can name the one it sits in. Stored as a JSON array of names.

export const MAX_COMPARTMENTS = 12

export function parseCompartments(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : []
  } catch {
    return []
  }
}

export function serialiseCompartments(names: string[]): string {
  return JSON.stringify(names.map((name) => name.trim()).filter(Boolean))
}

// Names as typed: trimmed, non-empty, unique (case-sensitive like the server).
export function cleanCompartments(names: string[]): string[] {
  const out: string[] = []
  for (const name of names) {
    const value = name.trim()
    if (value && !out.includes(value)) out.push(value)
  }
  return out
}

export function compartmentProblem(names: string[]): 'validation.compartmentCount' | 'validation.compartmentName' | null {
  if (names.length > MAX_COMPARTMENTS) return 'validation.compartmentCount'
  if (names.some((name) => [...name].length > 40)) return 'validation.compartmentName'
  return null
}
