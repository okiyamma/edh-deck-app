import { useEffect, useState } from 'react'
import { DeckList } from './components/DeckList'
import { DeckView } from './components/DeckView'
import { Playtest } from './components/Playtest'

interface Route {
  deckId?: string
  play: boolean
}

function currentRoute(): Route {
  const m = location.hash.match(/^#\/deck\/([\w-]+)(\/play)?/)
  return { deckId: m?.[1], play: !!m?.[2] }
}

export default function App() {
  const [route, setRoute] = useState(currentRoute)

  useEffect(() => {
    const onHash = () => setRoute(currentRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  return (
    <>
      {route.deckId ? (
        route.play ? (
          <Playtest deckId={route.deckId} />
        ) : (
          <DeckView deckId={route.deckId} />
        )
      ) : (
        <DeckList />
      )}
      <footer className="site-footer">
        個人用の非公式ツールです。Wizards of the Coast による承認・後援は受けていません。
        カード画像とデータは <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a> から取得しています。
        Magic: The Gathering の権利は Wizards of the Coast LLC に帰属します。
      </footer>
    </>
  )
}
