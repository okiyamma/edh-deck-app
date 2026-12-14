/**
 * 端末間同期の突き合わせ（通信やDBに触れない部分）。
 * 前回同期した時点（base）と比べて、こちら（local）と同期先（remote）のどちらが変わったかで決める。
 */

/** キーの順番によらず同じ文字列になる JSON */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null'
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`
}

/** 短いハッシュ（cyrb53） */
export function hashString(str: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

export interface DeckSide {
  hash: string
  updatedAt: number
}

export interface DeckPlan {
  push: string[]
  pull: string[]
  deleteLocal: string[]
  deleteRemote: string[]
}

/** デッキごとの突き合わせ。両方で変わっていたら更新日時の新しいほう（同じならこちら）を採る */
export function planDecks(
  local: Record<string, DeckSide>,
  remote: Record<string, DeckSide>,
  base: Record<string, string>,
): DeckPlan {
  const plan: DeckPlan = { push: [], pull: [], deleteLocal: [], deleteRemote: [] }
  const ids = new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)])
  for (const id of ids) {
    const l = local[id]
    const r = remote[id]
    const b = base[id]
    if (l && r) {
      if (l.hash === r.hash) continue
      const lChanged = l.hash !== b
      const rChanged = r.hash !== b
      if (lChanged && !rChanged) plan.push.push(id)
      else if (rChanged && !lChanged) plan.pull.push(id)
      else if (r.updatedAt > l.updatedAt) plan.pull.push(id)
      else plan.push.push(id)
    } else if (l) {
      // 同期済みだったのに相手に無い = 相手で削除された。こちらで変えていなければ消す
      if (b !== undefined && l.hash === b) plan.deleteLocal.push(id)
      else plan.push.push(id)
    } else if (r) {
      if (b !== undefined && r.hash === b) plan.deleteRemote.push(id)
      else plan.pull.push(id)
    }
  }
  return plan
}

/** 通称（oracleId → 呼び名）の突き合わせ。両方で変わっていたらこちらを採る */
export function mergeAliases(
  local: Record<string, string>,
  remote: Record<string, string>,
  base: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {}
  const keys = new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)])
  for (const k of keys) {
    const l = local[k]
    const r = remote[k]
    const b = base[k]
    const v = l === r ? l : l === b ? r : l
    if (v !== undefined) out[k] = v
  }
  return out
}
