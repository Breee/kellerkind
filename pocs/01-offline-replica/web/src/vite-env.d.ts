/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

export {}

declare global {
  interface Window {
    __poc: {
      syncNow: () => Promise<string>
      stats: () => {
        lockSkips: number
        lockHeld: boolean
        pending: number
        online: boolean
        clientId: string
      }
      holdLock: () => Promise<void>
      releaseLock: () => void
    }
  }
}
