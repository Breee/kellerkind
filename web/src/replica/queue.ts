// Ordered local mutation queue, one per browser profile.
import { dbPromise } from './db'
import type { Mutation } from './types'

export type { Mutation }

export async function pendingMutations(limit: number, blockedPhotos = new Set<string>()): Promise<Mutation[]> {
  const all = await (await dbPromise).getAll('mutations')
  const held = new Set<string>()
  for (const mutation of all) {
    const key = `${mutation.entity}:${mutation.entity_id}`
    if (held.has(key)) continue
    if (mutation.rejected_reason) { held.add(key); continue }
    const blocked = mutation.entity === 'photo'
      ? blockedPhotos.has(mutation.entity_id)
      : (mutation.entity === 'box' || mutation.entity === 'item')
        && typeof mutation.payload.photo_id === 'string' && blockedPhotos.has(mutation.payload.photo_id)
    if (blocked) held.add(`${mutation.entity}:${mutation.entity_id}`)
  }
  const eligible: Mutation[] = []
  for (const mutation of all.sort((a, b) => a.client_seq - b.client_seq)) {
    if (held.has(`${mutation.entity}:${mutation.entity_id}`)) continue
    eligible.push(mutation)
    if (eligible.length === limit) break
  }
  return eligible
}

export async function pendingCount(): Promise<number> {
  return (await dbPromise).count('mutations')
}

// The server acknowledges applied AND conflicted seqs; both leave the queue.
export async function acknowledge(seqs: number[]): Promise<void> {
  if (seqs.length === 0) return
  const db = await dbPromise
  const tx = db.transaction('mutations', 'readwrite')
  for (const seq of seqs) await tx.store.delete(seq)
  await tx.done
}

// Everything still waiting to be pushed, oldest first (the offline queue list).
export async function queuedChanges(): Promise<Mutation[]> {
  return (await dbPromise).getAll('mutations').then((all) => all.sort((a, b) => a.client_seq - b.client_seq))
}
