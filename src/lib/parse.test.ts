import { describe, expect, it } from 'vitest'
import { parseDeckText } from './parse'

describe('parseDeckText', () => {
  it('Magic Online 形式: 空行の後の1枚を統率者として扱う', () => {
    const r = parseDeckText('1 Sol Ring\r\n1 Arcane Signet\r\n30 Island\r\n\r\n1 Atraxa, Praetors\' Voice\r\n')
    expect(r.errors).toEqual([])
    expect(r.entries.map((e) => [e.qty, e.name, e.board])).toEqual([
      [1, 'Sol Ring', 'main'],
      [1, 'Arcane Signet', 'main'],
      [30, 'Island', 'main'],
      [1, "Atraxa, Praetors' Voice", 'commander'],
    ])
  })

  it('Magic Online 形式: 共闘の2枚も統率者', () => {
    const r = parseDeckText('1 Sol Ring\n\n1 Thrasios, Triton Hero\n1 Tymna the Weaver\n')
    expect(r.entries.filter((e) => e.board === 'commander')).toHaveLength(2)
  })

  it('空行の後が3枚以上ならサイドボード', () => {
    const r = parseDeckText('4 Bolt\n\n1 A\n1 B\n1 C\n')
    expect(r.entries.filter((e) => e.board === 'side')).toHaveLength(3)
  })

  it('先頭の空行は区切りとみなさない', () => {
    const r = parseDeckText('\n\n1 Sol Ring\n1 Mana Crypt\n')
    expect(r.entries.every((e) => e.board === 'main')).toBe(true)
  })

  it('MTGA / Moxfield 形式の見出しと版・タグ', () => {
    const r = parseDeckText(
      'Commander\n1 Kenrith, the Returned King (ELD) 303\n\nDeck\n1x Sol Ring (C21) 263 *F* #Ramp #!Staple\n1 Delver of Secrets // Insectile Aberration\n\nSideboard\n1 Duress\n',
    )
    expect(r.entries.map((e) => [e.name, e.board, e.set, e.collectorNumber])).toEqual([
      ['Kenrith, the Returned King', 'commander', 'eld', '303'],
      ['Sol Ring', 'main', 'c21', '263'],
      ['Delver of Secrets // Insectile Aberration', 'main', undefined, undefined],
      ['Duress', 'side', undefined, undefined],
    ])
    expect(r.entries[1].tags).toEqual(['Ramp', 'Staple'])
    expect(r.entries[0].tags).toBeUndefined()
  })

  it('数量なしの行は1枚、日本語名も受け付ける', () => {
    const r = parseDeckText('太陽の指輪\n2 島')
    expect(r.entries.map((e) => [e.qty, e.name])).toEqual([
      [1, '太陽の指輪'],
      [2, '島'],
    ])
  })

  it('デッキ名とコメント行', () => {
    const r = parseDeckText('Name My Deck\n// comment\n1 Sol Ring')
    expect(r.deckName).toBe('My Deck')
    expect(r.entries).toHaveLength(1)
  })
})

describe('晴れる屋形式', () => {
  it('「統率者」「デッキ」見出しと日本語名・英語名の混在', () => {
    const r = parseDeckText('統率者\n1 樹の神、エシカ\n\nデッキ\n1 ばあば\n1 Badlands\n1 ジン＝ギタクシアス\n')
    expect(r.errors).toEqual([])
    expect(r.entries.map((e) => [e.name, e.board])).toEqual([
      ['樹の神、エシカ', 'commander'],
      ['ばあば', 'main'],
      ['Badlands', 'main'],
      ['ジン＝ギタクシアス', 'main'],
    ])
  })
})
