import { useEffect, useState } from 'react'
import { EXPORT_LABELS, exportDeck, type ExportFormat } from '../lib/exportDeck'
import type { DeckCardView } from '../lib/types'

export function ExportDialog({
  deckName,
  views,
  onClose,
}: {
  deckName: string
  views: DeckCardView[]
  onClose: () => void
}) {
  const [format, setFormat] = useState<ExportFormat>('mtgo')
  const [msg, setMsg] = useState<string | null>(null)
  const text = exportDeck(views, format)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setMsg('コピーしました')
    } catch {
      setMsg('コピーできませんでした。テキストを選択してコピーしてください')
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${deckName.replace(/[\\/:*?"<>|]/g, '_')}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal export" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal aria-label="書き出し">
        <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>書き出し</h2>
        <label className="row">
          形式
          <select value={format} onChange={(e) => (setFormat(e.target.value as ExportFormat), setMsg(null))}>
            {Object.entries(EXPORT_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <textarea className="deck-textarea" readOnly value={text} rows={14} onFocus={(e) => e.target.select()} />
        <div className="row">
          <button type="button" className="primary" onClick={copy}>
            コピー
          </button>
          <button type="button" onClick={download}>
            .txt を保存
          </button>
          {msg && <span className="hint">{msg}</span>}
        </div>
      </div>
    </div>
  )
}
