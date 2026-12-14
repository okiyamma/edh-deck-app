import type { CachedCard } from './types'

const API = 'https://api.scryfall.com'
// Scryfall の検索系エンドポイントは毎秒2回まで。余裕を持って間隔を空ける
const MIN_INTERVAL_MS = 550

let lastCall = 0
let queue: Promise<unknown> = Promise.resolve()

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastCall + MIN_INTERVAL_MS - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastCall = Date.now()
    return fn()
  })
  queue = run.catch(() => undefined)
  return run
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return throttled(async () => {
    // ブラウザからは User-Agent を変更できないため Accept のみ付ける
    const res = await fetch(path.startsWith('http') ? path : API + path, {
      ...init,
      headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
    })
    if (res.status === 429) {
      throw new Error('Scryfallへのアクセスが多すぎるため一時的に制限されました。30秒ほど待ってから再度お試しください。')
    }
    const body = await res.json()
    if (!res.ok && res.status !== 404) {
      throw new Error(body?.details ?? `Scryfall API エラー (${res.status})`)
    }
    return body as T
  })
}

/* ---------- Scryfall のレスポンス型（使う項目のみ） ---------- */

interface SfFace {
  name: string
  printed_name?: string
  mana_cost?: string
  type_line?: string
  oracle_id?: string
  colors?: string[]
  image_uris?: { normal?: string; large?: string }
}

export interface SfCard {
  object: 'card'
  id: string
  oracle_id?: string
  name: string
  printed_name?: string
  lang: string
  layout: string
  mana_cost?: string
  cmc?: number
  type_line?: string
  colors?: string[]
  color_identity: string[]
  rarity: string
  set: string
  collector_number: string
  image_uris?: { normal?: string; large?: string }
  card_faces?: SfFace[]
}

interface SfList<T> {
  object: 'list' | 'error'
  data?: T[]
  has_more?: boolean
  next_page?: string
  not_found?: Record<string, string>[]
}

export function oracleIdOf(c: SfCard): string {
  return c.oracle_id ?? c.card_faces?.[0]?.oracle_id ?? c.id
}

export function imagesOf(c: SfCard): { image?: string; imageLarge?: string; backImage?: string } {
  if (c.image_uris) return { image: c.image_uris.normal, imageLarge: c.image_uris.large }
  const f = c.card_faces ?? []
  return {
    image: f[0]?.image_uris?.normal,
    imageLarge: f[0]?.image_uris?.large,
    backImage: f[1]?.image_uris?.normal,
  }
}

export function toCached(c: SfCard): CachedCard {
  const faces = c.card_faces ?? []
  const frontName = faces[0]?.name ?? c.name
  // 両面カードは表面の色を使う
  const colors = c.colors ?? faces[0]?.colors ?? []
  const names = new Set<string>([c.name, frontName, ...faces.map((f) => f.name)].map(normName))
  return {
    oracleId: oracleIdOf(c),
    scryfallId: c.id,
    name: c.name,
    frontName,
    jaChecked: false,
    manaCost: c.mana_cost ?? faces.map((f) => f.mana_cost).filter(Boolean).join(' // '),
    cmc: c.cmc ?? 0,
    typeLine: c.type_line ?? faces.map((f) => f.type_line).join(' // '),
    colors,
    colorIdentity: c.color_identity,
    rarity: c.rarity,
    set: c.set,
    collectorNumber: c.collector_number,
    ...imagesOf(c),
    names: [...names],
    fetchedAt: Date.now(),
  }
}

export function normName(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export type Identifier = { name: string } | { set: string; collector_number: string }

/** /cards/collection で最大75枚ずつまとめて取得する */
export async function fetchCollection(
  ids: Identifier[],
  onProgress?: (done: number) => void,
): Promise<{ found: SfCard[]; notFound: Identifier[] }> {
  const found: SfCard[] = []
  const notFound: Identifier[] = []
  for (let i = 0; i < ids.length; i += 75) {
    const chunk = ids.slice(i, i + 75)
    const res = await request<SfList<SfCard>>('/cards/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiers: chunk }),
    })
    found.push(...(res.data ?? []))
    notFound.push(...((res.not_found ?? []) as Identifier[]))
    onProgress?.(Math.min(i + 75, ids.length))
  }
  return { found, notFound }
}

/** 名前のあいまい検索（1枚ずつ）。見つからなければ undefined */
export async function fetchFuzzy(name: string): Promise<SfCard | undefined> {
  const res = await request<SfCard | { object: 'error' }>(
    '/cards/named?fuzzy=' + encodeURIComponent(name),
  )
  return res.object === 'card' ? res : undefined
}

/**
 * oracle_id の一覧から日本語版の印刷名を取得する。
 * 戻り値: oracle_id → { name, front }
 */
export async function fetchJapaneseNames(
  oracleIds: string[],
): Promise<Map<string, { name: string; front: string }>> {
  const out = new Map<string, { name: string; front: string }>()
  const take = (cards: SfCard[]) => {
    for (const c of cards) {
      const id = oracleIdOf(c)
      if (c.lang !== 'ja' || out.has(id)) continue
      const n = jaNameOf(c)
      if (n) out.set(id, n)
    }
  }
  const run = async (ids: string[], unique: 'cards' | 'prints') => {
    const CHUNK = 20 // 検索クエリの長さを抑える
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK)
      const q = `lang:ja (${chunk.map((id) => `oracleid:${id}`).join(' or ')})`
      let url: string | undefined =
        `/cards/search?unique=${unique}&include_multilingual=true&q=` + encodeURIComponent(q)
      while (url) {
        const res: SfList<SfCard> = await request<SfList<SfCard>>(url)
        take(res.data ?? [])
        url = res.has_more ? res.next_page : undefined
      }
    }
  }
  await run(oracleIds, 'cards')
  // 代表の版に日本語の印刷名が無い場合（古い版など）は全ての版から探す
  const rest = oracleIds.filter((id) => !out.has(id))
  if (rest.length) await run(rest, 'prints')
  return out
}

/** 日本語版カードの印刷名。両面カードは各面の名前を " // " でつなぐ */
export function jaNameOf(c: SfCard): { name: string; front: string } | undefined {
  // 日本語版でも印刷名に英語名が入っている場合があるため、日本語を含むものだけ採用する
  const faces = c.card_faces ?? []
  if (c.printed_name && isJapanese(c.printed_name)) {
    return { name: c.printed_name, front: faces[0]?.printed_name ?? c.printed_name }
  }
  if (faces.length && faces.every((f) => f.printed_name && isJapanese(f.printed_name))) {
    const names = faces.map((f) => f.printed_name!)
    return { name: names.join(' // '), front: names[0] }
  }
  return undefined
}

export function isJapanese(s: string): boolean {
  return /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/.test(s)
}

function quoteName(s: string): string {
  return '"' + s.replace(/"/g, '') + '"'
}

/**
 * 日本語のカード名から英語名を引く（晴れる屋などの日本語リスト用）。
 * まとめて完全一致で検索し、見つからなかった名前は1件ずつ部分一致で探す。
 * 戻り値: 正規化した日本語名 → 英語名
 */
export async function resolveJapaneseNames(
  names: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const wanted = new Set(names.map(normName))
  const collect = (cards: SfCard[]) => {
    for (const c of cards) {
      const faces = c.card_faces ?? []
      const candidates = [c.printed_name, ...faces.map((f) => f.printed_name), jaNameOf(c)?.name]
      for (const n of candidates) {
        if (!n) continue
        const key = normName(n)
        if (wanted.has(key) && !out.has(key)) out.set(key, c.name)
      }
    }
  }
  const searchAll = async (q: string): Promise<SfCard[]> => {
    const all: SfCard[] = []
    let url: string | undefined =
      '/cards/search?unique=cards&include_multilingual=true&q=' + encodeURIComponent(q)
    while (url) {
      const res: SfList<SfCard> = await request<SfList<SfCard>>(url)
      all.push(...(res.data ?? []))
      url = res.has_more ? res.next_page : undefined
    }
    return all
  }

  const list = [...new Set(names)]
  const CHUNK = 15
  for (let i = 0; i < list.length; i += CHUNK) {
    const chunk = list.slice(i, i + CHUNK)
    collect(await searchAll(`lang:ja (${chunk.map((n) => '!' + quoteName(n)).join(' or ')})`))
    onProgress?.(Math.min(i + CHUNK, list.length), list.length)
  }
  // 完全一致で見つからなかったもの（両面カードの片面名、記号の違いなど）
  for (const n of list) {
    if (out.has(normName(n))) continue
    const found = await searchAll(`lang:ja ${quoteName(n)}`)
    collect(found)
    if (!out.has(normName(n)) && found.length === 1) out.set(normName(n), found[0].name)
  }
  return out
}

/**
 * カード検索（最初の1ページのみ）。日本語を含む語は日本語版の印刷名で探す。
 * identity を渡すと、その固有色に収まるカードだけに絞る。
 */
export async function searchCards(text: string, identity?: string[]): Promise<SfCard[]> {
  const ja = isJapanese(text)
  let q = ja ? `lang:ja ${text}` : text
  if (identity) q += ` id<=${identity.length ? identity.join('') : 'c'}`
  const res = await request<SfList<SfCard>>(
    `/cards/search?unique=cards&order=edhrec${ja ? '&include_multilingual=true' : ''}&q=` +
      encodeURIComponent(q),
  )
  return res.data ?? []
}

/** 英語名の完全一致で1枚取得する */
export async function fetchExact(name: string): Promise<SfCard | undefined> {
  const res = await request<SfCard | { object: 'error' }>('/cards/named?exact=' + encodeURIComponent(name))
  return res.object === 'card' ? res : undefined
}
