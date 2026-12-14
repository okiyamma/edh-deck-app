import { displayName, type NameLang } from '../lib/grouping'
import { computeStats, CURVE_LABELS, PIP_COLORS } from '../lib/stats'
import type { DeckCardView } from '../lib/types'

const TYPE_JA: Record<string, string> = {
  Creature: 'クリーチャー',
  Planeswalker: 'PW',
  Battle: 'バトル',
  Land: '土地',
  Instant: 'インスタント',
  Sorcery: 'ソーサリー',
  Artifact: 'アーティファクト',
  Enchantment: 'エンチャント',
  Other: 'その他',
}
const PIP_JA: Record<string, string> = { W: '白', U: '青', B: '黒', R: '赤', G: '緑', C: '無' }

/** デッキの集計（マナカーブ・土地枚数・タイプ・色シンボル・固有色チェック） */
export function StatsPanel({
  views,
  lang,
  onSelect,
}: {
  views: DeckCardView[]
  lang: NameLang
  onSelect: (v: DeckCardView) => void
}) {
  const s = computeStats(views)
  const maxCurve = Math.max(1, ...s.curve)
  const pipTotal = PIP_COLORS.reduce((a, k) => a + s.pips[k], 0)

  return (
    <section className="panel stats">
      <div className="stat-tiles">
        <div className="stat-tile">
          <span className="stat-label">合計</span>
          <b className={s.total === 100 ? '' : 'warn-text'}>{s.total}</b>
        </div>
        <div className="stat-tile">
          <span className="stat-label">土地</span>
          <b>{s.lands}</b>
        </div>
        <div className="stat-tile">
          <span className="stat-label">土地以外</span>
          <b>{s.nonlands}</b>
        </div>
        <div className="stat-tile">
          <span className="stat-label">平均マナ総量</span>
          <b>{s.avgCmc.toFixed(2)}</b>
        </div>
      </div>

      <div className="stat-blocks">
        <figure className="curve" aria-label="マナカーブ（土地以外）">
          <figcaption>マナカーブ（土地以外）</figcaption>
          <div className="curve-bars">
            {s.curve.map((n, i) => (
              <div key={i} className="curve-col" title={`マナ総量 ${CURVE_LABELS[i]}: ${n}枚`}>
                <span className="curve-n">{n || ''}</span>
                <div className="curve-bar" style={{ height: `${(n / maxCurve) * 100}%` }} />
                <span className="curve-x">{CURVE_LABELS[i]}</span>
              </div>
            ))}
          </div>
        </figure>

        <div className="stat-list">
          <h3>タイプ</h3>
          <ul>
            {s.types.map((t) => (
              <li key={t.type}>
                <span>{TYPE_JA[t.type] ?? t.type}</span>
                <b>{t.count}</b>
              </li>
            ))}
          </ul>
        </div>

        <div className="stat-list">
          <h3>色シンボル</h3>
          {pipTotal > 0 && (
            <div className="pip-bar" aria-hidden>
              {PIP_COLORS.filter((k) => s.pips[k]).map((k) => (
                <span key={k} className={`pip-seg ms-bg-${k.toLowerCase()}`} style={{ flex: s.pips[k] }} />
              ))}
            </div>
          )}
          <ul>
            {PIP_COLORS.filter((k) => s.pips[k]).map((k) => (
              <li key={k}>
                <span>
                  <span className={`ms ${k.toLowerCase()}`}>{k}</span> {PIP_JA[k]}
                </span>
                <b>
                  {s.pips[k]}（{Math.round((s.pips[k] / pipTotal) * 100)}%）
                </b>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {s.identity === undefined ? (
        <p className="hint">統率者を指定すると、固有色から外れるカードを確認できます。</p>
      ) : s.outside.length ? (
        <div className="id-check warn-box">
          <b>統率者の固有色から外れるカード（{s.outside.length}）</b>
          <ul>
            {s.outside.map((v) => (
              <li key={v.id}>
                <button type="button" className="link" onClick={() => onSelect(v)}>
                  {displayName(v.card, lang)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="hint ok-text">すべてのカードが統率者の固有色に収まっています。</p>
      )}
    </section>
  )
}
