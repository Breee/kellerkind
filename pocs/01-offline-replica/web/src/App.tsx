import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { initReplica, listBoxes, writeBox, type Box } from './replica/db'
import {
  getSnapshot, notifyLocalWrite, startSyncLoop, subscribe, exposeDebug,
} from './replica/sync'
import { getNeedRefresh, pwa, subscribePwa } from './pwa'

export default function App() {
  const sync = useSyncExternalStore(subscribe, getSnapshot)
  const needRefresh = useSyncExternalStore(subscribePwa, getNeedRefresh)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [name, setName] = useState('')
  const [renames, setRenames] = useState<Record<string, string>>({})
  const [persistent, setPersistent] = useState('checking')

  useEffect(() => {
    let alive = true
    let stop: (() => void) | undefined
    const reload = async () => {
      const next = await listBoxes()
      if (alive) setBoxes(next)
    }
    const unsubscribe = subscribe(() => { void reload() })
    void (async () => {
      await initReplica()
      exposeDebug()
      stop = startSyncLoop()
      await reload()
      if (navigator.storage?.persist) {
        try { if (alive) setPersistent(String(await navigator.storage.persist())) }
        catch { if (alive) setPersistent('unavailable') }
      } else if (alive) setPersistent('unavailable')
    })()
    return () => { alive = false; unsubscribe(); stop?.() }
  }, [])

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const value = name.trim()
    if (!value) return
    setName('')
    await writeBox({ name: value })
    await notifyLocalWrite()
  }

  const rename = async (box: Box) => {
    const value = (renames[box.id] ?? box.name).trim()
    if (!value || value === box.name) return
    await writeBox({ id: box.id, name: value })
    await notifyLocalWrite()
  }

  return (
    <main data-testid="shell">
      <h1>Kellerkind PoC 01 — offline replica</h1>
      <header>
        <span data-testid="online-state">{sync.online ? 'Online' : 'Offline'}</span>
        <span>pending: <b data-testid="pending-count">{sync.pending}</b></span>
        <span>persistent storage: <b data-testid="persistent-storage">{persistent}</b></span>
      </header>

      {needRefresh && (
        <div data-testid="update-prompt" role="alertdialog">
          New version available.
          <button data-testid="update-button" onClick={() => { pwa.dismiss(); void pwa.apply(true) }}>
            Update
          </button>
        </div>
      )}

      <form onSubmit={add}>
        <input
          data-testid="new-box"
          aria-label="New box name"
          placeholder="New box name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button data-testid="add-box" type="submit">Add box</button>
      </form>

      <ul data-testid="boxes">
        {boxes.map((box) => (
          <li key={box.id} data-testid="box" data-id={box.id}>
            <span data-testid="box-name">{box.name}</span>
            <input
              data-testid="rename-input"
              aria-label={`Rename ${box.name}`}
              value={renames[box.id] ?? box.name}
              onChange={(e) => setRenames((prev) => ({ ...prev, [box.id]: e.target.value }))}
            />
            <button data-testid="rename-box" onClick={() => { void rename(box) }}>Rename</button>
          </li>
        ))}
      </ul>
    </main>
  )
}
