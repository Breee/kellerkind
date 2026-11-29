import { useEffect, useState, useSyncExternalStore } from 'react'
import { getRow, getVersion, listRows, listScans, subscribeReplica } from './db'
import { getSyncStatus, startSyncLoop, subscribeSync } from './sync'
import type { CommonRow, ScanRow } from './types'

let stopLoop: (() => void) | null = null

export function ensureSyncLoop(): void {
  if (typeof window === 'undefined' || stopLoop) return
  stopLoop = startSyncLoop()
}

export function useReplicaVersion(): number {
  return useSyncExternalStore(subscribeReplica, getVersion, getVersion)
}

export function useReplicaList<T extends CommonRow>(entity: Parameters<typeof listRows>[0], liveOnly = true): T[] {
  const version = useReplicaVersion()
  const [rows, setRows] = useState<T[]>([])
  useEffect(() => {
    let active = true
    void listRows<T>(entity, liveOnly).then((next) => { if (active) setRows(next) })
    return () => { active = false }
  }, [entity, liveOnly, version])
  return rows
}

export function useReplicaRow<T extends CommonRow>(entity: Parameters<typeof getRow>[0], id?: string): T | undefined {
  const version = useReplicaVersion()
  const [row, setRow] = useState<T | undefined>(undefined)
  useEffect(() => {
    let active = true
    if (!id) { setRow(undefined); return }
    void getRow<T>(entity, id).then((next) => { if (active) setRow(next) })
    return () => { active = false }
  }, [entity, id, version])
  return row
}

export function useSyncStatus() {
  return useSyncExternalStore(subscribeSync, getSyncStatus, getSyncStatus)
}

export function usePendingCount(): number {
  return useSyncExternalStore(subscribeSync, () => getSyncStatus().pending, () => 0)
}

export function useScans(): ScanRow[] {
  const version = useReplicaVersion()
  const [scans, setScans] = useState<ScanRow[]>([])
  useEffect(() => {
    let active = true
    void listScans().then((next) => {
      if (active) setScans([...next].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3))
    })
    return () => { active = false }
  }, [version])
  return scans
}
