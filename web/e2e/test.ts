// Shared test entry for every spec except tour.spec.ts: marks the F21 tour as
// done before the app loads, so its dialog does not cover the controls under test.
// The DB is created at version 1 with only the meta store; the app's own
// version 2 upgrade waits for this and adds the remaining stores.
import { test as base } from '@playwright/test'

export * from '@playwright/test'

export const test = base.extend<{ tourDone: void }>({
  tourDone: [async ({ context }, use) => {
    await context.addInitScript(() => {
      if (location.protocol === 'data:' || location.protocol === 'blob:' || location.protocol === 'about:') return
      const open = indexedDB.open('kellerkind-replica', 1)
      open.onupgradeneeded = () => {
        const meta = open.result.createObjectStore('meta', { keyPath: 'key' })
        meta.put({ key: 'tour', value: JSON.stringify({ done: true, step: 0 }) })
      }
      open.onsuccess = () => open.result.close()
      open.onerror = () => undefined // already at the app's version: the tour state is kept
    })
    await use()
  }, { auto: true }],
})
