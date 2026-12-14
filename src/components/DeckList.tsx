import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { db } from '../lib/db'
import { importDeckText } from '../lib/importDeck'
import { openDeck, openPlaytest } from '../lib/nav'
import { SyncPanel } from './SyncPanel'

function defaultName(): string {
  const d = new Date()
  return `デッキ ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function DeckList() {
  const decks = useLiveQuery(() => db.decks.orderBy('updatedAt').reverse().toArray(), [])
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setText(await f.text())
    if (!name) setName(f.name.replace(/\.(txt|dek|csv)$/i, ''))
    e.target.value = ''
  }

  async function onImport() {
    if (!text.trim()) return
    setError(null)
    setBusy('読み込みを開始しています…')
    try {
      const r = await importDeckText(text, name.trim() || defaultName(), (p) => setBusy(p.message))
      setText('')
      setName('')
      openDeck(r.deckId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  async function onDelete(id: string, deckName: string) {
    if (!window.confirm(`「${deckName}」を削除しますか？`)) return
    await db.transaction('rw', db.decks, db.deckCards, async () => {
      await db.deckCards.where('deckId').equals(id).delete()
      await db.decks.delete(id)
    })
  }

  return (
    <div className="page">
      <header className="topbar">
        <h1>EDHデッキ</h1>
      </header>

      <section className="panel">
        <h2>デッキリストを読み込む</h2>
        <p className="hint">
          Magic Online の書き出し（.txt）や「1 Sol Ring」形式のテキストを貼り付けるか、ファイルを選んでください。
          空行の後に1〜2枚だけあれば統率者として扱います。
        </p>
        <input
          className="text-input"
          placeholder="デッキ名（省略可）"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <textarea
          className="deck-textarea"
          placeholder={'1 Sol Ring\n1 Arcane Signet\n…\n\n1 統率者のカード名'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={10}
        />
        <div className="row">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            ファイルを選ぶ
          </button>
          <input ref={fileRef} type="file" accept=".txt,.dek,text/plain" hidden onChange={onFile} />
          <button type="button" className="primary" onClick={onImport} disabled={!!busy || !text.trim()}>
            読み込む
          </button>
        </div>
        {busy && <p className="status">{busy}</p>}
        {error && <p className="error">{error}</p>}
      </section>

      <section className="panel">
        <h2>保存済みのデッキ</h2>
        {decks?.length === 0 && <p className="hint">まだデッキがありません。</p>}
        <ul className="deck-list">
          {decks?.map((d) => (
            <li key={d.id}>
              <button type="button" className="deck-link" onClick={() => openDeck(d.id)}>
                <span className="deck-name">{d.name}</span>
                <span className="deck-date">{new Date(d.updatedAt).toLocaleDateString('ja-JP')}</span>
              </button>
              <button type="button" onClick={() => openPlaytest(d.id)}>
                仮回し
              </button>
              <button type="button" className="ghost" onClick={() => onDelete(d.id, d.name)}>
                削除
              </button>
            </li>
          ))}
        </ul>
      </section>
      <SyncPanel />
    </div>
  )
}
