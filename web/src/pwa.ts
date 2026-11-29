import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

const listeners = new Set<() => void>()

export const pwa = {
  needRefresh: false,
  apply: async (_reload?: boolean) => {},
  dismiss() {
    pwa.needRefresh = false
    listeners.forEach((fn) => fn())
  },
}

// registerType 'prompt': onNeedRefresh waits for the user. SKIP_WAITING never
// touches the IndexedDB mutation queue.
pwa.apply = registerSW({
  onNeedRefresh() {
    pwa.needRefresh = true
    listeners.forEach((fn) => fn())
  },
  onOfflineReady() {},
})

export function subscribePwa(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getNeedRefresh(): boolean {
  return pwa.needRefresh
}

export function useNeedRefresh(): boolean {
  return useSyncExternalStore(subscribePwa, getNeedRefresh, getNeedRefresh)
}
