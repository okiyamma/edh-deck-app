import type { CachedCard, DeckCard, DeckCardView, Pile } from './types'

export type GroupBy = 'custom' | 'none' | 'type' | 'cmc' | 'color' | 'tag'
export type SortBy = 'cmc' | 'name'
/** alias: 通称があれば通称、なければ日本語名 */
export type NameLang = 'alias' | 'ja' | 'en'

/** 画面で選べるグループ分けの軸（追加するときはここと groupOf に足す） */
export const GROUP_LABELS: Record<Exclude<GroupBy, 'custom'>, string> = {
  none: 'なし',
  type: 'カードタイプ',
  cmc: 'マナ総量',
  color: '色',
  tag: 'タグ',
}
/** 画面で選べる並び順（追加するときはここと compare に足す） */
export const SORT_LABELS: Record<SortBy, string> = {
  cmc: 'マナ総量',
  name: '名前',
}

export interface Group {
  key: string
  label: string
  cards: DeckCardView[]
  count: number
  /** 自由配置でドラッグできるパイルか */
  movable?: boolean
}

export const UNSORTED_PILE = '__unsorted'
export const NO_TAG = 'notag'
export const TAG_PREFIX = 'tag:'
export const BOARD_GROUPS: Record<string, 'commander' | 'side' | 'maybe'> = {
  __commander: 'commander',
  __side: 'side',
  __maybe: 'maybe',
}
const BOARD_GROUP_LABELS: Record<string, string> = {
  __commander: '統率者',
  __side: 'サイドボード',
  __maybe: '検討中',
}

/** まだカードの無い統率者・サイド・検討中の列（ドラッグ中だけ落とし先として出す） */
export function emptyBoardGroups(groups: Group[]): Group[] {
  return Object.keys(BOARD_GROUPS)
    .filter((k) => !groups.some((g) => g.key === k))
    .map((key) => ({ key, label: BOARD_GROUP_LABELS[key], cards: [], count: 0, movable: true }))
}
/** 区分で決まり、自由配置でも動かさないグループ */
const FIXED_GROUPS = new Set(['__commander', '__side', '__maybe'])

const TYPE_ORDER: [string, string][] = [
  ['Creature', 'クリーチャー'],
  ['Planeswalker', 'プレインズウォーカー'],
  ['Battle', 'バトル'],
  ['Land', '土地'],
  ['Instant', 'インスタント'],
  ['Sorcery', 'ソーサリー'],
  ['Artifact', 'アーティファクト'],
  ['Enchantment', 'エンチャント'],
]

/** 表面のタイプ行から主タイプを決める */
export function primaryType(c: CachedCard): string {
  const front = c.typeLine.split('//')[0]
  for (const [en] of TYPE_ORDER) if (front.includes(en)) return en
  return 'Other'
}

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'] as const
const COLOR_JA: Record<string, string> = { W: '白', U: '青', B: '黒', R: '赤', G: '緑' }

export function colorKey(c: CachedCard): string {
  if (primaryType(c) === 'Land') return 'land'
  if (c.colors.length === 0) return 'colorless'
  if (c.colors.length > 1) return 'multi'
  return c.colors[0]
}

export function displayName(c: CachedCard, lang: NameLang, front = false): string {
  if (lang === 'alias' && c.alias) return c.alias
  if (lang !== 'en' && c.jaName) return front ? (c.jaFrontName ?? c.jaName) : c.jaName
  return front ? c.frontName : c.name
}

function groupOf(v: DeckCardView, by: GroupBy): { key: string; label: string; rank: number } {
  const c = v.card
  switch (by) {
    case 'none':
    case 'custom':
      return { key: 'all', label: 'メインデッキ', rank: 0 }
    case 'tag': {
      const t = v.tags?.[0]
      return t ? { key: TAG_PREFIX + t, label: t, rank: 0 } : { key: NO_TAG, label: 'タグなし', rank: 500 }
    }
    case 'type': {
      const t = primaryType(c)
      const i = TYPE_ORDER.findIndex(([en]) => en === t)
      return { key: t, label: i >= 0 ? TYPE_ORDER[i][1] : 'その他', rank: i >= 0 ? i : 99 }
    }
    case 'cmc': {
      if (primaryType(c) === 'Land') return { key: 'land', label: '土地', rank: 100 }
      const n = Math.min(Math.floor(c.cmc), 7)
      return { key: String(n), label: n === 7 ? '7以上' : String(n), rank: n }
    }
    case 'color': {
      const k = colorKey(c)
      const order = [...COLOR_ORDER, 'multi', 'colorless', 'land']
      const label =
        k === 'multi' ? '多色' : k === 'colorless' ? '無色' : k === 'land' ? '土地' : COLOR_JA[k]
      return { key: k, label, rank: order.indexOf(k) }
    }
  }
}

function compare(a: DeckCardView, b: DeckCardView, sort: SortBy, lang: NameLang): number {
  const byName = () =>
    displayName(a.card, lang).localeCompare(displayName(b.card, lang), lang === 'en' ? 'en' : 'ja')
  if (sort === 'cmc') {
    // 土地は最後に
    const la = primaryType(a.card) === 'Land' ? 1 : 0
    const lb = primaryType(b.card) === 'Land' ? 1 : 0
    return la - lb || a.card.cmc - b.card.cmc || byName()
  }
  return byName()
}

/** 統率者を先頭の独立グループにし、残りを指定の軸でグループ分け・並べ替えする */
export function buildGroups(
  cards: DeckCardView[],
  by: GroupBy,
  sort: SortBy,
  lang: NameLang,
  piles: Pile[] = [],
): Group[] {
  const groups = new Map<string, Group & { rank: number }>()
  const add = (key: string, label: string, rank: number, v: DeckCardView) => {
    let g = groups.get(key)
    if (!g) {
      g = { key, label, rank, cards: [], count: 0 }
      groups.set(key, g)
    }
    g.cards.push(v)
    g.count += v.qty
  }
  for (const v of cards) {
    if (v.board === 'commander') add('__commander', BOARD_GROUP_LABELS.__commander, -10, v)
    else if (v.board === 'side') add('__side', BOARD_GROUP_LABELS.__side, 1000, v)
    else if (v.board === 'maybe') add('__maybe', BOARD_GROUP_LABELS.__maybe, 1001, v)
    else if (by === 'custom') {
      const i = piles.findIndex((p) => p.id === v.pile)
      if (i >= 0) add(piles[i].id, piles[i].name, i, v)
      else add(UNSORTED_PILE, '未分類', 999, v)
    } else {
      const g = groupOf(v, by)
      add(g.key, g.label, g.rank, v)
    }
  }
  if (by === 'custom') {
    // 空のパイルも表示する
    piles.forEach((p, i) => {
      if (!groups.has(p.id)) groups.set(p.id, { key: p.id, label: p.name, rank: i, cards: [], count: 0 })
    })
  }
  const list = [...groups.values()].sort(
    (a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'ja'),
  )
  for (const g of list) {
    // 自由配置では統率者・サイドなどの列にもドラッグで出し入れできる（区分が変わる）
    if (by === 'custom') {
      g.movable = true
      g.cards.sort((a, b) => a.order - b.order)
    } else g.cards.sort((a, b) => compare(a, b, sort, lang))
  }
  return list
}

/** テキストパイルの帯の色 */
export function bandColor(c: CachedCard): string {
  switch (colorKey(c)) {
    case 'W':
      return '#f4efd6'
    case 'U':
      return '#c9def2'
    case 'B':
      return '#c9c2bf'
    case 'R':
      return '#f3c5b3'
    case 'G':
      return '#c8e2c4'
    case 'multi':
      return '#ead697'
    case 'land':
      return '#e0d3bf'
    default:
      return '#dadde0'
  }
}

export function isFixedGroup(key: string): boolean {
  return FIXED_GROUPS.has(key)
}

/** 統率者の固有色（統率者が未指定なら undefined） */
export function commanderIdentity(cards: DeckCardView[]): string[] | undefined {
  const cmd = cards.filter((v) => v.board === 'commander')
  if (!cmd.length) return undefined
  const set = new Set(cmd.flatMap((v) => v.card.colorIdentity))
  return COLOR_ORDER.filter((c) => set.has(c))
}

/** 統率者の固有色から外れているか */
export function outsideIdentity(c: CachedCard, identity: string[] | undefined): boolean {
  return !!identity && c.colorIdentity.some((x) => !identity.includes(x))
}

/**
 * グループ分け表示でカードを別のグループへドラッグしたときの変更内容。
 * カード固有の値（タイプ・マナ総量・色）で分けているときは区分の出し入れだけができる。
 * 動かせない組み合わせなら null。
 */
export function planGroupMove(
  v: Pick<DeckCard, 'tags' | 'board'>,
  from: string,
  to: string,
  by: GroupBy,
): Partial<DeckCard> | null {
  if (from === to) return null
  if (to in BOARD_GROUPS) return { board: BOARD_GROUPS[to] }
  if (by === 'tag') {
    if (to === NO_TAG) return { board: 'main', tags: [] }
    if (!to.startsWith(TAG_PREFIX)) return null
    const replace = from.startsWith(TAG_PREFIX) ? from.slice(TAG_PREFIX.length) : undefined
    const tag = to.slice(TAG_PREFIX.length)
    return { board: 'main', tags: [tag, ...(v.tags ?? []).filter((t) => t !== tag && t !== replace)] }
  }
  if (from in BOARD_GROUPS) return { board: 'main' }
  return null
}
