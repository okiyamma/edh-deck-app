import { db } from './db'
import { normName } from './scryfall'
import { hashString, mergeAliases, planDecks, stableStringify, type DeckSide } from './syncPlan'
import type { CachedCard, Deck, DeckCard } from './types'

/**
 * GitHub の非公開 Gist を使った端末間の同期。
 * デッキごとに1ファイル（deck-<id>.json）と、通称のファイル（aliases.json）を置く。
 * トークンは各端末のブラウザ（localStorage）にだけ保存する。
 */

const CONFIG_KEY = 'edh-deck-app:sync'
const GIST_DESCRIPTION = 'edh-deck-app sync'
const API = 'https://api.github.com'
const DECK_FILE = /^deck-([\w-]+)\.json$/
const ALIAS_FILE = 'aliases.json'

interface SyncConfig {
  token: string
  gistId?: string
  /** 前回同期した時点のデッキの中身（ハッシュ）と通称 */
  base: { decks: Record<string, string>; aliases: Record<string, string> }
  lastSync?: number
}

export type SyncState = 'off' | 'idle' | 'syncing' | 'error'
export interface SyncStatus {
  state: SyncState
  lastSync?: number
  error?: string
  gistId?: string
}

interface DeckFile {
  v: 1
  deck: Deck
  cards: Omit<DeckCard, 'id' | 'deckId'>[]
  /** 受け取った端末で Scryfall に問い合わせずに表示できるよう、カード情報も入れる */
  cache: CachedCard[]
}

function loadConfig(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    return raw ? (JSON.parse(raw) as SyncConfig) : null
  } catch {
    return null
  }
}

function saveConfig(c: SyncConfig | null) {
  if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c))
  else localStorage.removeItem(CONFIG_KEY)
}

// ---- 状態の通知（画面の表示用） ----

let status: SyncStatus = (() => {
  const c = loadConfig()
  return c ? { state: 'idle', lastSync: c.lastSync, gistId: c.gistId } : { state: 'off' }
})()
const listeners = new Set<() => void>()

function setStatus(s: Partial<SyncStatus>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l())
}

export function getSyncStatus(): SyncStatus {
  return status
}

export function subscribeSync(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function isSyncEnabled(): boolean {
  return !!loadConfig()
}

// ---- GitHub API ----

async function gh<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, {
    ...init,
    // Gist の取得結果がブラウザに古いまま残らないようにする
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (!res.ok) {
    const msg =
      res.status === 401
        ? 'トークンが無効です（期限切れか、貼り付け間違いの可能性があります）'
        : res.status === 403 || res.status === 404
          ? 'Gist を読み書きできません（トークンに gist の権限があるか確認してください）'
          : `GitHub との通信に失敗しました（${res.status}）`
    throw new SyncError(msg, res.status)
  }
  return (await res.json()) as T
}

class SyncError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

interface GistFile {
  filename: string
  content?: string
  truncated?: boolean
  raw_url: string
}
interface Gist {
  id: string
  description: string | null
  files: Record<string, GistFile>
}

async function findOrCreateGist(token: string): Promise<string> {
  for (let page = 1; page <= 10; page++) {
    const list = await gh<Gist[]>(token, `/gists?per_page=100&page=${page}`)
    const hit = list.find((g) => g.description === GIST_DESCRIPTION)
    if (hit) return hit.id
    if (list.length < 100) break
  }
  const created = await gh<Gist>(token, '/gists', {
    method: 'POST',
    body: JSON.stringify({
      description: GIST_DESCRIPTION,
      public: false,
      files: { 'README.md': { content: 'EDHデッキアプリの端末間同期データです。手で編集しないでください。' } },
    }),
  })
  return created.id
}

async function fileContent(f: GistFile): Promise<string> {
  if (!f.truncated && f.content !== undefined) return f.content
  const res = await fetch(f.raw_url, { cache: 'no-store' })
  if (!res.ok) throw new SyncError(`同期データの読み込みに失敗しました（${res.status}）`)
  return res.text()
}

// ---- ローカルのデータ ----

function deckHash(deck: Deck, cards: DeckFile['cards']): string {
  return hashString(stableStringify({ deck, cards }))
}

function cardsOf(rows: DeckCard[]): DeckFile['cards'] {
  return rows
    .map(({ id: _id, deckId: _deckId, ...rest }) => rest)
    .sort((a, b) => a.order - b.order || a.oracleId.localeCompare(b.oracleId) || a.board.localeCompare(b.board))
}

interface LocalDeck {
  deck: Deck
  cards: DeckFile['cards']
  hash: string
}

async function readLocal(): Promise<{ decks: Record<string, LocalDeck>; aliases: Record<string, string> }> {
  const [decks, rows, aliases] = await Promise.all([db.decks.toArray(), db.deckCards.toArray(), db.aliases.toArray()])
  const byDeck = new Map<string, DeckCard[]>()
  for (const r of rows) {
    const list = byDeck.get(r.deckId) ?? []
    list.push(r)
    byDeck.set(r.deckId, list)
  }
  const out: Record<string, LocalDeck> = {}
  for (const deck of decks) {
    const cards = cardsOf(byDeck.get(deck.id) ?? [])
    out[deck.id] = { deck, cards, hash: deckHash(deck, cards) }
  }
  return { decks: out, aliases: Object.fromEntries(aliases.map((a) => [a.oracleId, a.alias])) }
}

/** 前回の同期から、この端末で何か変わったか（変わっていなければ通信しない） */
async function hasLocalChanges(cfg: SyncConfig): Promise<boolean> {
  const local = await readLocal()
  const ids = new Set([...Object.keys(local.decks), ...Object.keys(cfg.base.decks)])
  for (const id of ids) if (local.decks[id]?.hash !== cfg.base.decks[id]) return true
  return stableStringify(local.aliases) !== stableStringify(cfg.base.aliases)
}

// ---- 同期 ----

let running: Promise<void> | null = null
let again = false

/**
 * 同期する。onlyIfChanged ならこの端末で変更があるときだけ通信する。
 * 実行中に呼ばれたら、終わった後にもう一度だけ同期する。
 */
export function syncNow(opts: { onlyIfChanged?: boolean } = {}): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      do {
        again = false
        await syncOnce(opts.onlyIfChanged ?? false)
      } while (again)
    } finally {
      running = null
    }
  })()
  return running
}

async function syncOnce(onlyIfChanged: boolean): Promise<void> {
  const cfg = loadConfig()
  if (!cfg) {
    setStatus({ state: 'off' })
    return
  }
  if (onlyIfChanged && cfg.gistId && !(await hasLocalChanges(cfg))) return
  setStatus({ state: 'syncing', error: undefined })
  try {
    if (!cfg.gistId) cfg.gistId = await findOrCreateGist(cfg.token)
    let gist: Gist
    try {
      gist = await gh<Gist>(cfg.token, `/gists/${cfg.gistId}`)
    } catch (err) {
      // Gist が消されていたら探し直す（無ければ作る）
      if (!(err instanceof SyncError && err.status === 404)) throw err
      cfg.gistId = await findOrCreateGist(cfg.token)
      cfg.base = { decks: {}, aliases: {} }
      gist = await gh<Gist>(cfg.token, `/gists/${cfg.gistId}`)
    }

    // 同期先のデータ
    const remote: Record<string, DeckFile & { hash: string }> = {}
    let remoteAliases: Record<string, string> = {}
    for (const [name, f] of Object.entries(gist.files)) {
      const m = name.match(DECK_FILE)
      if (m) {
        const data = JSON.parse(await fileContent(f)) as DeckFile
        remote[m[1]] = { ...data, hash: deckHash(data.deck, data.cards) }
      } else if (name === ALIAS_FILE) {
        remoteAliases = JSON.parse(await fileContent(f)) as Record<string, string>
      }
    }

    const local = await readLocal()
    const side = (d: { deck: Deck; hash: string }): DeckSide => ({ hash: d.hash, updatedAt: d.deck.updatedAt })
    const plan = planDecks(
      Object.fromEntries(Object.entries(local.decks).map(([id, d]) => [id, side(d)])),
      Object.fromEntries(Object.entries(remote).map(([id, d]) => [id, side(d)])),
      cfg.base.decks,
    )
    const aliases = mergeAliases(local.aliases, remoteAliases, cfg.base.aliases)

    // こちらへ反映
    await db.transaction('rw', [db.decks, db.deckCards, db.cardCache, db.aliases], async () => {
      for (const id of plan.pull) {
        const r = remote[id]
        await db.deckCards.where('deckId').equals(id).delete()
        await db.decks.put(r.deck)
        await db.deckCards.bulkAdd(r.cards.map((c) => ({ ...c, deckId: id })))
        const have = await db.cardCache.bulkGet(r.cache.map((c) => c.oracleId))
        const newer = r.cache.filter((c, i) => !have[i] || have[i]!.fetchedAt < c.fetchedAt)
        if (newer.length) await db.cardCache.bulkPut(newer)
      }
      for (const id of plan.deleteLocal) {
        await db.deckCards.where('deckId').equals(id).delete()
        await db.decks.delete(id)
      }
      if (stableStringify(aliases) !== stableStringify(local.aliases)) {
        const removed = Object.keys(local.aliases).filter((k) => !(k in aliases))
        if (removed.length) await db.aliases.bulkDelete(removed)
        await db.aliases.bulkPut(
          Object.entries(aliases)
            .filter(([k, v]) => local.aliases[k] !== v)
            .map(([oracleId, alias]) => ({ oracleId, alias, norm: normName(alias) })),
        )
      }
    })

    // 同期先へ反映
    const files: Record<string, { content: string } | null> = {}
    for (const id of plan.push) {
      const d = local.decks[id]
      const ids = [...new Set(d.cards.map((c) => c.oracleId))]
      const cache = (await db.cardCache.bulkGet(ids))
        .filter((c): c is CachedCard => !!c)
        .map(({ alias: _alias, ...c }) => c)
      const file: DeckFile = { v: 1, deck: d.deck, cards: d.cards, cache }
      files[`deck-${id}.json`] = { content: JSON.stringify(file) }
    }
    for (const id of plan.deleteRemote) files[`deck-${id}.json`] = null
    if (stableStringify(aliases) !== stableStringify(remoteAliases)) {
      files[ALIAS_FILE] = { content: JSON.stringify(aliases, null, 1) }
    }
    if (Object.keys(files).length) {
      await gh(cfg.token, `/gists/${cfg.gistId}`, { method: 'PATCH', body: JSON.stringify({ files }) })
    }

    // 今の状態を次回の基準にする
    const after = await readLocal()
    cfg.base = {
      decks: Object.fromEntries(Object.entries(after.decks).map(([id, d]) => [id, d.hash])),
      aliases: after.aliases,
    }
    cfg.lastSync = Date.now()
    saveConfig(cfg)
    setStatus({ state: 'idle', lastSync: cfg.lastSync, gistId: cfg.gistId })
  } catch (err) {
    // 途中で失敗しても、見つけた Gist は覚えておく
    if (cfg.gistId) saveConfig({ ...loadConfig()!, gistId: cfg.gistId })
    setStatus({ state: 'error', error: err instanceof Error ? err.message : String(err) })
  }
}

/** トークンを登録して最初の同期をする */
export async function enableSync(token: string): Promise<void> {
  saveConfig({ token: token.trim(), base: { decks: {}, aliases: {} } })
  setStatus({ state: 'idle', error: undefined, lastSync: undefined, gistId: undefined })
  await syncNow()
}

/** この端末の同期設定を消す（同期先のデータとこの端末のデッキはそのまま） */
export function disableSync() {
  saveConfig(null)
  setStatus({ state: 'off', error: undefined, lastSync: undefined, gistId: undefined })
}
