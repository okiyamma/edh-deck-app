import { commanderIdentity, outsideIdentity, primaryType } from './grouping'
import type { DeckCardView } from './types'

export const CURVE_LABELS = ['0', '1', '2', '3', '4', '5', '6', '7+']
export const PIP_COLORS = ['W', 'U', 'B', 'R', 'G', 'C'] as const

export interface DeckStats {
  /** 統率者＋メインの枚数 */
  total: number
  lands: number
  nonlands: number
  /** 土地以外の平均マナ総量 */
  avgCmc: number
  /** 土地以外のマナ総量ごとの枚数（0〜7以上） */
  curve: number[]
  /** カードタイプごとの枚数（主タイプで数える） */
  types: { type: string; count: number }[]
  /** マナコスト中の色シンボルの数（混成は両方に数える） */
  pips: Record<(typeof PIP_COLORS)[number], number>
  identity?: string[]
  /** 固有色から外れるカード */
  outside: DeckCardView[]
}

/** マナコスト（表面のみ）の色シンボルを数える */
export function countPips(cost: string): Partial<Record<(typeof PIP_COLORS)[number], number>> {
  const out: Partial<Record<(typeof PIP_COLORS)[number], number>> = {}
  const front = cost.split(' // ')[0]
  for (const m of front.matchAll(/\{([^}]+)\}/g)) {
    for (const s of new Set(m[1].split('/'))) {
      if ((PIP_COLORS as readonly string[]).includes(s)) {
        const k = s as (typeof PIP_COLORS)[number]
        out[k] = (out[k] ?? 0) + 1
      }
    }
  }
  return out
}

export function computeStats(views: DeckCardView[]): DeckStats {
  const deck = views.filter((v) => v.board === 'main' || v.board === 'commander')
  const curve = CURVE_LABELS.map(() => 0)
  const types = new Map<string, number>()
  const pips = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
  let total = 0
  let lands = 0
  let cmcSum = 0
  for (const v of deck) {
    total += v.qty
    const t = primaryType(v.card)
    types.set(t, (types.get(t) ?? 0) + v.qty)
    if (t === 'Land') {
      lands += v.qty
      continue
    }
    cmcSum += v.card.cmc * v.qty
    curve[Math.min(Math.floor(v.card.cmc), 7)] += v.qty
    for (const [k, n] of Object.entries(countPips(v.card.manaCost))) pips[k as keyof typeof pips] += n * v.qty
  }
  const nonlands = total - lands
  const identity = commanderIdentity(views)
  return {
    total,
    lands,
    nonlands,
    avgCmc: nonlands ? cmcSum / nonlands : 0,
    curve,
    types: [...types.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    pips,
    identity,
    outside: views.filter((v) => v.board !== 'commander' && outsideIdentity(v.card, identity)),
  }
}
