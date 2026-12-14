import { useEffect, useState } from 'react'
import { DeckList } from './components/DeckList'
import { DeckView } from './components/DeckView'

function currentDeckId(): string | undefined {
  const m = location.hash.match(/^#\/deck\/([\w-]+)/)
  return m?.[1]
}

export default function App() {
  const [deckId, setDeckId] = useState(currentDeckId)

  useEffect(() => {
    const onHash = () => setDeckId(currentDeckId())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  return (
    <>
      {deckId ? <DeckView deckId={deckId} /> : <DeckList />}
      <footer className="site-footer">
        個人用の非公式ツールです。Wizards of the Coast による承認・後援は受けていません。
        カード画像とデータは <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a> から取得しています。
        Magic: The Gathering の権利は Wizards of the Coast LLC に帰属します。
      </footer>
    </>
  )
}
