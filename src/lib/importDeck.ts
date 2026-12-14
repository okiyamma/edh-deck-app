import { db, CACHE_TTL_MS, newId } from './db'
import { parseDeckText } from './parse'
import {
  fetchCollection,
  fetchFuzzy,
  fetchJapaneseNames,
  isJapanese,
  resolveJapaneseNames,
  imagesOf,
  normName,
  oracleIdOf,
  toCached,
  type Identifier,
  type SfCard,
} from './scryfall'
import type { CachedCard, DeckCard, ParsedLine } from './types'

export interface ImportProgress {
  message: string
}

export interface ImportResult {
  deckId: string
  unresolved: { raw: string; lineNo: number; reason: string }[]
}

async function findCached(name: string): Promise<CachedCard | undefined> {
  const key = normName(name)
  // 独自の呼び名（通称）で書かれた行も受け付ける
  const alias = await db.aliases.where('norm').equals(key).first()
  if (alias) {
    const c = await db.cardCache.get(alias.oracleId)
    if (c) return c
  }
  const hit = await db.cardCache.where('names').equals(key).first()
  if (hit && Date.now() - hit.fetchedAt < CACHE_TTL_MS) return hit
  return undefined
}

/** 取得したカードをキャッシュに保存（日本語名の取得結果は引き継ぐ） */
export async function saveCards(cards: SfCard[]): Promise<Map<string, CachedCard>> {
  const out = new Map<string, CachedCard>()
  for (const c of cards) {
    const fresh = toCached(c)
    const old = await db.cardCache.get(fresh.oracleId)
    if (old?.jaChecked) {
      fresh.jaChecked = true
      fresh.jaName = old.jaName
      fresh.jaFrontName = old.jaFrontName
      if (old.jaName) fresh.names = [...new Set([...fresh.names, normName(old.jaName)])]
    }
    out.set(fresh.oracleId, fresh)
  }
  await db.cardCache.bulkPut([...out.values()])
  return out
}

/** 日本語名が未取得のカードについて日本語名を取得してキャッシュを更新する */
export async function fillJapaneseNames(oracleIds: string[]): Promise<void> {
  const targets = (await db.cardCache.bulkGet(oracleIds)).filter(
    (c): c is CachedCard => !!c && !c.jaChecked,
  )
  if (!targets.length) return
  const ja = await fetchJapaneseNames(targets.map((c) => c.oracleId))
  for (const c of targets) {
    const hit = ja.get(c.oracleId)
    c.jaChecked = true
    if (hit) {
      c.jaName = hit.name
      c.jaFrontName = hit.front
      c.names = [...new Set([...c.names, normName(hit.name), normName(hit.front)])]
    }
  }
  await db.cardCache.bulkPut(targets)
}

/** 1枚の名前を解決する（キャッシュ → あいまい検索） */
export async function resolveOne(name: string): Promise<CachedCard | undefined> {
  const cached = await findCached(name)
  if (cached) return cached
  if (isJapanese(name)) {
    const en = (await resolveJapaneseNames([name])).get(normName(name))
    if (!en) return undefined
    name = en
  }
  const sf = await fetchFuzzy(name)
  if (!sf) return undefined
  const saved = await saveCards([sf])
  const card = saved.get(oracleIdOf(sf))
  if (card) await fillJapaneseNames([card.oracleId])
  return card ? await db.cardCache.get(card.oracleId) : undefined
}

export async function importDeckText(
  text: string,
  fallbackName: string,
  onProgress: (p: ImportProgress) => void,
): Promise<ImportResult> {
  const parsed = parseDeckText(text)
  const unresolved: ImportResult['unresolved'] = parsed.errors.map((e) => ({
    ...e,
    reason: '行を解釈できませんでした',
  }))

  // 1) キャッシュから解決できるものを先に解決
  onProgress({ message: 'キャッシュを確認しています…' })
  const resolved = new Map<ParsedLine, { card: CachedCard; sf?: SfCard }>()
  const needFetch: ParsedLine[] = []
  for (const e of parsed.entries) {
    const c = e.set ? undefined : await findCached(e.name)
    if (c) resolved.set(e, { card: c })
    else needFetch.push(e)
  }

  // 2) 日本語名の行は英語名に変換する（晴れる屋形式など）
  const jaLines = needFetch.filter((e) => isJapanese(e.name))
  if (jaLines.length) {
    onProgress({ message: `日本語名を英語名に変換しています（0/${jaLines.length}）…` })
    const map = await resolveJapaneseNames(
      jaLines.map((e) => e.name),
      (n, t) => onProgress({ message: `日本語名を英語名に変換しています（${n}/${t}）…` }),
    )
    for (const e of jaLines) {
      const en = map.get(normName(e.name))
      if (en) e.name = en
      else {
        unresolved.push({ raw: e.raw, lineNo: e.lineNo, reason: '日本語名からカードを特定できませんでした' })
        needFetch.splice(needFetch.indexOf(e), 1)
      }
    }
  }

  // 3) まとめて取得
  if (needFetch.length) {
    const ids: Identifier[] = needFetch.map((e) =>
      e.set && e.collectorNumber
        ? { set: e.set, collector_number: e.collectorNumber }
        : { name: e.name },
    )
    onProgress({ message: `Scryfallからカード情報を取得しています（0/${ids.length}）…` })
    const { found } = await fetchCollection(ids, (n) =>
      onProgress({ message: `Scryfallからカード情報を取得しています（${n}/${ids.length}）…` }),
    )
    const saved = await saveCards(found)

    const byName = new Map<string, SfCard>()
    const byPrint = new Map<string, SfCard>()
    for (const c of found) {
      byPrint.set(`${c.set}/${c.collector_number}`, c)
      byName.set(normName(c.name), c)
      for (const f of c.card_faces ?? []) byName.set(normName(f.name), c)
    }

    const retry: ParsedLine[] = []
    for (const e of needFetch) {
      const sf =
        (e.set && e.collectorNumber && byPrint.get(`${e.set}/${e.collectorNumber}`)) ||
        byName.get(normName(e.name))
      const card = sf && saved.get(oracleIdOf(sf))
      if (sf && card) resolved.set(e, { card, sf: e.set ? sf : undefined })
      else retry.push(e)
    }

    // 4) 見つからなかったものは1枚ずつあいまい検索（両面カードの片面名、表記ゆれなど）
    for (const [i, e] of retry.entries()) {
      onProgress({ message: `表記ゆれを確認しています（${i + 1}/${retry.length}）: ${e.name}` })
      const front = e.name.split(/\s*\/\/?\s*/)[0]
      const sf = (await fetchFuzzy(e.name)) ?? (front !== e.name ? await fetchFuzzy(front) : undefined)
      if (!sf) {
        unresolved.push({ raw: e.raw, lineNo: e.lineNo, reason: 'カードが見つかりませんでした' })
        continue
      }
      const saved2 = await saveCards([sf])
      const card = saved2.get(oracleIdOf(sf))!
      resolved.set(e, { card })
    }
  }

  // 5) 日本語名
  onProgress({ message: '日本語名を取得しています…' })
  const oracleIds = [...new Set([...resolved.values()].map((r) => r.card.oracleId))]
  try {
    await fillJapaneseNames(oracleIds)
  } catch (err) {
    console.warn('日本語名の取得に失敗しました', err)
  }

  // 6) デッキとして保存（同じカード・同じ区分は1行にまとめる）
  onProgress({ message: 'デッキを保存しています…' })
  const deckId = newId()
  const now = Date.now()
  const merged = new Map<string, DeckCard>()
  let order = 0
  for (const e of parsed.entries) {
    const r = resolved.get(e)
    if (!r) continue
    const key = `${r.card.oracleId}/${e.board}`
    const existing = merged.get(key)
    if (existing) {
      existing.qty += e.qty
      if (e.tags) existing.tags = [...new Set([...(existing.tags ?? []), ...e.tags])]
      continue
    }
    const img = r.sf ? imagesOf(r.sf) : undefined
    merged.set(key, {
      deckId,
      oracleId: r.card.oracleId,
      qty: e.qty,
      board: e.board,
      order: order++,
      ...(e.tags ? { tags: e.tags } : {}),
      ...(r.sf ? { scryfallId: r.sf.id, image: img?.image, imageLarge: img?.imageLarge } : {}),
    })
  }

  unresolved.sort((a, b) => a.lineNo - b.lineNo)
  await db.transaction('rw', db.decks, db.deckCards, async () => {
    await db.decks.add({
      id: deckId,
      name: parsed.deckName || fallbackName,
      createdAt: now,
      updatedAt: now,
      sourceText: text,
      unresolved,
    })
    await db.deckCards.bulkAdd([...merged.values()])
  })

  return { deckId, unresolved }
}
