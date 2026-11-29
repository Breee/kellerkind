import { useSyncExternalStore } from 'react'

// Stub: the sync feature replaces setPendingCount with the queue length.
let count = 0
const listeners = new Set<() => void>()

export function getPendingCount(): number {
  return count
}

export function setPendingCount(next: number): void {
  count = next
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function usePendingCount(): number {
  return useSyncExternalStore(subscribe, getPendingCount, getPendingCount)
}
