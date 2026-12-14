import { liveQuery } from 'dexie'
import { useEffect, useSyncExternalStore } from 'react'
import { db } from '../lib/db'
import { getSyncStatus, isSyncEnabled, subscribeSync, syncNow } from '../lib/sync'

export function useSyncStatus() {
  return useSyncExternalStore(subscribeSync, getSyncStatus)
}

/** 同期を設定した端末で、起動時・画面に戻ったとき・2分ごと・デッキを変えたときに同期する */
export function useAutoSync() {
  useEffect(() => {
    const full = () => {
      if (isSyncEnabled() && document.visibilityState === 'visible') void syncNow()
    }
    full()
    document.addEventListener('visibilitychange', full)
    const timer = window.setInterval(full, 2 * 60 * 1000)

    let first = true
    let debounce: number | undefined
    const sub = liveQuery(() =>
      Promise.all([db.decks.toArray(), db.deckCards.toArray(), db.aliases.toArray()]),
    ).subscribe(() => {
      // 購読開始時の1回目は起動時の同期に任せる
      if (first) {
        first = false
        return
      }
      window.clearTimeout(debounce)
      debounce = window.setTimeout(() => {
        if (isSyncEnabled()) void syncNow({ onlyIfChanged: true })
      }, 2000)
    })
    return () => {
      document.removeEventListener('visibilitychange', full)
      window.clearInterval(timer)
      window.clearTimeout(debounce)
      sub.unsubscribe()
    }
  }, [])
}
