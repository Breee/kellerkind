import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import {
  deleteEntity, getClientId, initReplica, listRows, restoreBox, writeBatch, writeEntity,
} from './db'
import { acknowledge, pendingCount, pendingMutations } from './queue'
import {
  generateCode, normalizeCode, isUlid, isValidCode, validateBatchCount, validateBox,
  validateDelete, validateItem, validateLocation, validateSection,
} from './validation'
import type { BoxRow, ItemRow, LocationRow, SectionRow } from './types'

describe('replica', () => {
  it('creates a client id and writes row + mutation atomically', async () => {
    await initReplica()
    expect(isUlid(getClientId())).toBe(true)
    const before = await pendingCount()
    const id = await writeEntity('box', { name: 'Cellar box' })
    const rows = await listRows<BoxRow>('box')
    expect(rows.find((row) => row.id === id)?.name).toBe('Cellar box')
    expect(await pendingCount()).toBe(before + 1)
    const queued = await pendingMutations(200)
    expect(queued.at(-1)).toMatchObject({ entity: 'box', entity_id: id, op: 'upsert' })
    expect(queued.at(-1)?.payload.name).toBe('Cellar box')
  })

  it('queues a full payload for partial updates', async () => {
    await initReplica()
    const id = await writeEntity('box', { name: 'Before', notes: 'keep me' })
    await writeEntity('box', { name: 'After' }, id)
    const queued = await pendingMutations(200)
    const last = queued.at(-1)!
    expect(last.payload).toMatchObject({ name: 'After', notes: 'keep me' })
  })

  it('tombstones box items in the same write and drains applied + conflicted seqs', async () => {
    await initReplica()
    const boxId = await writeEntity('box', { name: 'Doomed' })
    await writeEntity('item', { box_id: boxId, name: 'Milk', quantity: 2 })
    await deleteEntity('box', boxId)
    const items = await listRows<ItemRow>('item', false)
    expect(items.find((item) => item.box_id === boxId)?.deleted_at).toBeTruthy()
    const queued = await pendingMutations(200)
    await acknowledge(queued.map((mutation) => mutation.client_seq))
    expect(await pendingCount()).toBe(0)
  })

  it('restores a box and its items with every field', async () => {
    await initReplica()
    const boxId = await writeEntity('box', { name: 'Back', icon: 'shirt', item_type: 'clothes' })
    await writeEntity('item', { box_id: boxId, name: 'Jacke', quantity: 1, size: '98', person: 'Mia', season: 'winter', tag: 'warm' })
    await deleteEntity('box', boxId)
    await restoreBox(boxId)
    const box = (await listRows<BoxRow>('box')).find((row) => row.id === boxId)
    expect(box).toMatchObject({ deleted_at: null, icon: 'shirt', item_type: 'clothes' })
    const item = (await listRows<ItemRow>('item')).find((row) => row.box_id === boxId)
    expect(item).toMatchObject({ deleted_at: null, size: '98', person: 'Mia', season: 'winter', tag: 'warm' })
    const queued = await pendingMutations(200)
    expect(queued.at(-1)!.payload).toMatchObject({ size: '98', person: 'Mia' })
  })

  it('writes several entities in one batch', async () => {
    await initReplica()
    const before = await pendingCount()
    const [codeId, boxId] = await writeBatch([
      { entity: 'code', payload: { code: generateCode() } },
      { entity: 'box', payload: { name: 'Paired' } },
    ])
    expect(isUlid(codeId)).toBe(true)
    expect(isUlid(boxId)).toBe(true)
    expect(await pendingCount()).toBe(before + 2)
  })
})

describe('client-side validation mirrors the server', () => {
  const section = (name: string) => ({ name, slug: name.toLowerCase(), icon: 'package', color: '#64748b', sort: 0 }) as SectionRow

  it('generates word codes and accepts own slugs', () => {
    const code = generateCode('de')
    expect(isValidCode(code)).toBe(true)
    expect(code.split('-')).toHaveLength(3)
    expect(isValidCode('KK-0248')).toBe(true)
    expect(isValidCode('7K3M9QX2AB')).toBe(true)
    expect(isValidCode('A--B')).toBe(false)
    expect(isValidCode('AB')).toBe(false)
    expect(normalizeCode('Winter Jacken')).toBe('WINTER-JACKEN')
    expect(normalizeCode('müsli')).toBe('MUESLI')
  })

  it('rejects duplicate section names and bad colours', () => {
    const sections = [section('Food')]
    expect(validateSection({ name: 'Food', icon: 'package', color: '#64748b' }, sections, '')).toBe('validation.nameTaken')
    expect(validateSection({ name: 'Tools', icon: 'package', color: 'red' }, sections, '')).toBe('validation.color')
    expect(validateSection({ name: 'Tools', icon: 'package', color: '#c8f54a' }, sections, '')).toBeNull()
  })

  it('rejects location cycles and depth five', () => {
    const root = { id: '01AAAAAAAAAAAAAAAAAAAAAAAAA', parent_id: null, name: 'Keller', kind: 'site', sort: 0 } as LocationRow
    const child = { id: '01BBBBBBBBBBBBBBBBBBBBBBBBB', parent_id: root.id, name: 'Regal', kind: 'furniture', sort: 0 } as LocationRow
    const all = [root, child]
    expect(validateLocation({ id: root.id, name: 'Keller', parent_id: child.id, kind: 'site' }, all, [])).toBe('validation.cycle')
    const deep = { id: '01CCCCCCCCCCCCCCCCCCCCCCCCC', parent_id: child.id, name: 'Links', kind: 'position', sort: 0 } as LocationRow
    const bottom = { id: '01DDDDDDDDDDDDDDDDDDDDDDDDD', parent_id: deep.id, name: 'Bottom', kind: 'position', sort: 0 } as LocationRow
    expect(validateLocation({ id: '01FFFFFFFFFFFFFFFFFFFFFFFFG', name: 'Too deep', parent_id: bottom.id, kind: 'position' }, [...all, deep, bottom], [])).toBe('validation.depth')
    const stack = { id: '01GGGGGGGGGGGGGGGGGGGGGGGGG', parent_id: root.id, name: 'Stapel', kind: 'stack', sort: 0 } as LocationRow
    expect(validateLocation({ id: '01HHHHHHHHHHHHHHHHHHHHHHHHH', name: 'Drauf', parent_id: stack.id, kind: 'position' }, [...all, stack], [])).toBe('validation.stackChild')
    expect(validateLocation({ id: child.id, name: 'Regal', parent_id: root.id, kind: 'stack' }, [...all, deep], [])).toBe('validation.stackChild')
  })

  it('applies delete and item rules', () => {
    const box = { id: '01EEEEEEEEEEEEEEEEEEEEEEEEE', section_id: '01FFFFFFFFFFFFFFFFFFFFFFFFF' } as BoxRow
    expect(validateDelete('section', box.section_id!, [], [box])).toBe('validation.deleteSection')
    expect(validateBox({ name: '', notes: '' }, [], '')).toBeNull()
    expect(validateItem({ name: '', quantity: -1 }, [], '')).toBe('validation.itemName')
    expect(validateItem({ name: 'Milk', quantity: 0 }, [], '')).toBeNull()
    expect(validateBatchCount(105)).toBe('validation.batchCount')
  })
})
