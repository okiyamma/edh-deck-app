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

  return deckId ? <DeckView deckId={deckId} /> : <DeckList />
}
