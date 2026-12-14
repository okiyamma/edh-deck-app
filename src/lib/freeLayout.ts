import { db, newId } from './db'
import { BOARD_GROUPS, buildGroups, isFixedGroup, type GroupBy, type NameLang, type SortBy } from './grouping'
import type { DeckCard, DeckCardView, Pile } from './types'

/**
 * 指定したグループ分けと並び順で今のデッキを並べ、その結果を自由配置の初期状態として保存する。
 * 以後はドラッグで自由に動かせる。
 */
export async function snapshotLayout(
  deckId: string,
  views: DeckCardView[],
  by: Exclude<GroupBy, 'custom'>,
  sort: SortBy,
  lang: NameLang,
): Promise<void> {
  const groups = buildGroups(views, by, sort, lang).filter((g) => !isFixedGroup(g.key))
  const piles: Pile[] = []
  const changes: { key: number; changes: { pile: string; order: number } }[] = []
  for (const g of groups) {
    const pile = { id: newId(), name: g.label }
    piles.push(pile)
    g.cards.forEach((v, i) => v.id !== undefined && changes.push({ key: v.id, changes: { pile: pile.id, order: i } }))
  }
  await db.transaction('rw', db.decks, db.deckCards, async () => {
    await db.deckCards.bulkUpdate(changes)
    await db.decks.update(deckId, { piles, free: true, updatedAt: Date.now() })
  })
}

/** ドラッグ後の配置（パイルID → カードIDの並び）を保存する */
export async function saveLayout(deckId: string, layout: Record<string, number[]>, views: DeckCardView[]) {
  const byId = new Map(views.map((v) => [v.id, v]))
  const changes: { key: number; changes: Partial<DeckCard> }[] = []
  for (const [pile, ids] of Object.entries(layout)) {
    // 統率者・サイド・検討中の列に入れたら区分を変え、パイルに入れたらメインに戻す
    const board = BOARD_GROUPS[pile] ?? 'main'
    ids.forEach((id, order) => {
      const v = byId.get(id)
      if (v && (v.pile !== pile || v.order !== order || v.board !== board))
        changes.push({ key: id, changes: { pile, order, board } })
    })
  }
  if (!changes.length) return
  await db.deckCards.bulkUpdate(changes)
  await db.decks.update(deckId, { updatedAt: Date.now() })
}

export async function addPile(deckId: string, name: string) {
  const deck = await db.decks.get(deckId)
  await db.decks.update(deckId, { piles: [...(deck?.piles ?? []), { id: newId(), name }] })
}

export async function renamePile(deckId: string, pileId: string, name: string) {
  const deck = await db.decks.get(deckId)
  await db.decks.update(deckId, {
    piles: (deck?.piles ?? []).map((p) => (p.id === pileId ? { ...p, name } : p)),
  })
}

export async function removePile(deckId: string, pileId: string) {
  const deck = await db.decks.get(deckId)
  await db.decks.update(deckId, { piles: (deck?.piles ?? []).filter((p) => p.id !== pileId) })
}

export async function setFree(deckId: string, free: boolean) {
  await db.decks.update(deckId, { free })
}
