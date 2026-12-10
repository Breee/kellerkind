import { foldWord, foldWords, wordScore } from './fuzzy'
import type { ItemRow } from '@/replica/types'
import { isItemType, itemItemType, type ItemType } from './itemtypes'

// F23-03: default icon per item type, from the bundled set in web/public/icons/.
export const TYPE_ICON: Record<ItemType, string> = {
  pantry: 'type_pantry.svg',
  freezer: 'type_freezer.svg',
  clothes: 'type_clothes.svg',
  things: 'type_things.svg',
  supplies: 'type_supplies.svg',
}

export const FALLBACK_ICON = 'generic_item.svg'

// Path of the icon for an item: its type (own, else the box's), else the fallback.
export function itemIconPath(item: Pick<ItemRow, 'item_type'>, boxType: ItemType | null): string {
  const type = itemItemType(item, boxType)
  return isItemType(type) ? `/icons/${TYPE_ICON[type]}` : `/icons/${FALLBACK_ICON}`
}

// F23-01: the chosen view is per device, like the add-sheet mode (kk.addMode).
// The storage is passed in so the logic runs without a browser.
export const VIEW_KEY = 'kk.boxView'
export type BoxViewMode = 'list' | 'tiles'

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readViewMode(store: KeyValueStore | null): BoxViewMode {
  try {
    return store?.getItem(VIEW_KEY) === 'tiles' ? 'tiles' : 'list'
  } catch {
    return 'list'
  }
}

export function writeViewMode(store: KeyValueStore | null, mode: BoxViewMode): void {
  try {
    store?.setItem(VIEW_KEY, mode)
  } catch {
    // The view still switches for this session when storage is unavailable.
  }
}

// F23-03 (suggestion): an icon from the item name, when the name is clearly one
// of the bundled foods or things. Keywords are matched on the folded name
// (lower case, umlauts and ß folded), as whole words or word parts.
const NAME_ICONS: [string, string][] = [
  ['spaghetti', 'spaghetti'], ['nudel', 'pasta'], ['pasta', 'pasta'], ['penne', 'penne'],
  ['reis', 'rice_bag'], ['rice', 'rice_bag'], ['mehl', 'flour_bag'], ['flour', 'flour_bag'],
  ['hafer', 'oats'], ['oat', 'oats'], ['muesli', 'muesli'], ['cornflakes', 'cornflakes'],
  ['brot', 'bread'], ['bread', 'bread'], ['milch', 'milk_carton'], ['milk', 'milk_carton'],
  ['ei', 'egg'], ['eier', 'egg'], ['egg', 'egg'], ['kase', 'cheese'], ['kaese', 'cheese'], ['cheese', 'cheese'],
  ['butter', 'butter'], ['joghurt', 'yogurt_cup'], ['yogurt', 'yogurt_cup'],
  ['apfel', 'apple'], ['apple', 'apple'], ['banane', 'banana'], ['banana', 'banana'],
  ['karotte', 'carrot'], ['carrot', 'carrot'], ['tomate', 'tomato'], ['tomato', 'tomato'],
  ['kartoffel', 'potato'], ['potato', 'potato'], ['zwiebel', 'onion'], ['onion', 'onion'],
  ['knoblauch', 'garlic'], ['garlic', 'garlic'], ['zitrone', 'lemon'], ['lemon', 'lemon'],
  ['orange', 'orange'], ['erdbeer', 'strawberry'], ['strawberry', 'strawberry'], ['traube', 'grapes'],
  ['kaffee', 'coffee_cup'], ['coffee', 'coffee_cup'], ['tee', 'tea_box'], ['tea', 'tea_box'],
  ['schokolade', 'chocolate_bar'], ['chocolate', 'chocolate_bar'], ['keks', 'cookie'], ['cookie', 'cookie'],
  ['honig', 'honey_jar'], ['honey', 'honey_jar'], ['marmelade', 'jam_jar'], ['konfituere', 'jam_jar'], ['jam', 'jam_jar'],
  ['bohnen', 'can_of_beans'], ['beans', 'can_of_beans'], ['tomaten', 'can_of_tomatoes'],
  ['suppe', 'soup_can'], ['soup', 'soup_can'], ['ketchup', 'ketchup'], ['senf', 'mustard'], ['mustard', 'mustard'],
  ['olivenol', 'olive_oil'], ['olive', 'olive_oil'], ['oel', 'oil_bottle'], ['oil', 'oil_bottle'],
  ['essig', 'vinegar'], ['vinegar', 'vinegar'], ['sojasauce', 'soy_sauce'], ['salz', 'salt_shaker'], ['salt', 'salt_shaker'],
  ['pfeffer', 'pepper_mill'], ['pepper', 'pepper_mill'], ['gewurz', 'spices_jar'], ['spice', 'spices_jar'],
  ['wasser', 'water_bottle'], ['water', 'water_bottle'], ['bier', 'beer_bottle'], ['beer', 'beer_bottle'],
  ['wein', 'wine_bottle'], ['wine', 'wine_bottle'], ['saft', 'juice_carton'], ['juice', 'juice_carton'],
  ['cola', 'soda_can'], ['limo', 'soda_can'], ['eis', 'ice_cream'], ['ice cream', 'ice_cream'],
  ['erbsen', 'frozen_peas'], ['pizza', 'frozen_pizza'], ['fisch', 'fish'], ['fish', 'fish'],
  ['steak', 'meat_steak'], ['fleisch', 'meat_steak'], ['huhn', 'chicken_drumstick'], ['chicken', 'chicken_drumstick'],
  ['wurst', 'sausage'], ['sausage', 'sausage'], ['nusse', 'nuts'], ['nuts', 'nuts'],
  ['popcorn', 'popcorn'], ['chips', 'chips_bag'], ['toilettenpapier', 'toilet_paper'], ['klopapier', 'toilet_paper'],
  ['seife', 'soap'], ['soap', 'soap'], ['schwamm', 'sponge'], ['sponge', 'sponge'],
  ['reiniger', 'cleaning_spray'], ['spray', 'cleaning_spray'], ['batterie', 'battery'], ['battery', 'battery'],
  ['gluhbirne', 'light_bulb'], ['lampe', 'light_bulb'], ['schuh', 'shoe'], ['shoe', 'shoe'],
  ['jacke', 'jacket'], ['jacket', 'jacket'], ['socke', 'socks'], ['socken', 'socks'], ['sock', 'socks'],
  ['kleid', 'dress'], ['dress', 'dress'], ['hemd', 'shirt'], ['shirt', 'shirt'], ['shirt', 'shirt'],
]

// Folds a name for keyword matching: lower case, umlauts and ß folded.
export function foldName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/ae/g, 'a')
}

// Item type of a keyword's icon, for the box-type tie-break. Icons outside the
// type set (spaghetti, rice_bag...) have no type, so they never get the bonus.
const ICON_TYPE: Record<string, ItemType> = {
  spaghetti: 'pantry', pasta: 'pantry', penne: 'pantry', rice_bag: 'pantry', flour_bag: 'pantry',
  oats: 'pantry', muesli: 'pantry', cornflakes: 'pantry', bread: 'pantry', milk_carton: 'pantry',
  egg: 'pantry', cheese: 'pantry', butter: 'pantry', yogurt_cup: 'pantry', apple: 'pantry',
  banana: 'pantry', carrot: 'pantry', tomato: 'pantry', potato: 'pantry', onion: 'pantry',
  garlic: 'pantry', lemon: 'pantry', orange: 'pantry', strawberry: 'pantry', grapes: 'pantry',
  coffee_cup: 'pantry', tea_box: 'pantry', chocolate_bar: 'pantry', cookie: 'pantry',
  honey_jar: 'pantry', jam_jar: 'pantry', can_of_beans: 'pantry', can_of_tomatoes: 'pantry',
  soup_can: 'pantry', ketchup: 'pantry', mustard: 'pantry', olive_oil: 'pantry', oil_bottle: 'pantry',
  vinegar: 'pantry', soy_sauce: 'pantry', salt_shaker: 'pantry', pepper_mill: 'pantry',
  spices_jar: 'pantry', water_bottle: 'pantry', beer_bottle: 'pantry', wine_bottle: 'pantry',
  juice_carton: 'pantry', soda_can: 'pantry', chips_bag: 'pantry', popcorn: 'pantry', nuts: 'pantry',
  frozen_peas: 'freezer', frozen_pizza: 'freezer', ice_cream: 'freezer', fish: 'freezer',
  meat_steak: 'freezer', chicken_drumstick: 'freezer', sausage: 'freezer',
  toilet_paper: 'supplies', soap: 'supplies', sponge: 'supplies', cleaning_spray: 'supplies',
  battery: 'supplies', light_bulb: 'supplies',
  shoe: 'clothes', jacket: 'clothes', socks: 'clothes', dress: 'clothes', shirt: 'clothes',
}
const TYPE_OF_ICON = (icon: string): ItemType | undefined => ICON_TYPE[icon]

function shortScore(key: string, word: string): number {
  if (word === key) return 0
  if (key.length >= 4 && (word.startsWith(key) || word.includes(key))) return 0.5
  return Infinity
}

// The icon file suggested from a name: the keyword with the best fuzzy score
// against any word of the name (exact, prefix, compound part or typo, see fuzzy.ts).
// Keywords under 6 letters take no typo allowance ("eier" would otherwise match "eimer");
// they match exactly, as a prefix, or as a compound part of at least 4 letters.
export function suggestIcon(name: string, boxType: ItemType | null = null): string | null {
  const words = foldWords(name)
  let best: { icon: string; score: number; fits: boolean } | null = null
  for (const [keyword, icon] of NAME_ICONS) {
    const key = foldWord(keyword)
    // The box type breaks ties: a keyword whose item type fits the box wins at equal score.
    const fits = boxType !== null && TYPE_OF_ICON(icon) === boxType
    for (const word of words) {
      const score = key.length < 6 ? shortScore(key, word) : wordScore(key, word)
      if (score === Infinity) continue
      const better = !best || score < best.score || (score === best.score && fits && !best.fits)
      if (better) best = { icon, score, fits }
    }
  }
  return best ? `/icons/${best.icon}.svg` : null
}

// F23-03: the tile icon. A name suggestion wins, then the item-type icon, then the fallback.
export function tileIconPath(item: Pick<ItemRow, 'item_type' | 'name'> & { icon?: string }, boxType: ItemType | null): string {
  // F23-04: a chosen icon wins over the name suggestion and the type icon.
  const chosen = (item.icon ?? '').trim()
  if (chosen) return `/icons/${chosen}.svg`
  return suggestIcon(item.name ?? '', boxType) ?? itemIconPath(item, boxType)
}

// Stepper size per unit: pieces move by 1, weights and volumes by a useful amount.
export function quantityStep(unit: string): number {
  if (unit === 'kg' || unit === 'l') return 0.5
  if (unit === 'g' || unit === 'ml') return 100
  return 1
}

// Parses a typed quantity ("2,5" or "2.5"); null when it is not a number >= 0.
export function parseQuantity(value: string): number | null {
  const n = Number(value.trim().replace(',', '.'))
  return value.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null
}
