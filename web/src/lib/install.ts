// The install offer can fire before a component mounts; keep it until used.
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
}

let offer: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

export function watchInstallOffer(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    offer = event as InstallPromptEvent
    listeners.forEach((fn) => fn())
  })
}

export function installOffer(): InstallPromptEvent | null {
  return offer
}

export async function takeInstallOffer(): Promise<void> {
  const current = offer
  offer = null
  listeners.forEach((fn) => fn())
  await current?.prompt()
}

export function subscribeInstall(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getInstallOffer(): InstallPromptEvent | null {
  return offer
}
