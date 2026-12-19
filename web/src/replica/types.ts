// Row shapes mirror internal/inventory/store.go exactly (flat JSON rows).
export type Entity = 'section' | 'location' | 'code' | 'box' | 'item' | 'photo'
export type EntityOp = 'upsert' | 'delete'

export interface CommonRow {
  id: string
  updated_at: string
  updated_by: string
  server_seq: number
  deleted_at: string | null
}

export interface SectionRow extends CommonRow {
  name: string
  slug: string
  icon: string
  color: string
  sort: number
  archived_at: string | null
  item_type: string
}

export type LocationKind = 'site' | 'room' | 'furniture' | 'stack' | 'position'

export interface LocationRow extends CommonRow {
  parent_id: string | null
  name: string
  kind: LocationKind
  sort: number
  plan_x: number
  plan_y: number
  plan_w: number
  plan_h: number
  grid_w: number
  grid_h: number
  icon: string
}

export interface CodeRow extends CommonRow {
  code: string
  box_id: string | null
  batch_id: string | null
  retired_at: string | null
  created_at: string
}

export interface BoxRow extends CommonRow {
  name: string
  section_id: string | null
  location_id: string | null
  notes: string
  photo_id: string | null
  icon: string
  item_type: string
  placed_at: string
  /** JSON array of compartment names, '[]' = none (KK-DM-05). */
  compartments: string
}

export interface ItemRow extends CommonRow {
  box_id: string
  name: string
  quantity: number
  unit: string
  expiry: string | null
  barcode: string | null
  product_name: string | null
  notes: string
  photo_id: string | null
  sort: number
  size: string
  person: string
  season: string
  frozen_on: string | null
  kind: string
  opened: boolean
  tag: string
  item_type: string
  /** Name of one of the box's compartments, '' = none (KK-DM-06). */
  compartment: string
  /** Chosen tile icon file name, '' = derived from name and type (F23-04). */
  icon: string
}

export interface PhotoRow extends CommonRow {
  sha256: string
  mime: string
  width: number
  height: number
  bytes: number
  local_only: boolean
}

export interface RowMap {
  section: SectionRow
  location: LocationRow
  code: CodeRow
  box: BoxRow
  item: ItemRow
  photo: PhotoRow
}

export const entityStore: Record<Entity, keyof RowMap> = {
  section: 'section',
  location: 'location',
  code: 'code',
  box: 'box',
  item: 'item',
  photo: 'photo',
}

export interface Mutation {
  client_seq: number
  client_id: string
  entity: Entity
  entity_id: string
  op: EntityOp
  payload: Record<string, unknown>
  occurred_at: string
  rejected_reason?: string
  rejected_message?: string
}

export interface PushConflict {
  client_seq: number
  entity_id: string
  reason: string
  winner_updated_at: string
  winner_by: string
  message: string
}

export interface ServerPage {
  rows: (CommonRow & { entity: Entity; [key: string]: unknown })[]
  cursor: number
  more: boolean
}

export interface ServerSnapshot {
  rows: ServerPage['rows']
  read_through: number
}

export interface ScanRow {
  id: string
  code: string
  at: string
}
