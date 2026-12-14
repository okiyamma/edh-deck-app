import type { CachedCard, DeckCardView } from './types'

/** 仮回しのゾーン */
export type Zone = 'library' | 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'command'

export const ZONE_LABELS: Record<Zone, string> = {
  library: 'ライブラリー',
  hand: '手札',
  battlefield: '戦場',
  graveyard: '墓地',
  exile: '追放',
  command: '統率領域',
}

/** 仮回しで使うカードの情報（開始時点のデッキの複製。元のデッキは変更しない） */
export interface PlayDef {
  card: CachedCard
  image?: string
  imageLarge?: string
  commander: boolean
}

export interface PlayCard {
  iid: string
  def: number
  tapped: boolean
  /** 裏面を表にしているか（両面カード） */
  flipped: boolean
  /** +1/+1 などのカウンター（種類は区別しない） */
  counters: number
  /** 戦場で置く段を手で決めたとき（無ければタイプで決める） */
  lane?: BattlefieldLane
}

export type Phase = 'mulligan' | 'bottom' | 'play'

export interface GameState {
  defs: PlayDef[]
  cards: Record<string, PlayCard>
  /** 各ゾーンのカード。ライブラリーは先頭が一番上 */
  zones: Record<Zone, string[]>
  life: number
  /** 0 は初手を決めている間 */
  turn: number
  phase: Phase
  /** これまでのマリガン回数 */
  mulligans: number
  /** キープ後にライブラリーの下へ置く残り枚数 */
  bottomNeeded: number
  /** 最初のマリガンを無料にするか（多人数戦の慣習） */
  freeMulligan: boolean
  /** 統率者ごとの、統率領域から唱えた回数（統率者税 = 2 × 回数） */
  casts: Record<string, number>
}

export type Rng = () => number

const ZONES: Zone[] = ['library', 'hand', 'battlefield', 'graveyard', 'exile', 'command']

export function shuffle<T>(list: T[], rng: Rng = Math.random): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** デッキのカードから仮回しの定義を作る（メインと統率者だけ。サイド・検討中は入れない） */
export function defsFromDeck(views: DeckCardView[]): { defs: PlayDef[]; qty: number[] } {
  const defs: PlayDef[] = []
  const qty: number[] = []
  for (const v of views) {
    if (v.board !== 'main' && v.board !== 'commander') continue
    defs.push({
      card: v.card,
      image: v.image ?? v.card.image,
      imageLarge: v.imageLarge ?? v.card.imageLarge,
      commander: v.board === 'commander',
    })
    qty.push(v.qty)
  }
  return { defs, qty }
}

/** 新しいゲームを始める（統率者は統率領域へ、残りをシャッフルして7枚引く） */
export function newGame(defs: PlayDef[], qty: number[], freeMulligan: boolean, rng: Rng = Math.random): GameState {
  const cards: Record<string, PlayCard> = {}
  const zones: Record<Zone, string[]> = { library: [], hand: [], battlefield: [], graveyard: [], exile: [], command: [] }
  let n = 0
  defs.forEach((d, i) => {
    for (let k = 0; k < (qty[i] ?? 1); k++) {
      const iid = `c${n++}`
      cards[iid] = { iid, def: i, tapped: false, flipped: false, counters: 0 }
      zones[d.commander ? 'command' : 'library'].push(iid)
    }
  })
  zones.library = shuffle(zones.library, rng)
  const s: GameState = {
    defs,
    cards,
    zones,
    life: 40,
    turn: 0,
    phase: 'mulligan',
    mulligans: 0,
    bottomNeeded: 0,
    freeMulligan,
    casts: {},
  }
  return sortOpeningHand(draw(s, 7))
}

export function zoneOf(s: GameState, iid: string): Zone | undefined {
  return ZONES.find((z) => s.zones[z].includes(iid))
}

function faces(d: PlayDef): string[] {
  return d.card.typeLine.split('//').map((t) => t.trim())
}

/** 初手の並び: 土地、両面土地（裏面が土地）、その他をマナ総量順 */
export function openingRank(d: PlayDef): [number, number] {
  const f = faces(d)
  if (f[0].includes('Land')) return [0, 0]
  if (f.slice(1).some((t) => t.includes('Land'))) return [1, d.card.cmc]
  return [2, d.card.cmc]
}

function sortOpeningHand(s: GameState): GameState {
  const key = (iid: string) => {
    const d = s.defs[s.cards[iid].def]
    return { r: openingRank(d), name: d.card.name }
  }
  const hand = [...s.zones.hand].sort((a, b) => {
    const x = key(a)
    const y = key(b)
    return x.r[0] - y.r[0] || x.r[1] - y.r[1] || x.name.localeCompare(y.name)
  })
  return { ...s, zones: { ...s.zones, hand } }
}

/** インスタント・ソーサリー（表面）。手札からタップすると墓地へ送る */
export function isSpell(d: PlayDef): boolean {
  const f = faces(d)[0]
  return f.includes('Instant') || f.includes('Sorcery')
}

export function draw(s: GameState, n = 1): GameState {
  const taken = s.zones.library.slice(0, n)
  return {
    ...s,
    zones: { ...s.zones, library: s.zones.library.slice(taken.length), hand: [...s.zones.hand, ...taken] },
  }
}

/** ライブラリーの上から n 枚を墓地へ */
export function mill(s: GameState, n = 1): GameState {
  const taken = s.zones.library.slice(0, n)
  return {
    ...s,
    zones: { ...s.zones, library: s.zones.library.slice(taken.length), graveyard: [...s.zones.graveyard, ...taken] },
  }
}

export function shuffleLibrary(s: GameState, rng: Rng = Math.random): GameState {
  return { ...s, zones: { ...s.zones, library: shuffle(s.zones.library, rng) } }
}

/** ロンドン・マリガン: 手札をライブラリーに戻してシャッフルし、7枚引き直す */
export function mulligan(s: GameState, rng: Rng = Math.random): GameState {
  if (s.phase !== 'mulligan') return s
  const library = shuffle([...s.zones.library, ...s.zones.hand], rng)
  return sortOpeningHand(draw({ ...s, mulligans: s.mulligans + 1, zones: { ...s.zones, library, hand: [] } }, 7))
}

/** マリガンで下に置く枚数（最初の1回を無料にする設定を反映） */
export function bottomCount(s: Pick<GameState, 'mulligans' | 'freeMulligan'>): number {
  return Math.max(0, s.mulligans - (s.freeMulligan ? 1 : 0))
}

export function keep(s: GameState): GameState {
  if (s.phase !== 'mulligan') return s
  const need = Math.min(bottomCount(s), s.zones.hand.length)
  return need > 0 ? { ...s, phase: 'bottom', bottomNeeded: need } : { ...s, phase: 'play', turn: 1 }
}

/**
 * カードを別のゾーンへ動かす。戦場を離れたらタップ・カウンター・裏返しを戻す。
 * 統率領域から戦場に出したら、唱えた回数（統率者税）を1増やす。
 */
export function move(
  s: GameState,
  iid: string,
  to: Zone,
  pos: 'top' | 'bottom' = 'top',
  lane?: BattlefieldLane,
): GameState {
  const from = zoneOf(s, iid)
  if (!from) return s
  // 戦場の中で段だけ移す
  if (from === 'battlefield' && to === 'battlefield') return setLane(s, iid, lane)
  const zones = { ...s.zones, [from]: s.zones[from].filter((x) => x !== iid) }
  // ライブラリーは先頭が上。他のゾーンは末尾に足す（墓地・追放は末尾が一番上）
  zones[to] = to === 'library' && pos === 'top' ? [iid, ...zones[to]] : [...zones[to], iid]
  let cards = s.cards
  if (from === 'battlefield' && to !== 'battlefield') {
    cards = { ...cards, [iid]: { ...cards[iid], tapped: false, counters: 0, flipped: false, lane: undefined } }
  }
  if (to === 'battlefield') cards = { ...cards, [iid]: { ...cards[iid], lane } }
  let casts = s.casts
  if (from === 'command' && to === 'battlefield') casts = { ...casts, [iid]: (casts[iid] ?? 0) + 1 }
  let next: GameState = { ...s, zones, cards, casts }
  if (s.phase === 'bottom' && from === 'hand' && to === 'library' && pos === 'bottom') {
    const left = s.bottomNeeded - 1
    next = left > 0 ? { ...next, bottomNeeded: left } : { ...next, bottomNeeded: 0, phase: 'play', turn: 1 }
  }
  return next
}

/** 複数のカードを、ランダムな順番でまとめて動かす（占術で残りを下へ、など） */
export function moveRandom(
  s: GameState,
  ids: string[],
  to: Zone,
  pos: 'top' | 'bottom' = 'top',
  rng: Rng = Math.random,
): GameState {
  return shuffle(ids, rng).reduce((g, iid) => move(g, iid, to, pos), s)
}

function updateCard(s: GameState, iid: string, patch: Partial<PlayCard>): GameState {
  if (!s.cards[iid]) return s
  return { ...s, cards: { ...s.cards, [iid]: { ...s.cards[iid], ...patch } } }
}

/** 戦場で置く段を変える（undefined ならタイプで決める） */
export function setLane(s: GameState, iid: string, lane: BattlefieldLane | undefined): GameState {
  return updateCard(s, iid, { lane })
}

export function toggleTap(s: GameState, iid: string): GameState {
  return updateCard(s, iid, { tapped: !s.cards[iid]?.tapped })
}

export function flip(s: GameState, iid: string): GameState {
  return updateCard(s, iid, { flipped: !s.cards[iid]?.flipped })
}

export function addCounter(s: GameState, iid: string, delta: number): GameState {
  return updateCard(s, iid, { counters: Math.max(0, (s.cards[iid]?.counters ?? 0) + delta) })
}

export function untapAll(s: GameState): GameState {
  const cards = { ...s.cards }
  for (const iid of s.zones.battlefield) if (cards[iid].tapped) cards[iid] = { ...cards[iid], tapped: false }
  return { ...s, cards }
}

/** 次のターン: 全アンタップしてから1枚引く */
export function nextTurn(s: GameState): GameState {
  if (s.phase !== 'play') return s
  return draw(untapAll({ ...s, turn: s.turn + 1 }), 1)
}

export function setLife(s: GameState, life: number): GameState {
  return { ...s, life }
}

export function adjustCasts(s: GameState, iid: string, delta: number): GameState {
  return { ...s, casts: { ...s.casts, [iid]: Math.max(0, (s.casts[iid] ?? 0) + delta) } }
}

export function commanderTax(s: GameState, iid: string): number {
  return 2 * (s.casts[iid] ?? 0)
}

/** 両面カードで裏面を表にしているときは裏面の画像 */
export function imageOf(s: GameState, c: PlayCard, large = false): string | undefined {
  const d = s.defs[c.def]
  if (c.flipped && d.card.backImage) return d.card.backImage
  return large ? (d.imageLarge ?? d.image) : (d.image ?? d.imageLarge)
}

export type BattlefieldLane = 'creature' | 'land' | 'other'

/** 戦場での置き場所。裏返している両面カードは裏面のタイプで決める */
export function laneOf(s: GameState, iid: string): BattlefieldLane {
  const c = s.cards[iid]
  if (c.lane) return c.lane
  const faces = s.defs[c.def].card.typeLine.split('//')
  const type = (c.flipped && faces[1]) || faces[0]
  if (type.includes('Creature')) return 'creature'
  if (type.includes('Land')) return 'land'
  return 'other'
}
