import { useEffect, useRef, useState } from 'react'
import { db } from '../lib/db'
import { addToDeck, cacheSearchResult } from '../lib/deckEdit'
import { displayName, outsideIdentity, type NameLang } from '../lib/grouping'
import { imagesOf, isJapanese, jaNameOf, normName, oracleIdOf, searchCards, type SfCard } from '../lib/scryfall'
import type { Board, CachedCard, DeckCardView } from '../lib/types'
import { ManaCost } from './ManaCost'

interface Hit {
  oracleId: string
  /** 表示名 */
  name: string
  /** 英語名（表示名と違うとき） */
  sub?: string
  manaCost: string
  typeLine: string
  image?: string
  colorIdentity: string[]
  cached?: CachedCard
  sf?: SfCard
}

const BOARD_LABELS: Record<Board, string> = {
  main: 'メイン',
  maybe: '検討中',
  side: 'サイド',
  commander: '統率者',
}

function fromCached(c: CachedCard & { alias?: string }, lang: NameLang): Hit {
  const name = displayName(c, lang)
  return {
    oracleId: c.oracleId,
    name,
    sub: name !== c.name ? c.name : undefined,
    manaCost: c.manaCost,
    typeLine: c.typeLine,
    image: c.image,
    colorIdentity: c.colorIdentity,
    cached: c,
  }
}

function fromScryfall(sf: SfCard): Hit {
  const ja = sf.lang === 'ja' ? jaNameOf(sf) : undefined
  return {
    oracleId: oracleIdOf(sf),
    name: ja?.name ?? sf.name,
    sub: ja ? sf.name : undefined,
    manaCost: sf.mana_cost ?? (sf.card_faces ?? []).map((f) => f.mana_cost).filter(Boolean).join(' // '),
    typeLine: sf.type_line ?? '',
    image: imagesOf(sf).image,
    colorIdentity: sf.color_identity,
    sf,
  }
}

/** 手元のデータ（通称・取得済みのカード）から前方一致で探す */
async function searchLocal(q: string, lang: NameLang): Promise<Hit[]> {
  const key = normName(q)
  const aliases = await db.aliases.filter((a) => a.norm.includes(key)).limit(10).toArray()
  const byAlias = (await db.cardCache.bulkGet(aliases.map((a) => a.oracleId)))
    .map((c, i) => (c ? { ...c, alias: aliases[i].alias } : undefined))
    .filter((c): c is CachedCard & { alias: string } => !!c)
  const byName = await db.cardCache.where('names').startsWith(key).limit(20).toArray()
  const seen = new Set<string>()
  const out: Hit[] = []
  const allAliases = new Map(
    (await db.aliases.bulkGet(byName.map((c) => c.oracleId))).filter((a) => !!a).map((a) => [a!.oracleId, a!.alias]),
  )
  for (const c of [...byAlias, ...byName.map((c) => ({ ...c, alias: allAliases.get(c.oracleId) }))]) {
    if (seen.has(c.oracleId)) continue
    seen.add(c.oracleId)
    out.push(fromCached(c, lang))
  }
  return out
}

export function AddCard({
  deckId,
  views,
  identity,
  lang,
  onClose,
}: {
  deckId: string
  views: DeckCardView[]
  identity?: string[]
  lang: NameLang
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [board, setBoard] = useState<Board>('main')
  const [limitIdentity, setLimitIdentity] = useState(true)
  const [local, setLocal] = useState<Hit[]>([])
  const [remote, setRemote] = useState<Hit[]>([])
  const [status, setStatus] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const seq = useRef(0)

  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const ident = limitIdentity ? identity : undefined
  const identKey = ident ? ident.join('') : null

  useEffect(() => {
    const text = q.trim()
    const my = ++seq.current
    if (!text) return
    searchLocal(text, lang).then((h) => my === seq.current && setLocal(h))
    if (text.length < (isJapanese(text) ? 1 : 2)) return
    // 入力が止まってから Scryfall を検索する（回数制限があるため）
    const t = setTimeout(async () => {
      setStatus('Scryfallを検索しています…')
      try {
        const found = await searchCards(text, identKey === null ? undefined : identKey.split(''))
        if (my !== seq.current) return
        setRemote(found.slice(0, 40).map(fromScryfall))
        setStatus(found.length ? null : 'Scryfallでは見つかりませんでした')
      } catch (err) {
        if (my === seq.current) setStatus(err instanceof Error ? err.message : String(err))
      }
    }, 600)
    return () => clearTimeout(t)
  }, [q, lang, identKey])

  const inDeck = (oracleId: string) =>
    views.filter((v) => v.oracleId === oracleId).reduce((a, v) => a + v.qty, 0)

  async function add(h: Hit) {
    setAdding(h.oracleId)
    try {
      const card = h.cached ?? (h.sf ? await cacheSearchResult(h.sf) : undefined)
      if (!card) throw new Error('カード情報を取得できませんでした')
      await addToDeck(deckId, card.oracleId, board)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err))
    } finally {
      setAdding(null)
    }
  }

  const localIds = new Set(local.map((h) => h.oracleId))
  const hits = !q.trim()
    ? []
    : [
    ...local.filter((h) => !ident || !outsideIdentity(h.cached!, ident)),
    ...remote.filter((h) => !localIds.has(h.oracleId)),
  ]

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal add-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal aria-label="カードを追加">
        <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>カードを追加</h2>
        <input
          ref={inputRef}
          className="text-input search-input"
          type="search"
          placeholder="カード名（日本語・英語・通称）"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="row wrap">
          <span>追加先</span>
          {(Object.keys(BOARD_LABELS) as Board[]).map((b) => (
            <button key={b} type="button" className={board === b ? 'primary' : ''} onClick={() => setBoard(b)}>
              {BOARD_LABELS[b]}
            </button>
          ))}
        </div>
        {identity && (
          <label className="switch">
            <input type="checkbox" checked={limitIdentity} onChange={(e) => setLimitIdentity(e.target.checked)} />
            統率者の固有色に収まるカードだけ
          </label>
        )}
        <p className="hint">英語名は Scryfall の検索構文（例: <code>t:creature o:draw</code>）も使えます。</p>
        {q.trim() && status && <p className="status">{status}</p>}
        <ul className="search-results">
          {hits.map((h) => {
            const n = inDeck(h.oracleId)
            return (
              <li key={h.oracleId}>
                {h.image ? <img src={h.image} alt="" loading="lazy" /> : <span className="thumb-empty" />}
                <div className="sr-info">
                  <b>{h.name}</b>
                  {h.sub && <span className="sub">{h.sub}</span>}
                  <span className="sr-type">
                    <ManaCost cost={h.manaCost} /> {h.typeLine}
                  </span>
                </div>
                <div className="sr-actions">
                  {n > 0 && <span className="in-deck">デッキに{n}枚</span>}
                  <button type="button" className="primary" disabled={adding === h.oracleId} onClick={() => add(h)}>
                    {adding === h.oracleId ? '追加中…' : '追加'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
