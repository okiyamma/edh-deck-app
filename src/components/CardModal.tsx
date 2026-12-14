import { useEffect, useState } from 'react'
import { db } from '../lib/db'
import { displayName, type NameLang } from '../lib/grouping'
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
  onClose,
}: {
  view: DeckCardView
  lang: NameLang
  onClose: () => void
}) {
  const [back, setBack] = useState(false)
  const c = view.card
  const front = view.imageLarge ?? c.imageLarge ?? view.image ?? c.image
  const img = back && c.backImage ? c.backImage : front

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function setBoard(board: Board) {
    if (view.id === undefined) return
    await db.deckCards.update(view.id, { board })
    await db.decks.update(view.deckId, { updatedAt: Date.now() })
    onClose()
  }

  async function setQty(qty: number) {
    if (view.id === undefined) return
    if (qty <= 0) {
      if (!window.confirm('このカードをデッキから外しますか？')) return
      await db.deckCards.delete(view.id)
      onClose()
    } else {
      await db.deckCards.update(view.id, { qty })
    }
    await db.decks.update(view.deckId, { updatedAt: Date.now() })
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        {img && <img className="modal-img" src={img} alt={c.name} />}
        <div className="modal-info">
          <h2>{displayName(c, lang)}</h2>
          {lang === 'ja' && c.jaName && <p className="sub">{c.name}</p>}
          <p>
            <ManaCost cost={c.manaCost} /> <span className="type">{c.typeLine}</span>
          </p>
          {c.backImage && (
            <button type="button" onClick={() => setBack((b) => !b)}>
              {back ? '表面を見る' : '裏面を見る'}
            </button>
          )}
          <div className="row">
            <span>枚数</span>
            <button type="button" onClick={() => setQty(view.qty - 1)}>
              −
            </button>
            <b>{view.qty}</b>
            <button type="button" onClick={() => setQty(view.qty + 1)}>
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
          <p>
            <a href={`https://scryfall.com/card/${c.set}/${c.collectorNumber}`} target="_blank" rel="noreferrer">
              Scryfallで見る
            </a>
          </p>
        </div>
      </div>
    </div>
  )
}
