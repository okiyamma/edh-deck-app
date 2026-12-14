import { describe, expect, it } from 'vitest'
import { hashString, mergeAliases, planDecks, stableStringify } from './syncPlan'

const side = (hash: string, updatedAt = 1) => ({ hash, updatedAt })

describe('planDecks', () => {
  it('初回はこちらだけのものを送り、相手だけのものを受け取る', () => {
    expect(planDecks({ a: side('1') }, { b: side('2') }, {})).toEqual({
      push: ['a'],
      pull: ['b'],
      deleteLocal: [],
      deleteRemote: [],
    })
  })

  it('片方だけ変わったらそちらを採る', () => {
    const p = planDecks({ a: side('new'), b: side('x') }, { a: side('old'), b: side('y') }, { a: 'old', b: 'x' })
    expect(p.push).toEqual(['a'])
    expect(p.pull).toEqual(['b'])
  })

  it('両方で変わったら更新日時の新しいほう', () => {
    expect(planDecks({ a: side('l', 5) }, { a: side('r', 9) }, { a: 'o' }).pull).toEqual(['a'])
    expect(planDecks({ a: side('l', 9) }, { a: side('r', 5) }, { a: 'o' }).push).toEqual(['a'])
  })

  it('削除を伝える。ただし削除された側の相手が変えていたら残す', () => {
    expect(planDecks({ a: side('o') }, {}, { a: 'o' }).deleteLocal).toEqual(['a'])
    expect(planDecks({}, { a: side('o') }, { a: 'o' }).deleteRemote).toEqual(['a'])
    expect(planDecks({ a: side('changed') }, {}, { a: 'o' }).push).toEqual(['a'])
    expect(planDecks({}, { a: side('changed') }, { a: 'o' }).pull).toEqual(['a'])
  })
})

describe('mergeAliases', () => {
  it('追加・変更・削除を両方向に反映する', () => {
    const base = { x: 'X', y: 'Y', z: 'Z' }
    const local = { x: 'X2', y: 'Y', z: 'Z', n: 'N' } // x を変更、n を追加
    const remote = { x: 'X', z: 'Z', m: 'M' } // y を削除、m を追加
    expect(mergeAliases(local, remote, base)).toEqual({ x: 'X2', z: 'Z', n: 'N', m: 'M' })
  })
})

describe('stableStringify', () => {
  it('キーの順番や undefined によらない', () => {
    expect(hashString(stableStringify({ a: 1, b: [1, { c: 2, d: undefined }] }))).toBe(
      hashString(stableStringify({ b: [1, { c: 2 }], a: 1 })),
    )
  })
})
