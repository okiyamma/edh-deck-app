import { displayName } from './grouping'
import type { Board, DeckCardView } from './types'

export type ExportFormat = 'mtgo' | 'moxfield' | 'ja'

export const EXPORT_LABELS: Record<ExportFormat, string> = {
  mtgo: 'Magic Online（英語名、統率者は最後）',
  moxfield: 'Moxfield（見出し・タグ付き）',
  ja: '日本語名（晴れる屋形式）',
}

function sorted(views: DeckCardView[], board: Board): DeckCardView[] {
  return views.filter((v) => v.board === board).sort((a, b) => a.card.name.localeCompare(b.card.name, 'en'))
}

/** デッキをテキストに書き出す */
export function exportDeck(views: DeckCardView[], format: ExportFormat): string {
  const line = (v: DeckCardView) => `${v.qty} ${v.card.name}`
  const cmd = sorted(views, 'commander')
  const main = sorted(views, 'main')
  if (format === 'mtgo') {
    // Magic Online: メイン → 空行 → 統率者（サイドボード扱い）
    return [...main.map(line), '', ...cmd.map(line)].join('\n') + '\n'
  }
  if (format === 'moxfield') {
    const tagged = (v: DeckCardView) => line(v) + (v.tags ?? []).map((t) => ` #${t.replace(/\s+/g, '_')}`).join('')
    const out: string[] = []
    const section = (title: string, list: DeckCardView[]) => {
      if (!list.length) return
      if (out.length) out.push('')
      out.push(title, ...list.map(tagged))
    }
    section('Commander', cmd)
    section('Deck', main)
    section('Sideboard', sorted(views, 'side'))
    section('Maybeboard', sorted(views, 'maybe'))
    return out.join('\n') + '\n'
  }
  const ja = (v: DeckCardView) => `${v.qty} ${displayName(v.card, 'ja')}`
  return ['統率者', ...cmd.map(ja), '', 'デッキ', ...main.map(ja)].join('\n') + '\n'
}
