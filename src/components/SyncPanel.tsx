import { useState } from 'react'
import { useSyncStatus } from '../hooks/useSync'
import { disableSync, enableSync, syncNow } from '../lib/sync'

const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=EDH%E3%83%87%E3%83%83%E3%82%AD%E5%90%8C%E6%9C%9F'

function timeText(t?: number): string {
  return t ? new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
}

/** 端末間の同期（GitHub の非公開 Gist）の設定 */
export function SyncPanel() {
  const status = useSyncStatus()
  const [token, setToken] = useState('')
  const [open, setOpen] = useState(false)

  if (status.state === 'off') {
    return (
      <section className="panel sync-panel">
        <h2>端末間の同期</h2>
        <p className="hint">
          PCとスマホなどでデッキと通称を自動で同期できます。保存先はご自身の GitHub の非公開 Gist です。
        </p>
        {!open ? (
          <button type="button" onClick={() => setOpen(true)}>
            同期を設定する
          </button>
        ) : (
          <>
            <ol className="sync-steps">
              <li>
                <a href={TOKEN_URL} target="_blank" rel="noreferrer">
                  GitHub のトークン作成ページ
                </a>
                を開きます（GitHub にログインした状態で）。
              </li>
              <li>「Note」と「gist」のチェックは入力済みです。「Expiration」で有効期限を選びます（「No expiration」なら更新不要）。</li>
              <li>ページ下の「Generate token」を押し、表示された ghp_ で始まる文字列をコピーします。</li>
              <li>下に貼り付けて「同期を始める」を押します。スマホでも同じトークンを貼り付けると、同じデッキが表示されます。</li>
            </ol>
            <p className="hint">
              トークンはこの端末のブラウザにだけ保存されます。スマホに貼るため、メモアプリなどに控えておいてください。
            </p>
            <div className="row">
              <input
                className="text-input"
                type="password"
                placeholder="ghp_…"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
              />
              <button
                type="button"
                className="primary"
                disabled={!token.trim()}
                onClick={() => {
                  void enableSync(token)
                  setToken('')
                }}
              >
                同期を始める
              </button>
            </div>
          </>
        )}
      </section>
    )
  }

  return (
    <section className="panel sync-panel">
      <h2>端末間の同期</h2>
      <p className={status.state === 'error' ? 'error' : 'hint'}>
        {status.state === 'syncing' && '同期中…'}
        {status.state === 'idle' && `同期済み（最終: ${timeText(status.lastSync)}）`}
        {status.state === 'error' && `同期できませんでした: ${status.error}`}
      </p>
      <div className="row wrap">
        <button type="button" onClick={() => void syncNow()} disabled={status.state === 'syncing'}>
          今すぐ同期
        </button>
        {status.gistId && (
          <a href={`https://gist.github.com/${status.gistId}`} target="_blank" rel="noreferrer">
            同期データ（Gist）を見る
          </a>
        )}
        <button
          type="button"
          className="ghost"
          onClick={() => {
            if (window.confirm('この端末の同期をやめますか？（この端末のデッキと同期先のデータは残ります）')) disableSync()
          }}
        >
          同期をやめる
        </button>
      </div>
    </section>
  )
}
