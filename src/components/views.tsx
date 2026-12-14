import { bandColor, displayName, type Group, type NameLang } from '../lib/grouping'
import type { DeckCardView } from '../lib/types'
import { ManaCost } from './ManaCost'

export interface ViewProps {
  groups: Group[]
  lang: NameLang
  onHover: (v: DeckCardView | null) => void
  onSelect: (v: DeckCardView) => void
}

function imageOf(v: DeckCardView): string | undefined {
  return v.image ?? v.card.image
}

function GroupHeader({ g }: { g: Group }) {
  return (
    <h3 className="group-head">
      {g.label}
      <span className="group-count">{g.count}</span>
    </h3>
  )
}

export function cardHandlers(v: DeckCardView, p: ViewProps) {
  return {
    onMouseEnter: () => p.onHover(v),
    onMouseLeave: () => p.onHover(null),
    onClick: () => p.onSelect(v),
    role: 'button' as const,
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && p.onSelect(v),
  }
}

/** パイルの1枚分。帯の高さだけ場所を取り、画像は下にはみ出して次のカードに隠れる */
export function PileCardFace({ v, lang }: { v: DeckCardView; lang: NameLang }) {
  return (
    <div className="pile-face">
      {imageOf(v) ? (
        <img src={imageOf(v)} alt={displayName(v.card, lang)} loading="lazy" draggable={false} />
      ) : (
        <div className="noimg" style={{ background: bandColor(v.card) }}>
          {displayName(v.card, lang)}
        </div>
      )}
      {lang === 'ja' && v.card.jaName && <span className="pile-ja">{displayName(v.card, 'ja', true)}</span>}
      {v.qty > 1 && <span className="qty">×{v.qty}</span>}
    </div>
  )
}

export function TextPileFace({ v, lang }: { v: DeckCardView; lang: NameLang }) {
  return (
    <div className="tpile-card" style={{ background: bandColor(v.card) }}>
      <span className="tpile-name">
        {v.qty > 1 && <b>{v.qty} </b>}
        {displayName(v.card, lang, true)}
      </span>
      <ManaCost cost={v.card.manaCost.split(' // ')[0]} />
    </div>
  )
}

export function GroupHeaderStatic({ g }: { g: Group }) {
  return <GroupHeader g={g} />
}

/** 画像を重ね、名前の帯だけを見せる列表示 */
export function ImagePile(p: ViewProps) {
  return (
    <div className="columns">
      {p.groups.map((g) => (
        <section key={g.key} className="column">
          <GroupHeader g={g} />
          <div className="pile">
            {g.cards.map((v) => (
              <div key={v.id} className="pile-card" {...cardHandlers(v, p)}>
                <PileCardFace v={v} lang={p.lang} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/** 画像を使わず、名前の帯を重ねる軽量なパイル */
export function TextPile(p: ViewProps) {
  return (
    <div className="columns text">
      {p.groups.map((g) => (
        <section key={g.key} className="column">
          <GroupHeader g={g} />
          <div className="tpile">
            {g.cards.map((v) => (
              <div key={v.id} className="tpile-item" {...cardHandlers(v, p)}>
                <TextPileFace v={v} lang={p.lang} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function CardGrid(p: ViewProps) {
  return (
    <div className="grid-groups">
      {p.groups.map((g) => (
        <section key={g.key}>
          <GroupHeader g={g} />
          <div className="card-grid">
            {g.cards.map((v) => (
              <div key={v.id} className="grid-card" {...cardHandlers(v, p)}>
                {imageOf(v) ? (
                  <img src={imageOf(v)} alt={displayName(v.card, p.lang)} loading="lazy" />
                ) : (
                  <div className="noimg" style={{ background: bandColor(v.card) }}>
                    {displayName(v.card, p.lang)}
                  </div>
                )}
                {v.qty > 1 && <span className="qty">×{v.qty}</span>}
                <span className="grid-name">{displayName(v.card, p.lang, true)}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function ListTable(p: ViewProps) {
  return (
    <div className="list-groups">
      {p.groups.map((g) => (
        <section key={g.key}>
          <GroupHeader g={g} />
          <table className="card-table">
            <tbody>
              {g.cards.map((v) => (
                <tr key={v.id} {...cardHandlers(v, p)}>
                  <td className="c-qty">{v.qty}</td>
                  <td className="c-name">
                    {displayName(v.card, p.lang)}
                    {p.lang === 'ja' && v.card.jaName && <span className="sub">{v.card.name}</span>}
                  </td>
                  <td className="c-cost">
                    <ManaCost cost={v.card.manaCost} />
                  </td>
                  <td className="c-type">{v.card.typeLine}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  )
}
