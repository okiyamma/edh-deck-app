import { db } from './db'
import { fillJapaneseNames, saveCards } from './importDeck'
import { fetchExact, jaNameOf, normName, oracleIdOf, type SfCard } from './scryfall'
import type { Board, CachedCard, DeckCard } from './types'

async function touch(deckId: string) {
  await db.decks.update(deckId, { updatedAt: Date.now() })
}

/** 検索結果のカードをキャッシュに入れる（日本語版の結果は英語版を取り直す） */
export async function cacheSearchResult(sf: SfCard): Promise<CachedCard | undefined> {
  const id = oracleIdOf(sf)
  const cached = await db.cardCache.get(id)
  if (cached) return cached
  const ja = sf.lang === 'ja' ? jaNameOf(sf) : undefined
  const en = sf.lang === 'en' ? sf : await fetchExact(sf.name)
  if (!en) return undefined
  const saved = (await saveCards([en])).get(oracleIdOf(en))
  if (!saved) return undefined
  if (ja) {
    saved.jaChecked = true
    saved.jaName = ja.name
    saved.jaFrontName = ja.front
    saved.names = [...new Set([...saved.names, normName(ja.name), normName(ja.front)])]
    await db.cardCache.put(saved)
  } else {
    try {
      await fillJapaneseNames([saved.oracleId])
    } catch (err) {
      console.warn('日本語名の取得に失敗しました', err)
    }
  }
  return db.cardCache.get(saved.oracleId)
}

/** デッキにカードを1枚追加する。同じ区分に既にあれば枚数を増やす */
export async function addToDeck(deckId: string, oracleId: string, board: Board): Promise<void> {
  const rows = await db.deckCards.where('deckId').equals(deckId).toArray()
  const same = rows.find((r) => r.oracleId === oracleId && r.board === board)
  if (same?.id !== undefined) {
    await db.deckCards.update(same.id, { qty: same.qty + 1 })
  } else {
    const order = rows.reduce((m, r) => Math.max(m, r.order), -1) + 1
    await db.deckCards.add({ deckId, oracleId, qty: 1, board, order })
  }
  await touch(deckId)
}

export async function updateDeckCard(row: DeckCard, changes: Partial<DeckCard>): Promise<void> {
  if (row.id === undefined) return
  await db.deckCards.update(row.id, changes)
  await touch(row.deckId)
}

export async function removeDeckCard(row: DeckCard): Promise<void> {
  if (row.id === undefined) return
  await db.deckCards.delete(row.id)
  await touch(row.deckId)
}

/** 独自の呼び名を登録する。空なら削除 */
export async function setAlias(oracleId: string, alias: string): Promise<void> {
  const a = alias.trim()
  if (!a) await db.aliases.delete(oracleId)
  else await db.aliases.put({ oracleId, alias: a, norm: normName(a) })
}

/** タグを先頭（主タグ）に置く */
export function withPrimaryTag(tags: string[] | undefined, tag: string, replace?: string): string[] {
  return [tag, ...(tags ?? []).filter((t) => t !== tag && t !== replace)]
}
