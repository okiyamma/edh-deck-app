import { useEffect, useState } from 'react'
import { removeDeckCard, setAlias, updateDeckCard } from '../lib/deckEdit'
import { displayName, outsideIdentity, type NameLang } from '../lib/grouping'
import type { Board, DeckCardView } from '../lib/types'
import { ManaCost } from './ManaCost'

const BOARD_LABELS: Record<Board, string> = {
  commander: '統率者',
  main: 'メイン',
  side: 'サイド',
  maybe: '検討中',
}

export function CardModal({
  view,
  lang,
  allTags,
  identity,
  onClose,
}: {
  view: DeckCardView
  lang: NameLang
  /** このデッキで使っているタグ（入力候補） */
  allTags: string[]
  identity?: string[]
  onClose: () => void
}) {
  const [back, setBack] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const c = view.card
  const front = view.imageLarge ?? c.imageLarge ?? view.image ?? c.image
  const img = back && c.backImage ? c.backImage : front
  const tags = view.tags ?? []

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function setBoard(board: Board) {
    await updateDeckCard(view, { board })
    onClose()
  }

  async function setQty(qty: number) {
    if (qty <= 0) return remove()
    await updateDeckCard(view, { qty })
  }

  async function remove() {
    if (!window.confirm('このカードをデッキから外しますか？')) return
    await removeDeckCard(view)
    onClose()
  }

  async function addTag() {
    const t = tagInput.trim().replace(/^#/, '')
    setTagInput('')
    if (t && !tags.includes(t)) await updateDeckCard(view, { tags: [...tags, t] })
  }

  const warn = view.board !== 'commander' && outsideIdentity(c, identity)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        {img && <img className="modal-img" src={img} alt={c.name} />}
        <div className="modal-info">
          <h2>{displayName(c, lang)}</h2>
          {displayName(c, lang) !== c.name && (
            <p className="sub">
              {lang === 'alias' && c.alias && c.jaName ? `${c.jaName} / ` : ''}
              {c.name}
            </p>
          )}
          <p>
            <ManaCost cost={c.manaCost} /> <span className="type">{c.typeLine}</span>
          </p>
          {warn && <p className="warn-box">統率者の固有色から外れています。</p>}
          {c.backImage && (
            <button type="button" onClick={() => setBack((b) => !b)}>
              {back ? '表面を見る' : '裏面を見る'}
            </button>
          )}
          <div className="row">
            <span>枚数</span>
            <button type="button" onClick={() => setQty(view.qty - 1)} aria-label="1枚減らす">
              −
            </button>
            <b>{view.qty}</b>
            <button type="button" onClick={() => setQty(view.qty + 1)} aria-label="1枚増やす">
              ＋
            </button>
          </div>
          <div className="row wrap">
            <span>区分</span>
            {(Object.keys(BOARD_LABELS) as Board[]).map((b) => (
              <button
                key={b}
                type="button"
                className={view.board === b ? 'primary' : ''}
                onClick={() => setBoard(b)}
              >
                {BOARD_LABELS[b]}
              </button>
            ))}
          </div>

          <div className="field">
            <span>タグ</span>
            <div className="tag-chips">
              {tags.map((t, i) => (
                <span key={t} className={`tag-chip ${i === 0 ? 'primary-tag' : ''}`}>
                  {i === 0 ? (
                    <span title="主タグ（タグでグループ分けしたときの列）">#{t}</span>
                  ) : (
                    <button
                      type="button"
                      className="ghost tag-main"
                      title="主タグにする"
                      onClick={() => updateDeckCard(view, { tags: [t, ...tags.filter((x) => x !== t)] })}
                    >
                      #{t}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ghost tag-del"
                    aria-label={`${t} を外す`}
                    onClick={() => updateDeckCard(view, { tags: tags.filter((x) => x !== t) })}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="row">
              <input
                className="text-input"
                list="deck-tags"
                placeholder="タグを追加（例: ランプ）"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) addTag()
                }}
              />
              <button type="button" onClick={addTag} disabled={!tagInput.trim()}>
                追加
              </button>
              <datalist id="deck-tags">
                {allTags
                  .filter((t) => !tags.includes(t))
                  .map((t) => (
                    <option key={t} value={t} />
                  ))}
              </datalist>
            </div>
            {tags.length > 1 && <p className="hint">先頭が主タグです。他のタグを押すと主タグにできます。</p>}
          </div>

          <div className="field">
            <span>通称（全デッキ共通）</span>
            <input
              className="text-input"
              placeholder={c.jaName ?? c.name}
              defaultValue={c.alias ?? ''}
              key={c.alias ?? ''}
              onBlur={(e) => setAlias(c.oracleId, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) (e.target as HTMLInputElement).blur()
              }}
            />
          </div>

          <p className="row wrap">
            <a href={`https://scryfall.com/card/${c.set}/${c.collectorNumber}`} target="_blank" rel="noreferrer">
              Scryfallで見る
            </a>
            <button type="button" className="danger" onClick={remove}>
              デッキから外す
            </button>
          </p>
        </div>
      </div>
    </div>
  )
}
