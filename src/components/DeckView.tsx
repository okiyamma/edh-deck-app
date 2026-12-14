import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../lib/db'
import {
  buildGroups,
  commanderIdentity,
  GROUP_LABELS,
  SORT_LABELS,
  type GroupBy,
  type NameLang,
  type SortBy,
} from '../lib/grouping'
import { resolveOne } from '../lib/importDeck'
import { goHome } from '../lib/nav'
import type { DeckCardView } from '../lib/types'
import { setFree, snapshotLayout } from '../lib/freeLayout'
import { AddCard } from './AddCard'
import { CardModal } from './CardModal'
import { DragPiles } from './DragPiles'
import { ExportDialog } from './ExportDialog'
import { FreePiles } from './FreePiles'
import { StatsPanel } from './StatsPanel'
import { CardGrid, ListTable } from './views'

export type ViewMode = 'pile' | 'textpile' | 'card' | 'list'
const VIEW_LABELS: Record<ViewMode, string> = {
  pile: 'パイル',
  textpile: '文字パイル',
  card: 'カード',
  list: 'リスト',
}

interface Settings {
  view: ViewMode
  groupBy: Exclude<GroupBy, 'custom'>
  sortBy: SortBy
  lang: NameLang
  /** 集計パネルを開いているか */
  stats: boolean
}
const SETTINGS_KEY = 'edh-deck-app:view'
const DEFAULT_SETTINGS: Settings = { view: 'pile', groupBy: 'type', sortBy: 'cmc', lang: 'alias', stats: false }
const NAME_LABELS: Record<NameLang, string> = { alias: '通称', ja: '日本語', en: '英語' }

function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function DeckView({ deckId }: { deckId: string }) {
  const deck = useLiveQuery(() => db.decks.get(deckId), [deckId])
  const views = useLiveQuery(async () => {
    const rows = await db.deckCards.where('deckId').equals(deckId).toArray()
    const ids = rows.map((r) => r.oracleId)
    const [cards, aliases] = await Promise.all([db.cardCache.bulkGet(ids), db.aliases.bulkGet(ids)])
    return rows
      .map((r, i) =>
        cards[i] ? ({ ...r, card: { ...cards[i]!, alias: aliases[i]?.alias } } as DeckCardView) : null,
      )
      .filter((v): v is DeckCardView => !!v)
  }, [deckId])

  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [hover, setHover] = useState<DeckCardView | null>(null)
  const [selected, setSelected] = useState<DeckCardView | null>(null)
  const [dialog, setDialog] = useState<'add' | 'export' | null>(null)

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  }, [settings])

  const free = !!deck?.free
  const groups = useMemo(
    () =>
      views
        ? free
          ? buildGroups(views, 'custom', settings.sortBy, settings.lang, deck?.piles ?? [])
          : buildGroups(views, settings.groupBy, settings.sortBy, settings.lang)
        : [],
    [views, settings, free, deck?.piles],
  )
  const identity = useMemo(() => (views ? commanderIdentity(views) : undefined), [views])
  const allTags = useMemo(
    () => [...new Set((views ?? []).flatMap((v) => v.tags ?? []))].sort((a, b) => a.localeCompare(b, 'ja')),
    [views],
  )

  if (deck === undefined || views === undefined) return <div className="page">読み込み中…</div>
  if (deck === null) {
    return (
      <div className="page">
        <p>デッキが見つかりません。</p>
        <button type="button" onClick={goHome}>
          一覧へ戻る
        </button>
      </div>
    )
  }

  const total = views.filter((v) => v.board === 'main' || v.board === 'commander').reduce((a, v) => a + v.qty, 0)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }))
  const viewProps = {
    groups,
    lang: settings.lang,
    onHover: (v: DeckCardView | null) => {
      if (window.matchMedia('(hover: hover)').matches) setHover(v)
    },
    onSelect: setSelected,
    identity,
    showSubTags: !free && settings.groupBy === 'tag',
  }
  const pileView = settings.view === 'pile' || settings.view === 'textpile'

  async function toggleFree(on: boolean) {
    if (on && !deck?.piles?.length && views) {
      await snapshotLayout(deckId, views, settings.groupBy, settings.sortBy, settings.lang)
    } else {
      await setFree(deckId, on)
    }
  }

  async function relayout() {
    if (!views) return
    if (!window.confirm('今の配置を破棄して、選んでいるグループ分けと並び順で並べ直しますか？')) return
    await snapshotLayout(deckId, views, settings.groupBy, settings.sortBy, settings.lang)
  }

  async function rename(name: string) {
    const n = name.trim()
    if (n && deck && n !== deck.name) await db.decks.update(deckId, { name: n, updatedAt: Date.now() })
  }

  return (
    <div className="page deck-page">
      <header className="topbar">
        <button type="button" className="ghost" onClick={goHome} aria-label="一覧へ戻る">
          ← 一覧
        </button>
        <input
          className="deck-title"
          defaultValue={deck.name}
          key={deck.name}
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <span className={`count ${total === 100 ? 'ok' : 'warn'}`}>{total}枚</span>
      </header>

      <div className="controls">
        <label>
          表示
          <select value={settings.view} onChange={(e) => set('view', e.target.value as ViewMode)}>
            {Object.entries(VIEW_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          グループ
          <select
            value={settings.groupBy}
            onChange={(e) => set('groupBy', e.target.value as Exclude<GroupBy, 'custom'>)}
          >
            {Object.entries(GROUP_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          並び順
          <select value={settings.sortBy} onChange={(e) => set('sortBy', e.target.value as SortBy)}>
            {Object.entries(SORT_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          名前
          <select value={settings.lang} onChange={(e) => set('lang', e.target.value as NameLang)}>
            {Object.entries(NAME_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="controls actions">
        <button type="button" className="primary" onClick={() => setDialog('add')}>
          ＋ カードを追加
        </button>
        <button type="button" className={settings.stats ? 'active' : ''} onClick={() => set('stats', !settings.stats)}>
          集計{settings.stats ? 'を閉じる' : ''}
        </button>
        <button type="button" onClick={() => setDialog('export')}>
          書き出し
        </button>
      </div>

      <div className="controls free-controls">
        <label className="switch">
          <input type="checkbox" checked={free} onChange={(e) => toggleFree(e.target.checked)} />
          自由に動かす
        </label>
        {!free && pileView && (
          <span className="hint">
            {settings.groupBy === 'tag'
              ? 'カードを別の列へドラッグするとタグを付け替えます（スマホは長押し）'
              : '統率者・サイド・検討中の列とはドラッグで出し入れできます'}
          </span>
        )}
        {free && (
          <>
            <button type="button" onClick={relayout}>
              上の設定で並べ直す
            </button>
            <span className="hint">
              {pileView
                ? 'カードをドラッグして動かせます（スマホは長押し）'
                : 'ドラッグはパイル・文字パイル表示で使えます'}
            </span>
          </>
        )}
      </div>

      {!!deck.unresolved?.length && <Unresolved deckId={deckId} items={deck.unresolved} />}

      {settings.stats && <StatsPanel views={views} lang={settings.lang} onSelect={setSelected} />}

      <main className="deck-body">
        {pileView &&
          (free ? (
            <FreePiles {...viewProps} deckId={deckId} mode={settings.view as 'pile' | 'textpile'} />
          ) : (
            <DragPiles {...viewProps} mode={settings.view as 'pile' | 'textpile'} groupBy={settings.groupBy} />
          ))}
        {settings.view === 'card' && <CardGrid {...viewProps} />}
        {settings.view === 'list' && <ListTable {...viewProps} />}
      </main>

      {hover && !selected && (settings.view === 'pile' || settings.view === 'textpile' || settings.view === 'list') && (
        <div className="hover-preview" aria-hidden>
          {(hover.imageLarge ?? hover.card.imageLarge ?? hover.image ?? hover.card.image) && (
            <img src={hover.imageLarge ?? hover.card.imageLarge ?? hover.image ?? hover.card.image} alt="" />
          )}
        </div>
      )}

      {selected && (
        <CardModal
          view={views.find((v) => v.id === selected.id) ?? selected}
          lang={settings.lang}
          allTags={allTags}
          identity={identity}
          onClose={() => setSelected(null)}
        />
      )}
      {dialog === 'add' && (
        <AddCard deckId={deckId} views={views} identity={identity} lang={settings.lang} onClose={() => setDialog(null)} />
      )}
      {dialog === 'export' && <ExportDialog deckName={deck.name} views={views} onClose={() => setDialog(null)} />}
    </div>
  )
}

function Unresolved({
  deckId,
  items,
}: {
  deckId: string
  items: { raw: string; lineNo: number; reason: string }[]
}) {
  const [inputs, setInputs] = useState<Record<number, string>>({})
  const [msg, setMsg] = useState<Record<number, string>>({})

  async function remove(lineNo: number) {
    const deck = await db.decks.get(deckId)
    await db.decks.update(deckId, { unresolved: deck?.unresolved?.filter((u) => u.lineNo !== lineNo) })
  }

  async function fix(item: { raw: string; lineNo: number }) {
    const raw = (inputs[item.lineNo] ?? item.raw).trim()
    const m = raw.match(/^(\d+)\s*[xX×]?\s+(.+)$/)
    const qty = m ? parseInt(m[1], 10) : 1
    const name = m ? m[2] : raw
    setMsg((s) => ({ ...s, [item.lineNo]: '検索中…' }))
    try {
      const card = await resolveOne(name)
      if (!card) {
        setMsg((s) => ({ ...s, [item.lineNo]: '見つかりませんでした' }))
        return
      }
      const count = await db.deckCards.where('deckId').equals(deckId).count()
      await db.deckCards.add({ deckId, oracleId: card.oracleId, qty, board: 'main', order: count })
      await remove(item.lineNo)
    } catch (err) {
      setMsg((s) => ({ ...s, [item.lineNo]: err instanceof Error ? err.message : String(err) }))
    }
  }

  return (
    <section className="panel unresolved">
      <h2>読み込めなかった行（{items.length}）</h2>
      <p className="hint">カード名を直して「追加」を押すと、メインデッキに追加します。</p>
      <ul>
        {items.map((u) => (
          <li key={u.lineNo}>
            <span className="line-no">{u.lineNo}行目</span>
            <input
              className="text-input"
              defaultValue={u.raw.trim()}
              onChange={(e) => setInputs((s) => ({ ...s, [u.lineNo]: e.target.value }))}
            />
            <button type="button" onClick={() => fix(u)}>
              追加
            </button>
            <button type="button" className="ghost" onClick={() => remove(u.lineNo)}>
              無視
            </button>
            <span className="hint">{msg[u.lineNo] ?? u.reason}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
