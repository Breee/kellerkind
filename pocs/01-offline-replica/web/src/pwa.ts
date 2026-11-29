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

pwa.apply = registerSW({
  // registerType: 'prompt' -> workbox-window puts the new SW in `waiting`.
  // apply() sends SKIP_WAITING and reloads; it does not touch IndexedDB.
  onNeedRefresh() {
    pwa.needRefresh = true
    listeners.forEach((fn) => fn())
  },
  onOfflineReady() {},
})

export function subscribePwa(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function getNeedRefresh(): boolean { return pwa.needRefresh }
