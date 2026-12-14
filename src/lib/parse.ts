import type { Board, ParsedLine, ParseResult } from './types'

const HEADER_MAP: Record<string, Board | 'ignore'> = {
  commander: 'commander',
  commanders: 'commander',
  統率者: 'commander',
  deck: 'main',
  デッキ: 'main',
  メインデッキ: 'main',
  main: 'main',
  mainboard: 'main',
  maindeck: 'main',
  メイン: 'main',
  sideboard: 'side',
  side: 'side',
  サイドボード: 'side',
  サイド: 'side',
  maybeboard: 'maybe',
  maybe: 'maybe',
  considering: 'maybe',
  companion: 'side',
  tokens: 'ignore',
  token: 'ignore',
}

// 例: "1 Sol Ring", "1x Sol Ring (C21) 263 *F* #Ramp", "Sol Ring"
const LINE_RE = /^(?:(\d+)\s*[xX×]?\s+)?(.+?)\s*$/
const SET_RE = /\s+[([]([A-Za-z0-9]{2,6})[)\]](?:\s+([A-Za-z0-9★\-]+))?/

function headerOf(line: string): Board | 'ignore' | undefined {
  const s = line
    .replace(/^\/\/\s*/, '')
    .replace(/[:：]\s*$/, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim()
    .toLowerCase()
  return HEADER_MAP[s]
}

function cleanName(s: string): { name: string; set?: string; collectorNumber?: string; tags: string[] } {
  let name = s
  const tags = [...name.matchAll(/\s#!?(\S+)/g)].map((m) => m[1])
  // Moxfield のタグ・Foil表記を除去
  name = name.replace(/\s+#!?\S+/g, '').replace(/\s+\*[A-Z]+\*/g, '')
  let set: string | undefined
  let collectorNumber: string | undefined
  const m = name.match(SET_RE)
  if (m && m.index !== undefined) {
    set = m[1].toLowerCase()
    collectorNumber = m[2]
    name = name.slice(0, m.index)
  }
  name = name.replace(/\s+/g, ' ').trim()
  // "A/B" 形式の両面カード表記は "A // B" に揃える
  name = name.replace(/\s*\/\/?\s*/g, (sep) => (sep.includes('//') ? ' // ' : sep))
  return { name, set, collectorNumber, tags: [...new Set(tags)] }
}

/**
 * デッキリストのテキストを解釈する。
 * Magic Online の .txt（メイン → 空行 → サイドボード）を基本に、
 * MTGA / Moxfield 形式の見出し行（Commander / Deck / Sideboard など）も受け付ける。
 */
export function parseDeckText(text: string): ParseResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const entries: ParsedLine[] = []
  const errors: ParseResult['errors'] = []
  let deckName: string | undefined

  let current: Board = 'main'
  let sawHeader = false
  let sawCardInBlock = false
  // 見出しが無い場合、空行の後をサイドボードとみなす（MTGO形式）
  let blankSplitIndex = -1
  let ignoring = false

  lines.forEach((rawLine, i) => {
    const line = rawLine.trim()
    const lineNo = i + 1
    if (!line) {
      if (!sawHeader && sawCardInBlock && blankSplitIndex < 0) {
        blankSplitIndex = entries.length
      }
      return
    }
    const nameMatch = line.match(/^name\s+(.+)$/i)
    if (nameMatch && !/^\d/.test(line)) {
      deckName = nameMatch[1].trim()
      return
    }
    if (/^about$/i.test(line)) return
    const h = headerOf(line)
    if (h) {
      sawHeader = true
      ignoring = h === 'ignore'
      if (h !== 'ignore') current = h
      return
    }
    if (line.startsWith('//') || line.startsWith('#')) return
    if (ignoring) return

    const m = line.match(LINE_RE)
    if (!m) {
      errors.push({ raw: rawLine, lineNo })
      return
    }
    const qty = m[1] ? parseInt(m[1], 10) : 1
    const { name, set, collectorNumber, tags } = cleanName(m[2])
    if (!name || qty <= 0 || /^\d+$/.test(name)) {
      errors.push({ raw: rawLine, lineNo })
      return
    }
    entries.push({
      qty,
      name,
      set,
      collectorNumber,
      board: current,
      raw: rawLine,
      lineNo,
      ...(tags.length ? { tags } : {}),
    })
    sawCardInBlock = true
  })

  if (!sawHeader && blankSplitIndex >= 0 && blankSplitIndex < entries.length) {
    const side = entries.slice(blankSplitIndex)
    const sideQty = side.reduce((a, e) => a + e.qty, 0)
    // 統率者戦では統率者をサイドボードに入れて書き出す。1〜2枚なら統率者とみなす
    const board: Board = sideQty <= 2 ? 'commander' : 'side'
    side.forEach((e) => (e.board = board))
  }

  return { entries, errors, deckName }
}
