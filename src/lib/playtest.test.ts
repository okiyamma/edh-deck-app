import { describe, expect, it } from 'vitest'
import {
  addToken,
  adjustMana,
  adjustToken,
  manaTotal,
  moveToken,
  spendMana,
  bottomCount,
  commanderTax,
  defsFromDeck,
  keep,
  laneOf,
  move,
  moveRandom,
  mulligan,
  newGame,
  nextTurn,
  toggleTap,
  zoneOf,
  type GameState,
} from './playtest'
import type { Board, CachedCard, DeckCardView } from './types'

function view(name: string, board: Board = 'main', qty = 1): DeckCardView {
  const c: CachedCard = {
    oracleId: name,
    scryfallId: name,
    name,
    frontName: name,
    jaChecked: true,
    manaCost: '',
    cmc: 0,
    typeLine: name.startsWith('Land') ? 'Basic Land' : 'Artifact',
    colors: [],
    colorIdentity: [],
    rarity: 'common',
    set: 'x',
    collectorNumber: '1',
    names: [name.toLowerCase()],
    fetchedAt: 0,
  }
  return { id: 1, deckId: 'd', oracleId: name, qty, board, order: 0, card: c }
}

function deck(): DeckCardView[] {
  const v = [view('Cmd', 'commander'), view('Land', 'main', 40), view('Side', 'side')]
  for (let i = 0; i < 59; i++) v.push(view(`Card${i}`))
  return v
}

const rng = () => 0.42

function start(free = true): GameState {
  const { defs, qty } = defsFromDeck(deck())
  return newGame(defs, qty, free, rng)
}

describe('初手の並び', () => {
  it('土地、両面土地、その他をマナ総量順', () => {
    const mk = (name: string, typeLine: string, cmc: number) => {
      const v = view(name)
      v.card.typeLine = typeLine
      v.card.cmc = cmc
      return v
    }
    const views = [
      mk('Big', 'Creature', 5),
      mk('Mdfc', 'Sorcery // Land', 3),
      mk('Small', 'Artifact', 1),
      mk('Land', 'Basic Land', 0),
    ]
    const { defs } = defsFromDeck(views)
    const s = newGame(defs, [1, 1, 1, 1], true, rng)
    expect(s.zones.hand.map((iid) => defs[s.cards[iid].def].card.name)).toEqual(['Land', 'Mdfc', 'Small', 'Big'])
  })
})

describe('仮回し', () => {
  it('統率者は統率領域、サイドは入れず、7枚引く', () => {
    const s = start()
    expect(s.zones.command).toHaveLength(1)
    expect(s.zones.hand).toHaveLength(7)
    expect(s.zones.library).toHaveLength(99 - 7)
    expect(s.life).toBe(40)
    expect(s.phase).toBe('mulligan')
  })

  it('無料マリガンありなら1回目は下に置かずに始まる', () => {
    let s = mulligan(start(true), rng)
    expect(s.zones.hand).toHaveLength(7)
    expect(s.zones.library).toHaveLength(92)
    expect(bottomCount(s)).toBe(0)
    s = keep(s)
    expect(s.phase).toBe('play')
    expect(s.turn).toBe(1)
  })

  it('マリガン2回（無料なし）なら2枚を下に置いてから始まる', () => {
    let s = mulligan(mulligan(start(false), rng), rng)
    s = keep(s)
    expect(s.phase).toBe('bottom')
    expect(s.bottomNeeded).toBe(2)
    const [a, b] = s.zones.hand
    s = move(s, a, 'library', 'bottom')
    expect(s.phase).toBe('bottom')
    s = move(s, b, 'library', 'bottom')
    expect(s.phase).toBe('play')
    expect(s.zones.hand).toHaveLength(5)
    expect(s.zones.library.slice(-2)).toEqual([a, b])
  })

  it('統率領域から戦場に出すと統率者税が増え、戦場を離れるとタップが戻る', () => {
    let s = keep(start())
    const cmd = s.zones.command[0]
    s = move(s, cmd, 'battlefield')
    expect(commanderTax(s, cmd)).toBe(2)
    s = toggleTap(s, cmd)
    expect(s.cards[cmd].tapped).toBe(true)
    s = move(s, cmd, 'command')
    expect(s.cards[cmd].tapped).toBe(false)
    s = move(s, cmd, 'battlefield')
    expect(commanderTax(s, cmd)).toBe(4)
  })

  it('戦場の段は手で移せ、戦場を離れると元に戻る', () => {
    let s = keep(start())
    const c = s.zones.hand.find((iid) => laneOf(s, iid) === 'other')!
    s = move(s, c, 'battlefield', 'top', 'creature')
    expect(laneOf(s, c)).toBe('creature')
    s = move(s, c, 'battlefield', 'top', 'land')
    expect(laneOf(s, c)).toBe('land')
    expect(s.zones.battlefield.filter((x) => x === c)).toHaveLength(1)
    s = move(move(s, c, 'hand'), c, 'battlefield')
    expect(laneOf(s, c)).toBe('other')
  })

  it('上から見たカードの残りをまとめて下へ', () => {
    let s = keep(start())
    const top3 = s.zones.library.slice(0, 3)
    s = moveRandom(s, top3, 'library', 'bottom', rng)
    expect(s.zones.library).toHaveLength(92)
    expect(new Set(s.zones.library.slice(-3))).toEqual(new Set(top3))
    expect(s.zones.library.slice(0, 3).some((x) => top3.includes(x))).toBe(false)
  })

  it('次のターンで全アンタップして1枚引く', () => {
    let s = keep(start())
    const c = s.zones.hand[0]
    s = toggleTap(move(s, c, 'battlefield'), c)
    s = nextTurn(s)
    expect(s.turn).toBe(2)
    expect(s.cards[c].tapped).toBe(false)
    expect(s.zones.hand).toHaveLength(7)
  })

  it('ライブラリーの上に置くと次に引ける', () => {
    let s = keep(start())
    const c = s.zones.hand[0]
    s = move(s, c, 'library', 'top')
    expect(s.zones.library[0]).toBe(c)
    s = nextTurn(s)
    expect(zoneOf(s, c)).toBe('hand')
  })
})

describe('トークン', () => {
  it('同じ段の同じ種類はまとめて数え、0で消える', () => {
    let s = keep(start())
    s = addToken(addToken(s, 'treasure'), 'treasure')
    s = addToken(s, '1/1')
    expect(s.tokens).toHaveLength(2)
    const t = s.tokens!.find((x) => x.kind === 'treasure')!
    expect(t).toMatchObject({ count: 2, lane: 'other' })
    expect(s.tokens!.find((x) => x.kind === '1/1')!.lane).toBe('creature')
    s = adjustToken(adjustToken(s, t.id, -1), t.id, -1)
    expect(s.tokens!.some((x) => x.kind === 'treasure')).toBe(false)
  })

  it('段を移すと移した先の同じ種類とまとまる', () => {
    let s = keep(start())
    s = addToken(addToken(s, '2/2'), '2/2', 'other')
    const a = s.tokens!.find((x) => x.lane === 'creature')!
    s = moveToken(s, a.id, 'other')
    expect(s.tokens).toEqual([expect.objectContaining({ kind: '2/2', lane: 'other', count: 2 })])
  })

  it('古い保存データ（tokens なし）でも出せる', () => {
    const { tokens: _t, ...old } = keep(start())
    expect(addToken(old, 'treasure').tokens).toHaveLength(1)
  })
})

describe('浮きマナ', () => {
  it('色ごとに数え、合計を出し、外側の−は無色から減らす', () => {
    let s = keep(start())
    s = adjustMana(adjustMana(adjustMana(s, 'C', 1), 'G', 1), 'G', 1)
    expect(manaTotal(s.mana)).toBe(3)
    s = spendMana(s)
    expect(s.mana).toMatchObject({ C: 0, G: 2 })
    s = spendMana(s)
    expect(s.mana!.G).toBe(1)
    expect(adjustMana(s, 'W', -1)).toBe(s)
  })

  it('次のターンで0に戻る', () => {
    let s = keep(start())
    s = adjustMana(s, 'R', 2)
    expect(manaTotal(nextTurn(s).mana)).toBe(0)
  })
})
