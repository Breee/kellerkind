// The ordered local mutation queue. No React here.
import { dbPromise, type Mutation } from './db'

export type { Mutation }

export async function pendingMutations(limit: number): Promise<Mutation[]> {
  const db = await dbPromise
  const all = await db.getAll('mutations')
  all.sort((a, b) => a.client_seq - b.client_seq)
  return all.slice(0, limit)
}

export async function pendingCount(): Promise<number> {
  return (await dbPromise).count('mutations')
}

// The server acknowledges client_seqs (including ones it had already seen).
export async function acknowledge(seqs: number[]): Promise<void> {
  if (seqs.length === 0) return
  const db = await dbPromise
  const tx = db.transaction('mutations', 'readwrite')
  for (const seq of seqs) await tx.store.delete(seq)
  await tx.done
}
