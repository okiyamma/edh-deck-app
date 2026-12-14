import { useEffect, useState } from 'react'
import { DeckList } from './components/DeckList'
import { DeckView } from './components/DeckView'
import { Playtest } from './components/Playtest'
import { useAutoSync } from './hooks/useSync'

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
  useAutoSync()

  useEffect(() => {
    const onHash = () => setRoute(currentRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const footer = route.play ? (
    <footer className="site-footer compact" title="個人用の非公式ツールです。Wizards of the Coast による承認・後援は受けていません。Magic: The Gathering の権利は Wizards of the Coast LLC に帰属します。">
      非公式ツール（WotC 非承認）・カード画像とデータ:{' '}
      <a href="https://scryfall.com" target="_blank" rel="noreferrer">
        Scryfall
      </a>{' '}
      ・MTG © Wizards of the Coast
    </footer>
  ) : (
    <footer className="site-footer">
      個人用の非公式ツールです。Wizards of the Coast による承認・後援は受けていません。
      カード画像とデータは <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a> から取得しています。
      Magic: The Gathering の権利は Wizards of the Coast LLC に帰属します。
    </footer>
  )

  if (route.deckId && route.play) {
    // 仮回しは画面の高さに収め、ページ全体は上下にスクロールさせない
    return (
      <div className="play-root">
        <Playtest deckId={route.deckId} />
        {footer}
      </div>
    )
  }
  return (
    <>
      {route.deckId ? <DeckView deckId={route.deckId} /> : <DeckList />}
      {footer}
    </>
  )
}
