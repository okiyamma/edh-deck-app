import { db } from './db'
import type { DeckCardView } from './types'

/** デッキのカードを、キャッシュしたカード情報と通称を付けて読み出す */
export async function loadDeckViews(deckId: string): Promise<DeckCardView[]> {
  const rows = await db.deckCards.where('deckId').equals(deckId).toArray()
  const ids = rows.map((r) => r.oracleId)
  const [cards, aliases] = await Promise.all([db.cardCache.bulkGet(ids), db.aliases.bulkGet(ids)])
  return rows
    .map((r, i) => (cards[i] ? ({ ...r, card: { ...cards[i]!, alias: aliases[i]?.alias } } as DeckCardView) : null))
    .filter((v): v is DeckCardView => !!v)
}
