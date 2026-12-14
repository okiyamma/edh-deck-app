import Dexie, { type EntityTable } from 'dexie'
import type { Alias, CachedCard, Deck, DeckCard } from './types'

export const db = new Dexie('edh-deck-app') as Dexie & {
  decks: EntityTable<Deck, 'id'>
  deckCards: EntityTable<DeckCard, 'id'>
  cardCache: EntityTable<CachedCard, 'oracleId'>
  aliases: EntityTable<Alias, 'oracleId'>
}

db.version(1).stores({
  decks: 'id, updatedAt',
  deckCards: '++id, deckId, oracleId',
  cardCache: 'oracleId, *names, fetchedAt',
})

db.version(2).stores({
  aliases: 'oracleId, norm',
})

/** カード情報の再取得間隔（ルール上のデータはほぼ変わらないため7日） */
export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export function newId(): string {
  return crypto.randomUUID()
}
