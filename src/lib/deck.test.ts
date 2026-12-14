import { describe, expect, it } from 'vitest'
import { exportDeck } from './exportDeck'
import { planGroupMove } from './grouping'
import { computeStats, countPips } from './stats'
import type { Board, CachedCard, DeckCardView } from './types'

let nextId = 1
function card(name: string, o: Partial<CachedCard> = {}, board: Board = 'main', tags?: string[]): DeckCardView {
  const c: CachedCard = {
    oracleId: name,
    scryfallId: name,
    name,
    frontName: name,
    jaChecked: true,
    manaCost: '',
    cmc: 0,
    typeLine: 'Artifact',
    colors: [],
    colorIdentity: [],
    rarity: 'common',
    set: 'x',
    collectorNumber: '1',
    names: [name.toLowerCase()],
    fetchedAt: 0,
    ...o,
  }
  return { id: nextId++, deckId: 'd', oracleId: name, qty: 1, board, order: 0, tags, card: c }
}

describe('planGroupMove', () => {
  it('タグ分けでは主タグを付け替える', () => {
    expect(planGroupMove({ tags: ['ランプ', 'GC'], board: 'main' }, 'tag:ランプ', 'tag:ドロー', 'tag')).toEqual({
      board: 'main',
      tags: ['ドロー', 'GC'],
    })
    expect(planGroupMove({ tags: [], board: 'main' }, 'notag', 'tag:除去', 'tag')).toEqual({
      board: 'main',
      tags: ['除去'],
    })
    expect(planGroupMove({ tags: ['a', 'b'], board: 'main' }, 'tag:a', 'notag', 'tag')).toEqual({
      board: 'main',
      tags: [],
    })
  })

  it('タイプ分けでは区分の出し入れだけができる', () => {
    expect(planGroupMove({ board: 'main' }, 'Creature', 'Land', 'type')).toBeNull()
    expect(planGroupMove({ board: 'main' }, 'Creature', '__maybe', 'type')).toEqual({ board: 'maybe' })
    expect(planGroupMove({ board: 'side' }, '__side', 'Creature', 'type')).toEqual({ board: 'main' })
    expect(planGroupMove({ board: 'main' }, 'Creature', 'Creature', 'type')).toBeNull()
  })
})

describe('集計', () => {
  it('色シンボルは混成を両方に数える', () => {
    expect(countPips('{2}{W}{W}{U/B}')).toEqual({ W: 2, U: 1, B: 1 })
    expect(countPips('{1}{G} // {3}{R}')).toEqual({ G: 1 })
  })

  it('マナカーブ・土地枚数・固有色チェック', () => {
    const views = [
      card('Cmd', { cmc: 4, colorIdentity: ['U', 'B'], typeLine: 'Legendary Creature' }, 'commander'),
      card('Island', { typeLine: 'Basic Land — Island' }),
      card('Sol Ring', { cmc: 1, manaCost: '{1}' }),
      card('Bolt', { cmc: 1, manaCost: '{R}', colorIdentity: ['R'], typeLine: 'Instant' }),
      card('Big', { cmc: 9, manaCost: '{7}{U}{U}', colorIdentity: ['U'], typeLine: 'Sorcery' }),
      card('Side', { colorIdentity: ['G'] }, 'side'),
    ]
    views[1].qty = 30
    const s = computeStats(views)
    expect(s.total).toBe(34)
    expect(s.lands).toBe(30)
    expect(s.curve).toEqual([0, 2, 0, 0, 1, 0, 0, 1])
    expect(s.identity).toEqual(['U', 'B'])
    expect(s.outside.map((v) => v.card.name)).toEqual(['Bolt', 'Side'])
    expect(s.pips.U).toBe(2)
  })
})

describe('書き出し', () => {
  const views = [
    card('Kenrith', {}, 'commander'),
    card('Sol Ring', { jaName: '太陽の指輪' }, 'main', ['ランプ', 'GC']),
    card('Duress', {}, 'side'),
  ]
  it('Magic Online形式は統率者を最後に', () => {
    expect(exportDeck(views, 'mtgo')).toBe('1 Sol Ring\n\n1 Kenrith\n')
  })
  it('Moxfield形式は見出しとタグ付き', () => {
    expect(exportDeck(views, 'moxfield')).toBe(
      'Commander\n1 Kenrith\n\nDeck\n1 Sol Ring #ランプ #GC\n\nSideboard\n1 Duress\n',
    )
  })
  it('日本語名形式', () => {
    expect(exportDeck(views, 'ja')).toBe('統率者\n1 Kenrith\n\nデッキ\n1 太陽の指輪\n')
  })
})
