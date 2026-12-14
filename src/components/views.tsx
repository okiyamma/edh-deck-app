import { bandColor, displayName, outsideIdentity, type Group, type NameLang } from '../lib/grouping'
import type { DeckCardView } from '../lib/types'
import { ManaCost } from './ManaCost'

export interface ViewProps {
  groups: Group[]
  lang: NameLang
  onHover: (v: DeckCardView | null) => void
  onSelect: (v: DeckCardView) => void
  /** 統率者の固有色（外れるカードに警告を出す） */
  identity?: string[]
  /** タグでグループ分けしているとき、主タグ以外のタグを印で示す */
  showSubTags?: boolean
}

export interface FaceProps {
  v: DeckCardView
  lang: NameLang
  identity?: string[]
  showSubTags?: boolean
}

function IdentityWarn({ v, identity }: { v: DeckCardView; identity?: string[] }) {
  if (v.board === 'commander' || !outsideIdentity(v.card, identity)) return null
  return (
    <span className="id-warn" title="統率者の固有色から外れています">
      ！
    </span>
  )
}

function SubTags({ v, show }: { v: DeckCardView; show?: boolean }) {
  const rest = show ? (v.tags ?? []).slice(1) : []
  if (!rest.length) return null
  return <span className="sub-tags">{rest.map((t) => `#${t}`).join(' ')}</span>
}

/** 画像の上に重ねる名前（日本語名・通称のとき） */
function overlayName(v: DeckCardView, lang: NameLang): string | undefined {
  if (lang === 'en') return undefined
  if (lang === 'alias' && v.card.alias) return v.card.alias
  return v.card.jaName ? displayName(v.card, 'ja', true) : undefined
}

function imageOf(v: DeckCardView): string | undefined {
  return v.image ?? v.card.image
}

export function GroupHeader({ g }: { g: Group }) {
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
export function PileCardFace({ v, lang, identity, showSubTags }: FaceProps) {
  const overlay = overlayName(v, lang)
  return (
    <div className="pile-face">
      {imageOf(v) ? (
        <img src={imageOf(v)} alt={displayName(v.card, lang)} loading="lazy" draggable={false} />
      ) : (
        <div className="noimg" style={{ background: bandColor(v.card) }}>
          {displayName(v.card, lang)}
        </div>
      )}
      {overlay && <span className="pile-ja">{overlay}</span>}
      {v.qty > 1 && <span className="qty">×{v.qty}</span>}
      <IdentityWarn v={v} identity={identity} />
      {showSubTags && (v.tags?.length ?? 0) > 1 && (
        <span className="pile-subtag" title={v.tags!.slice(1).join('、')}>
          +{v.tags!.length - 1}
        </span>
      )}
    </div>
  )
}

export function TextPileFace({ v, lang, identity, showSubTags }: FaceProps) {
  return (
    <div className="tpile-card" style={{ background: bandColor(v.card) }}>
      <span className="tpile-name">
        <IdentityWarn v={v} identity={identity} />
        {v.qty > 1 && <b>{v.qty} </b>}
        {displayName(v.card, lang, true)}
        <SubTags v={v} show={showSubTags} />
      </span>
      <ManaCost cost={v.card.manaCost.split(' // ')[0]} />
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
                <IdentityWarn v={v} identity={p.identity} />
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
                    <IdentityWarn v={v} identity={p.identity} />
                    {displayName(v.card, p.lang)}
                    {p.lang !== 'en' && displayName(v.card, p.lang) !== v.card.name && (
                      <span className="sub">{v.card.name}</span>
                    )}
                  </td>
                  <td className="c-cost">
                    <ManaCost cost={v.card.manaCost} />
                  </td>
                  <td className="c-type">{v.card.typeLine}</td>
                  <td className="c-tags">{(v.tags ?? []).map((t) => `#${t}`).join(' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  )
}
