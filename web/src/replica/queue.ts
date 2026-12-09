// Ordered local mutation queue, one per browser profile.
import { dbPromise } from './db'
import type { Mutation } from './types'

export type { Mutation }

export async function pendingMutations(limit: number): Promise<Mutation[]> {
  const all = await (await dbPromise).getAll('mutations')
  return all.sort((a, b) => a.client_seq - b.client_seq).slice(0, limit)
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
