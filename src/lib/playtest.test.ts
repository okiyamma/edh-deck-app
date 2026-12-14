import { describe, expect, it } from 'vitest'
import {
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
