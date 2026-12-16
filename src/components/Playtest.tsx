import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLongPress } from '../hooks/useLongPress'
import { db } from '../lib/db'
import { loadDeckViews } from '../lib/deckViews'
import { bandColor, colorKey, displayName, primaryType, type NameLang } from '../lib/grouping'
import { openDeck } from '../lib/nav'
import {
  addCounter,
  addToken,
  adjustCasts,
  adjustMana,
  adjustToken,
  clearMana,
  MANA_COLORS,
  manaTotal,
  moveToken,
  removeToken,
  spendMana,
  TOKEN_KINDS,
  bottomCount,
  commanderTax,
  defsFromDeck,
  draw,
  flip,
  imageOf,
  isSpell,
  laneOf,
  setLane,
  keep,
  mill,
  move,
  moveRandom,
  mulligan,
  newGame,
  nextTurn,
  setLife,
  shuffleLibrary,
  toggleTap,
  untapAll,
  ZONE_LABELS,
  zoneOf,
  type BattlefieldLane,
  type GameState,
  type ManaColor,
  type PlayCard,
  type TokenKind,
  type TokenStack,
  type Zone,
} from '../lib/playtest'
import '../playtest.css'

const SAVE_PREFIX = 'edh-deck-app:play:'
const PREFS_KEY = 'edh-deck-app:play-prefs'

interface Prefs {
  freeMulligan: boolean
  /** カードに日本語名（通称）を重ねて表示するか */
  ja: boolean
  /** 戦場のカードの幅（px） */
  size: number
}
const DEFAULT_PREFS: Prefs = {
  freeMulligan: true,
  ja: false,
  size: typeof window !== 'undefined' && window.innerWidth <= 640 ? 64 : 92,
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

function loadSaved(deckId: string): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_PREFIX + deckId)
    return raw ? (JSON.parse(raw) as GameState) : null
  } catch {
    return null
  }
}

/** 構築画面の「名前」の設定に合わせる */
function nameLang(): NameLang {
  return loadJson<{ lang: NameLang }>('edh-deck-app:view', { lang: 'alias' }).lang
}

interface History {
  past: GameState[]
  present: GameState | null
}

const LANE_LABELS = { creature: 'クリーチャー', land: '土地', other: 'その他' }

const COLOR_RANK = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless', 'land']

/** ライブラリーを探すときの並び: マナ総量順（土地は0）、同じなら色順 */
function searchCompare(s: GameState, lang: NameLang) {
  const info = (iid: string) => {
    const c = s.defs[s.cards[iid].def].card
    return {
      cmc: primaryType(c) === 'Land' ? 0 : c.cmc,
      color: COLOR_RANK.indexOf(colorKey(c)),
      name: displayName(c, lang),
    }
  }
  return (a: string, b: string) => {
    const x = info(a)
    const y = info(b)
    return x.cmc - y.cmc || x.color - y.color || x.name.localeCompare(y.name, 'ja')
  }
}

/** top: ライブラリーの上から見ている枚数。ids: 開いた時点のその枚数分のカード */
type Viewer = { zone: Zone; top?: number; ids?: string[] }

const MOVE_TARGETS: { zone: Zone; pos?: 'top' | 'bottom'; label: string }[] = [
  { zone: 'battlefield', label: '戦場へ' },
  { zone: 'hand', label: '手札へ' },
  { zone: 'graveyard', label: '墓地へ' },
  { zone: 'exile', label: '追放へ' },
  { zone: 'library', pos: 'top', label: 'ライブラリーの上へ' },
  { zone: 'library', pos: 'bottom', label: 'ライブラリーの下へ' },
  { zone: 'command', label: '統率領域へ' },
]

export function Playtest({ deckId }: { deckId: string }) {
  const deck = useLiveQuery(() => db.decks.get(deckId), [deckId])
  const views = useLiveQuery(() => loadDeckViews(deckId), [deckId])
  const [hist, setHist] = useState<History>(() => ({ past: [], present: loadSaved(deckId) }))
  const [prefs, setPrefs] = useState<Prefs>(() => loadJson(PREFS_KEY, DEFAULT_PREFS))
  const [deckLang] = useState(nameLang)
  const [menu, setMenu] = useState<string | null>(null)
  const [zoom, setZoom] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [libMenu, setLibMenu] = useState(false)
  const [more, setMore] = useState(false)
  const [tokenBox, setTokenBox] = useState(false)
  const [manaOpen, setManaOpen] = useState(false)
  const s = hist.present
  const lang: NameLang = prefs.ja ? deckLang : 'en'

  const apply = useCallback((f: (s: GameState) => GameState) => {
    setHist((h) => {
      if (!h.present) return h
      const next = f(h.present)
      if (next === h.present) return h
      return { past: [...h.past.slice(-199), h.present], present: next }
    })
  }, [])

  const undo = () => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past.at(-1)! } : h))

  const start = useCallback(() => {
    if (!views) return
    const { defs, qty } = defsFromDeck(views)
    setHist({ past: [], present: newGame(defs, qty, prefs.freeMulligan) })
    setMenu(null)
    setViewer(null)
  }, [views, prefs.freeMulligan])

  // 保存済みのゲームが無ければ始める
  useEffect(() => {
    if (!hist.present && views?.length) start()
  }, [hist.present, views, start])

  useEffect(() => {
    if (s) localStorage.setItem(SAVE_PREFIX + deckId, JSON.stringify(s))
  }, [s, deckId])

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  }, [prefs])

  // PC のキーボード操作: Ctrl+Z で取り消し
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault()
        undo()
      } else if (e.key === 'Escape') {
        setMenu(null)
        setZoom(null)
        setTokenBox(false)
        setManaOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // スマホは少し押し続けるとドラッグ開始（すぐ指を動かせばスクロール）。
    // 動かさずに指を離すと長押しとしてメニューを開く（onDragEnd）
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )
  const [dragging, setDragging] = useState<string | null>(null)
  /** ドラッグ中のトークンの種類（置き場から、または戦場のトークン） */
  const [dragTok, setDragTok] = useState<TokenKind | null>(null)
  const lastDragEnd = useRef(0)
  const draggingRef = useRef(false)

  if (deck === undefined || views === undefined) return <div className="page">読み込み中…</div>
  if (deck === null) {
    return (
      <div className="page">
        <p>デッキが見つかりません。</p>
      </div>
    )
  }
  if (!s) return <div className="page">カードがありません。</div>

  const tapCard = (iid: string) => {
    if (Date.now() - lastDragEnd.current < 250) return
    // 初手でライブラリーの下に置くカードを選んでいる間は、タップでそのまま下へ
    const zone = zoneOf(s, iid)
    if (s.phase === 'bottom' && zone === 'hand') apply((g) => move(g, iid, 'library', 'bottom'))
    // 手札・統率領域はタップで戦場へ（初手を決める前なら、そのままキープしたことにする）、
    // 戦場はタップ／アンタップ。それ以外の移動は長押しのメニューから
    else if (zone === 'hand' || zone === 'command')
      apply((g) => {
        const kept = g.phase === 'mulligan' ? keep({ ...g, freeMulligan: prefs.freeMulligan }) : g
        // キープでライブラリーの下に置く枚数が残るときは、まずそれを選んでもらう
        if (kept.phase !== 'play') return kept
        // インスタント・ソーサリーは唱えたものとして墓地へ（戦場に置きたいときはドラッグかメニュー）
        const spell = zone === 'hand' && isSpell(kept.defs[kept.cards[iid].def])
        return move(kept, iid, spell ? 'graveyard' : 'battlefield')
      })
    else if (zone === 'battlefield') apply((g) => toggleTap(g, iid))
    else setMenu(iid)
  }
  const openMenu = (iid: string) => {
    if (draggingRef.current || Date.now() - lastDragEnd.current < 250) return
    setMenu(iid)
  }
  const cardProps = {
    s,
    lang,
    onTap: tapCard,
    onLong: openMenu,
    onRightClick: openMenu,
    onHover: (iid: string | null) => {
      if (window.matchMedia('(hover: hover)').matches) setHover(iid)
    },
  }

  const tokens = s.tokens ?? []
  // トークン: クリック（タップ）で+1、右クリック・長押しで−1（0 になったら消える）
  const tokenProps = {
    onTap: (id: string) => {
      if (Date.now() - lastDragEnd.current < 250) return
      apply((g) => adjustToken(g, id, 1))
    },
    onDown: (id: string) => {
      if (draggingRef.current || Date.now() - lastDragEnd.current < 250) return
      apply((g) => adjustToken(g, id, -1))
    },
  }

  function onDragStart(e: DragStartEvent) {
    draggingRef.current = true
    const data = e.active.data.current as DragData | undefined
    if (data?.tokenKind) setDragTok(data.tokenKind)
    else if (data?.tokenId) setDragTok(tokens.find((t) => t.id === data.tokenId)?.kind ?? null)
    else setDragging(dragIid(e.active))
    setHover(null)
  }
  function onDragEnd(e: DragEndEvent) {
    lastDragEnd.current = Date.now()
    draggingRef.current = false
    setDragging(null)
    setDragTok(null)
    // 指で押し続けて動かさずに離した = 長押し
    const longPress =
      Math.hypot(e.delta.x, e.delta.y) < 10 && typeof TouchEvent !== 'undefined' && e.activatorEvent instanceof TouchEvent
    const data = e.active.data.current as DragData | undefined
    const over = e.over ? String(e.over.id) : null
    const overLane = over?.startsWith('bf:') ? (over.slice(3) as BattlefieldLane) : null
    if (data?.tokenKind) {
      // 置き場のトークンは何度でも出せる（置き場の中身は減らない）
      if (longPress) setTokenBox(true)
      else if (overLane) apply((g) => addToken(g, data.tokenKind!, overLane))
      return
    }
    if (data?.tokenId) {
      const id = data.tokenId
      if (longPress) apply((g) => adjustToken(g, id, -1))
      else if (overLane) apply((g) => moveToken(g, id, overLane))
      // 戦場の外へ出したトークンは消える
      else if (over) apply((g) => removeToken(g, id))
      return
    }
    const iid = dragIid(e.active)
    if (longPress) {
      setMenu(iid)
      return
    }
    if (!e.over) return
    const id = String(e.over.id)
    // 戦場は段（bf:creature など）ごとの置き場
    if (id.startsWith('bf:')) {
      const lane = id.slice(3) as BattlefieldLane
      if (zoneOf(s!, iid) === 'battlefield' && laneOf(s!, iid) === lane) return
      apply((g) => move(g, iid, 'battlefield', 'top', lane))
      return
    }
    if (id === 'tokens') return
    const to = id as Zone
    if (zoneOf(s!, iid) === to) return
    apply((g) => move(g, iid, to, 'top'))
  }

  const bf = s.zones.battlefield
  const lanes = (['creature', 'land', 'other'] as const).map((lane) => ({
    lane,
    label: LANE_LABELS[lane],
    ids: bf.filter((iid) => laneOf(s, iid) === lane),
  }))
  const top = (z: Zone) => s.zones[z].at(-1)
  // ドラッグ直後のクリックでは一覧を開かない
  const openPile = (zone: Zone) => {
    if (draggingRef.current || Date.now() - lastDragEnd.current < 250) return
    setViewer({ zone })
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        draggingRef.current = false
        setDragging(null)
        setDragTok(null)
      }}
    >
      <div className="play" style={{ '--pc-size': `${prefs.size}px` } as React.CSSProperties}>
        <header className="play-top">
          <button type="button" className="ghost" onClick={() => openDeck(deckId)} aria-label="デッキへ戻る">
            ←
          </button>
          <span className="play-turn">{s.turn === 0 ? '初手' : `T${s.turn}`}</span>
          <div className="life" aria-label="ライフ">
            <button type="button" onClick={() => apply((g) => setLife(g, g.life - 1))} aria-label="ライフを1減らす">
              −
            </button>
            <button
              type="button"
              className="life-value"
              onClick={() => {
                const v = window.prompt('ライフ', String(s.life))
                const n = v === null ? NaN : parseInt(v, 10)
                if (!Number.isNaN(n)) apply((g) => setLife(g, n))
              }}
            >
              ♥ {s.life}
            </button>
            <button type="button" onClick={() => apply((g) => setLife(g, g.life + 1))} aria-label="ライフを1増やす">
              ＋
            </button>
          </div>
          <FloatingMana
            total={manaTotal(s.mana)}
            colored={MANA_COLORS.filter((c) => c !== 'C' && (s.mana?.[c] ?? 0) > 0)}
            onUp={() => apply((g) => adjustMana(g, 'C', 1))}
            onDown={() => apply(spendMana)}
            onOpen={() => setManaOpen(true)}
          />
          <span className="spacer" />
          <button type="button" onClick={undo} disabled={!hist.past.length} aria-label="戻す">
            ↶<span className="hide-sm"> 戻す</span>
          </button>
          {s.phase === 'play' && (
            <button type="button" className="primary" onClick={() => apply(nextTurn)} aria-label="次のターン">
              <span className="hide-xs">次のターン</span>
              <span className="show-xs">T{s.turn + 1}へ</span>
            </button>
          )}
          <button type="button" className={more ? 'active' : ''} onClick={() => setMore((m) => !m)} aria-label="その他">
            ⋯
          </button>
        </header>

        {more && (
          <div className="play-more">
            <button type="button" onClick={() => apply(untapAll)}>
              全アンタップ
            </button>
            <button type="button" onClick={() => apply((g) => draw(g, 1))}>
              1枚引く
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('最初からやり直しますか？（シャッフルして7枚引き直します）')) {
                  start()
                  setMore(false)
                }
              }}
            >
              新しいゲーム
            </button>
            <label className="switch">
              <input
                type="checkbox"
                checked={prefs.freeMulligan}
                onChange={(e) => setPrefs((p) => ({ ...p, freeMulligan: e.target.checked }))}
              />
              最初のマリガンを無料にする
            </label>
            <label className="switch">
              <input type="checkbox" checked={prefs.ja} onChange={(e) => setPrefs((p) => ({ ...p, ja: e.target.checked }))} />
              日本語表示
            </label>
            <label className="switch">
              戦場のカード
              <input
                type="range"
                min={44}
                max={150}
                value={prefs.size}
                onChange={(e) => setPrefs((p) => ({ ...p, size: Number(e.target.value) }))}
              />
            </label>
            <p className="hint">
              タップ: 手札・統率領域は戦場へ（インスタント・ソーサリーは墓地へ）、戦場はタップ／アンタップ、ライブラリーは1枚引く。長押し（PCは右クリックも）でメニュー（移動先・拡大など）。ドラッグでも移動でき（スマホは指を滑らせる）、PC は Ctrl+Z で取り消し。
              トークンは置き場から戦場へドラッグ（タップで一覧）。戦場のトークンはタップで+1、長押し（PCは右クリック）で−1、0で消滅。浮きマナは◇の数字を長押し（タップでも可）で色ごとの内訳、次のターンで0に戻ります。
            </p>
          </div>
        )}

        {s.phase !== 'play' && <MulliganBar s={s} apply={apply} freeMulligan={prefs.freeMulligan} />}

        <div className="play-zones">
          <DropArea zone="command" className="zone-box command">
            <span className="zone-label">統率領域</span>
            <div className="zone-cards">
              {s.zones.command.map((iid) => (
                <PlayCardView key={iid} iid={iid} {...cardProps} />
              ))}
            </div>
          </DropArea>
          <DropArea zone="library" className="zone-box">
            <LibraryPile
              count={s.zones.library.length}
              onDraw={() => apply((g) => draw(g, 1))}
              onMenu={() => setLibMenu(true)}
            />
          </DropArea>
          <DropArea zone="graveyard" className="zone-box">
            <PileButton
              key={top('graveyard') ?? 'empty'}
              label="墓地"
              s={s}
              iid={top('graveyard')}
              count={s.zones.graveyard.length}
              canDrag={!viewer}
              onClick={() => openPile('graveyard')}
            />
          </DropArea>
          <DropArea zone="exile" className="zone-box">
            <PileButton
              key={top('exile') ?? 'empty'}
              label="追放"
              s={s}
              iid={top('exile')}
              count={s.zones.exile.length}
              canDrag={!viewer}
              onClick={() => openPile('exile')}
            />
          </DropArea>
          <DropArea zone="tokens" className="zone-box">
            <TokenPile canDrag={!tokenBox} onClick={() => !draggingRef.current && Date.now() - lastDragEnd.current >= 250 && setTokenBox(true)} />
          </DropArea>
        </div>

        <section className="battlefield">
          {lanes.map((l) => (
            <DropArea key={l.lane} zone={`bf:${l.lane}`} className={`bf-lane ${l.lane}`}>
              <span className="zone-label" title={l.lane === 'other' ? 'PW・エンチャント・アーティファクト等' : undefined}>
                {l.label}
                {l.ids.length > 0 && <span className="bf-count">{l.ids.length}</span>}
              </span>
              <div className="bf-cards">
                {l.ids.map((iid) => (
                  <PlayCardView key={iid} iid={iid} {...cardProps} />
                ))}
                {tokens
                  .filter((t) => t.lane === l.lane)
                  .map((t) => (
                    <TokenView key={t.id} t={t} {...tokenProps} />
                  ))}
              </div>
            </DropArea>
          ))}
        </section>

        <DropArea
          zone="hand"
          className={`hand ${s.phase === 'bottom' ? 'choosing' : ''}`}
          style={{ '--hand-n': Math.max(7, s.zones.hand.length) } as React.CSSProperties}
        >
          <span className="zone-label">手札 {s.zones.hand.length}</span>
          <div className="hand-cards">
            {s.zones.hand.map((iid) => (
              <PlayCardView key={iid} iid={iid} {...cardProps} />
            ))}
          </div>
        </DropArea>
      </div>

      <DragOverlay dropAnimation={null}>
        {dragging && s.cards[dragging] && (
          <div className="pt-card dragging">
            <CardFace s={s} c={s.cards[dragging]} lang={lang} />
          </div>
        )}
        {dragTok && (
          <div className="pt-card dragging">
            <TokenFace kind={dragTok} />
          </div>
        )}
      </DragOverlay>

      {tokenBox && (
        <TokenBox
          hidden={!!dragTok}
          onAdd={(kind) => apply((g) => addToken(g, kind))}
          onClose={() => setTokenBox(false)}
        />
      )}

      {manaOpen && <ManaPanel s={s} apply={apply} onClose={() => setManaOpen(false)} />}

      {hover && !menu && !zoom && s.cards[hover] && imageOf(s, s.cards[hover], true) && (
        <div className="hover-preview" aria-hidden>
          <img src={imageOf(s, s.cards[hover], true)} alt="" />
        </div>
      )}

      {libMenu && (
        <LibraryMenu
          s={s}
          onClose={() => setLibMenu(false)}
          apply={apply}
          onView={(top) => {
            setLibMenu(false)
            setViewer({ zone: 'library', top, ids: top ? s.zones.library.slice(0, top) : undefined })
          }}
        />
      )}

      {viewer && (
        <ZoneViewer
          viewer={viewer}
          s={s}
          cardProps={cardProps}
          onShuffle={() => apply((g) => shuffleLibrary(g))}
          onMoveRest={(ids, to, pos) => {
            apply((g) => moveRandom(g, ids, to, pos))
            setViewer(null)
          }}
          hidden={!!dragging}
          onClose={() => setViewer(null)}
        />
      )}

      {menu && s.cards[menu] && (
        <CardMenu
          s={s}
          iid={menu}
          lang={lang}
          apply={apply}
          onZoom={() => {
            setZoom(menu)
            setMenu(null)
          }}
          onClose={() => setMenu(null)}
          // ライブラリーの一覧から動かしたら、一覧も閉じる
          // ライブラリーを探しているときは、1枚動かしたら一覧を閉じる（上から見ているときは閉じない）
          onMoved={(from) => from === 'library' && !viewer?.ids && setViewer(null)}
        />
      )}

      {zoom && s.cards[zoom] && <ZoomView s={s} c={s.cards[zoom]} lang={lang} onClose={() => setZoom(null)} />}
    </DndContext>
  )
}

/** ライブラリー: タップで1枚引く、長押し（右クリック）でメニュー */
function LibraryPile({ count, onDraw, onMenu }: { count: number; onDraw: () => void; onMenu: () => void }) {
  const press = useLongPress({ onTap: onDraw, onLong: onMenu, onRightClick: onMenu })
  return (
    <button type="button" className="pile-btn library" {...press} aria-label="ライブラリー（タップで1枚引く、長押しでメニュー）">
      <span className="zone-label">ライブラリー</span>
      <span className="card-back" />
      <b>{count}</b>
    </button>
  )
}

function MulliganBar({
  s,
  apply,
  freeMulligan,
}: {
  s: GameState
  apply: (f: (s: GameState) => GameState) => void
  freeMulligan: boolean
}) {
  if (s.phase === 'bottom') {
    return (
      <div className="mulligan-bar">
        手札から、ライブラリーの下に置くカードをあと <b>{s.bottomNeeded}</b> 枚タップしてください。
      </div>
    )
  }
  // 設定の変更を、まだキープしていない今のゲームにも反映する
  const g = { ...s, freeMulligan }
  const next = bottomCount({ mulligans: s.mulligans + 1, freeMulligan })
  return (
    <div className="mulligan-bar">
      <span>
        {s.mulligans === 0 ? '初手7枚' : `マリガン${s.mulligans}回目`}
        {bottomCount(g) > 0 && `（キープ後に${bottomCount(g)}枚を下へ）`}
      </span>
      <button type="button" className="primary" onClick={() => apply((x) => keep({ ...x, freeMulligan }))}>
        キープ
      </button>
      <button type="button" onClick={() => apply((x) => mulligan(x))}>
        マリガン{next > 0 ? `（${7 - next}枚に）` : '（無料）'}
      </button>
    </div>
  )
}

function DropArea({
  zone,
  className,
  style,
  children,
}: {
  /** ゾーン、戦場の段（bf:creature など）、またはトークン置き場 */
  zone: Zone | `bf:${BattlefieldLane}` | 'tokens'
  className: string
  style?: React.CSSProperties
  children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: zone })
  return (
    <section ref={setNodeRef} className={`${className} ${isOver ? 'drop-over' : ''}`} style={style}>
      {children}
    </section>
  )
}

/** ドラッグするものの情報。墓地・追放の山は一番上のカード、トークンは種類か戦場のトークン */
interface DragData {
  iid?: string
  tokenKind?: TokenKind
  tokenId?: string
}

/** 墓地・追放の山は data.iid に一番上のカードを持つ */
function dragIid(a: { id: string | number; data: { current?: { iid?: string } | null } }): string {
  return a.data.current?.iid ?? String(a.id)
}

function PileButton({
  label,
  s,
  iid,
  count,
  canDrag,
  onClick,
}: {
  label: string
  s: GameState
  iid?: string
  count: number
  /** 一番上のカードをドラッグで動かせる（一覧を開いている間は不可） */
  canDrag: boolean
  onClick: () => void
}) {
  const img = iid ? imageOf(s, s.cards[iid]) : undefined
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    // 一覧の中のカードと別の id にする（一覧を閉じたときに登録が消えないように）
    id: `pile:${iid ?? label}`,
    data: { iid },
    disabled: !iid || !canDrag,
  })
  return (
    <button
      type="button"
      ref={setNodeRef}
      className={`pile-btn ${isDragging ? 'pile-dragging' : ''}`}
      onClick={onClick}
      disabled={!count}
      {...(iid && canDrag ? { ...attributes, ...listeners } : {})}
    >
      <span className="zone-label">{label}</span>
      {img ? <img src={img} alt="" draggable={false} /> : <span className="card-slot" />}
      <b>{count}</b>
    </button>
  )
}

interface CardProps {
  s: GameState
  lang: NameLang
  onTap: (iid: string) => void
  onLong: (iid: string) => void
  onRightClick: (iid: string) => void
  onHover: (iid: string | null) => void
}

function CardFace({ s, c, lang }: { s: GameState; c: PlayCard; lang: NameLang }) {
  const d = s.defs[c.def]
  const img = imageOf(s, c)
  const name = displayName(d.card, lang, true)
  const overlay = lang !== 'en' && name !== d.card.frontName ? name : undefined
  return (
    <>
      {img ? (
        <img src={img} alt={name} draggable={false} loading="lazy" />
      ) : (
        <div className="noimg" style={{ background: bandColor(d.card) }}>
          {name}
        </div>
      )}
      {img && overlay && <span className="pt-name">{overlay}</span>}
      {c.counters > 0 && <span className="pt-counter">+{c.counters}</span>}
    </>
  )
}

function PlayCardView({ iid, noDrag, ...p }: CardProps & { iid: string; noDrag?: boolean }) {
  const c = p.s.cards[iid]
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: iid, disabled: noDrag })
  const press = useLongPress({
    onTap: () => p.onTap(iid),
    onLong: () => p.onLong(iid),
    onRightClick: () => p.onRightClick(iid),
  })
  const d = p.s.defs[c.def]
  const tax = d.commander ? commanderTax(p.s, iid) : 0
  return (
    <div className={`pt-slot ${c.tapped ? 'tapped' : ''}`}>
      <div
        ref={setNodeRef}
        className={`pt-card ${isDragging ? 'placeholder' : ''} ${noDrag ? 'no-drag' : ''}`}
        aria-label={displayName(d.card, p.lang)}
        onMouseEnter={() => p.onHover(iid)}
        onMouseLeave={() => p.onHover(null)}
        {...(noDrag ? { role: 'button', tabIndex: 0 } : { ...attributes, ...listeners })}
        {...press}
        onKeyDown={(e) => e.key === 'Enter' && p.onTap(iid)}
      >
        <CardFace s={p.s} c={c} lang={p.lang} />
        {tax > 0 && <span className="pt-tax">税+{tax}</span>}
      </div>
    </div>
  )
}

function CardMenu({
  s,
  iid,
  lang,
  apply,
  onZoom,
  onClose,
  onMoved,
}: {
  s: GameState
  iid: string
  /** 移動したとき（移動元のゾーン） */
  onMoved?: (from: Zone) => void
  lang: NameLang
  apply: (f: (s: GameState) => GameState) => void
  onZoom: () => void
  onClose: () => void
}) {
  const c = s.cards[iid]
  const d = s.defs[c.def]
  const zone = zoneOf(s, iid)!
  const img = imageOf(s, c)
  // 長押しで開いた直後に指を離したクリックでは閉じない
  const [openedAt] = useState(() => Date.now())
  const closeSoon = () => Date.now() - openedAt > 400 && onClose()
  const go = (to: Zone, pos?: 'top' | 'bottom') => {
    apply((g) => move(g, iid, to, pos))
    onClose()
    onMoved?.(zone)
  }
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={closeSoon}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="sheet-head">
          {img && <img src={img} alt="" onClick={onZoom} />}
          <div>
            <b>{displayName(d.card, lang)}</b>
            <div className="hint">
              {ZONE_LABELS[zone]}
              {d.card.manaCost && ` ・ ${d.card.manaCost.replace(/[{}]/g, '')}`}
            </div>
            <button type="button" className="ghost" onClick={onZoom}>
              拡大
            </button>
          </div>
          <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>

        {zone === 'battlefield' && (
          <div className="sheet-row">
            <button type="button" className="primary" onClick={() => (apply((g) => toggleTap(g, iid)), onClose())}>
              {c.tapped ? 'アンタップ' : 'タップ'}
            </button>
            <span className="counter-ctl">
              カウンター
              <button type="button" onClick={() => apply((g) => addCounter(g, iid, -1))} aria-label="カウンターを減らす">
                −
              </button>
              <b>{c.counters}</b>
              <button type="button" onClick={() => apply((g) => addCounter(g, iid, 1))} aria-label="カウンターを増やす">
                ＋
              </button>
            </span>
            {d.card.backImage && (
              <button type="button" onClick={() => apply((g) => flip(g, iid))}>
                裏返す
              </button>
            )}
          </div>
        )}
        {zone === 'battlefield' && (
          <div className="sheet-row">
            段を移す
            {(['creature', 'land', 'other'] as const)
              .filter((l) => l !== laneOf(s, iid))
              .map((l) => (
                <button key={l} type="button" onClick={() => (apply((g) => setLane(g, iid, l)), onClose())}>
                  {LANE_LABELS[l]}へ
                </button>
              ))}
          </div>
        )}

        {d.commander && (
          <div className="sheet-row">
            <span className="counter-ctl">
              統率者税 +{commanderTax(s, iid)}
              <button type="button" onClick={() => apply((g) => adjustCasts(g, iid, -1))} aria-label="統率者税を減らす">
                −
              </button>
              <button type="button" onClick={() => apply((g) => adjustCasts(g, iid, 1))} aria-label="統率者税を増やす">
                ＋
              </button>
            </span>
          </div>
        )}

        <div className="sheet-moves">
          {MOVE_TARGETS.filter(
            (t) => (t.zone !== zone || t.zone === 'library') && (t.zone !== 'command' || d.commander),
          ).map((t) => (
            <button key={t.label} type="button" onClick={() => go(t.zone, t.pos)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function LibraryMenu({
  s,
  apply,
  onView,
  onClose,
}: {
  s: GameState
  apply: (f: (s: GameState) => GameState) => void
  onView: (top?: number) => void
  onClose: () => void
}) {
  // 入力中は空欄や範囲外も許し、ボタンを押したときや入力欄を離れたときに 1〜ライブラリー枚数へ収める
  const maxN = Math.max(1, s.zones.library.length)
  const clamp = (v: number) => Math.min(maxN, Math.max(1, Math.floor(v) || 1))
  const [text, setText] = useState('3')
  const n = clamp(Number(text))
  const step = (d: number) => setText(String(clamp(n + d)))
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="sheet-head">
          <b>ライブラリー（{s.zones.library.length}枚）</b>
          <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        <div className="sheet-moves">
          <button type="button" className="primary" onClick={() => (apply((g) => draw(g, 1)), onClose())}>
            1枚引く
          </button>
          <button type="button" onClick={() => (apply((g) => shuffleLibrary(g)), onClose())}>
            シャッフル
          </button>
          <button type="button" onClick={() => onView()}>
            ライブラリーを探す
          </button>
          <button type="button" onClick={() => (apply((g) => mill(g, 1)), onClose())}>
            上から1枚を墓地へ
          </button>
        </div>
        <div className="sheet-row">
          上から
          <span className="stepper">
            <button type="button" onClick={() => step(-1)} disabled={n <= 1} aria-label="1枚減らす">
              −
            </button>
            <input
              type="text"
              inputMode="numeric"
              className="num-input"
              aria-label="枚数"
              value={text}
              onChange={(e) => setText(e.target.value.replace(/[^0-9０-９]/g, '').replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)))}
              onBlur={() => setText(String(n))}
              onFocus={(e) => e.target.select()}
            />
            <button type="button" onClick={() => step(1)} disabled={n >= maxN} aria-label="1枚増やす">
              ＋
            </button>
          </span>
          枚を
          <button type="button" onClick={() => onView(n)}>
            見る
          </button>
          <button type="button" onClick={() => (apply((g) => draw(g, n)), onClose())}>
            引く
          </button>
          <button type="button" onClick={() => (apply((g) => mill(g, n)), onClose())}>
            墓地へ
          </button>
        </div>
      </div>
    </div>
  )
}

function ZoneViewer({
  viewer,
  s,
  cardProps,
  onShuffle,
  onMoveRest,
  hidden,
  onClose,
}: {
  viewer: Viewer
  s: GameState
  cardProps: CardProps
  onShuffle: () => void
  /** 上から見ているカードの残りを、ランダムな順でまとめて動かす */
  onMoveRest: (ids: string[], to: Zone, pos?: 'top' | 'bottom') => void
  /** ドラッグ中は場が見えるように一覧を隠す */
  hidden: boolean
  onClose: () => void
}) {
  const list = s.zones[viewer.zone]
  const [rest, setRest] = useState(false)
  const searching = viewer.zone === 'library' && !viewer.ids
  // ライブラリーは上から順、墓地・追放は新しい順
  // 上からX枚を見ているときは、開いたときのカードのうち、まだ上のほうに残っているものだけ（下へ送ったら消える）
  const ids = useMemo(() => {
    if (viewer.zone !== 'library') return [...list].reverse()
    if (!viewer.ids) return [...list].sort(searchCompare(s, cardProps.lang))
    const n = viewer.ids.length
    return list.slice(0, n).filter((iid) => viewer.ids!.includes(iid))
  }, [list, viewer, s, cardProps.lang])
  const title =
    viewer.zone === 'library'
      ? viewer.top
        ? `ライブラリーの上から${viewer.top}枚（左が一番上）`
        : 'ライブラリー'
      : `${ZONE_LABELS[viewer.zone]}（左が新しい）`
  return (
    <div className={`modal-backdrop viewer-backdrop ${hidden ? 'drag-through' : ''}`} onClick={onClose}>
      <div
        className="modal zone-viewer"
        role="dialog"
        aria-modal
        onClick={(e) => {
          e.stopPropagation()
          // 上から見ているとき、カードやボタン以外の所をタップすると残りの行き先を選ぶ
          if (viewer.ids && ids.length && !(e.target as HTMLElement).closest('.pt-card, button, .rest-menu')) setRest(true)
        }}
      >
        <div className="sheet-head">
          <b>
            {title} {ids.length}枚
          </b>
          <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        {searching && <p className="hint">マナ総量順（土地は0）、同じマナ総量の中は色順に並べています。</p>}
        <p className="hint">
          カードをタップすると移動先を選べます。ドラッグで場の各領域へ動かすこともできます。
          {viewer.ids && ' 何もない所をタップすると、残りをまとめて動かせます。'}
        </p>
        <div className="viewer-cards">
          {ids.map((iid) => (
            <PlayCardView key={iid} iid={iid} {...cardProps} onTap={cardProps.onLong} />
          ))}
          {!ids.length && <p className="hint">カードがありません。</p>}
        </div>
        {viewer.ids && ids.length > 0 && (
          <div className="rest-menu">
            {!rest ? (
              <button type="button" onClick={() => setRest(true)}>
                残り{ids.length}枚をまとめて移動…
              </button>
            ) : (
              <>
                <span>残り{ids.length}枚をランダムな順で</span>
                <div className="sheet-moves">
                  {(
                    [
                      ['library', 'bottom', 'ライブラリーの下へ'],
                      ['library', 'top', 'ライブラリーの上へ'],
                      ['graveyard', undefined, '墓地へ'],
                      ['exile', undefined, '追放へ'],
                      ['hand', undefined, '手札へ'],
                    ] as const
                  ).map(([to, pos, label]) => (
                    <button key={label} type="button" onClick={() => onMoveRest(ids, to, pos)}>
                      {label}
                    </button>
                  ))}
                  <button type="button" className="ghost" onClick={() => setRest(false)}>
                    やめる
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {viewer.zone === 'library' && !viewer.top && (
          <div className="row">
            <button
              type="button"
              className="primary"
              onClick={() => {
                onShuffle()
                onClose()
              }}
            >
              シャッフルして閉じる
            </button>
            <button type="button" onClick={onClose}>
              そのまま閉じる
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function ZoomView({ s, c, lang, onClose }: { s: GameState; c: PlayCard; lang: NameLang; onClose: () => void }) {
  const d = s.defs[c.def]
  const [back, setBack] = useState(false)
  // 長押しで開いた直後に指を離したクリックでは閉じない
  const [openedAt] = useState(() => Date.now())
  const close = () => Date.now() - openedAt > 400 && onClose()
  // 戦場で裏返しているカードは裏面から見せる
  const showBack = back !== c.flipped && !!d.card.backImage
  const img = showBack ? d.card.backImage : (d.imageLarge ?? d.image)
  return (
    <div className="modal-backdrop zoom-backdrop" onClick={close}>
      <div className="zoom" onClick={(e) => e.stopPropagation()}>
        {img ? <img src={img} alt={displayName(d.card, lang)} onClick={close} /> : <p>{displayName(d.card, lang)}</p>}
        <div className="row">
          <span>{displayName(d.card, lang)}</span>
          {d.card.backImage && (
            <button type="button" onClick={() => setBack((b) => !b)}>
              {showBack ? '表面' : '裏面'}
            </button>
          )}
          <button type="button" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}

const TOKEN_LABEL: Record<TokenKind, string> = Object.fromEntries(TOKEN_KINDS.map((t) => [t.kind, t.label])) as Record<
  TokenKind,
  string
>

/** トークンの絵（画像は使わず、種類が分かる程度に描く） */
function TokenFace({ kind }: { kind: TokenKind }) {
  if (kind === 'treasure') {
    return (
      <div className="token-face treasure">
        <span className="token-type">トークン</span>
        <span className="token-gem" aria-hidden />
        <b>宝物</b>
      </div>
    )
  }
  return (
    <div className="token-face creature">
      <span className="token-type">トークン</span>
      <b className="token-pt">{kind}</b>
    </div>
  )
}

/** トークン置き場: 宝物を一番上に重ねた山。ドラッグで宝物を戦場へ、タップで一覧 */
function TokenPile({ canDrag, onClick }: { canDrag: boolean; onClick: () => void }) {
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: 'tokpile:pile',
    data: { tokenKind: 'treasure' } satisfies DragData,
    disabled: !canDrag,
  })
  return (
    <button
      type="button"
      ref={setNodeRef}
      className="pile-btn token-pile"
      onClick={onClick}
      aria-label="トークン（ドラッグで宝物を戦場へ、タップで一覧）"
      {...(canDrag ? { ...attributes, ...listeners } : {})}
    >
      <span className="zone-label">トークン</span>
      <span className="token-stack">
        {[...TOKEN_KINDS].reverse().map((t) => (
          <span key={t.kind} className="pt-card">
            <TokenFace kind={t.kind} />
          </span>
        ))}
      </span>
      <b>∞</b>
    </button>
  )
}

/** トークン置き場の一覧。タップで戦場へ1つ出す、ドラッグで好きな段へ */
function TokenBox({
  hidden,
  onAdd,
  onClose,
}: {
  hidden: boolean
  onAdd: (kind: TokenKind) => void
  onClose: () => void
}) {
  return (
    <div className={`modal-backdrop sheet-backdrop ${hidden ? 'drag-through' : ''}`} onClick={onClose}>
      <div className="sheet token-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="sheet-head">
          <b>トークン</b>
          <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        <p className="hint">タップで戦場に1つ出します（何度でも出せます）。ドラッグで段を選んで出すこともできます。</p>
        <div className="viewer-cards">
          {TOKEN_KINDS.map((t) => (
            <TokenSource key={t.kind} kind={t.kind} onAdd={onAdd} />
          ))}
        </div>
      </div>
    </div>
  )
}

function TokenSource({ kind, onAdd }: { kind: TokenKind; onAdd: (kind: TokenKind) => void }) {
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `tokpile:${kind}`,
    data: { tokenKind: kind } satisfies DragData,
  })
  return (
    <button
      type="button"
      ref={setNodeRef}
      className="pt-card token-source"
      onClick={() => onAdd(kind)}
      aria-label={`${TOKEN_LABEL[kind]}を戦場に出す`}
      {...attributes}
      {...listeners}
    >
      <TokenFace kind={kind} />
    </button>
  )
}

/** 戦場のトークン（同じ種類は1枚にまとめて数を出す） */
function TokenView({
  t,
  onTap,
  onDown,
}: {
  t: TokenStack
  onTap: (id: string) => void
  onDown: (id: string) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `tok:${t.id}`,
    data: { tokenId: t.id } satisfies DragData,
  })
  const press = useLongPress({ onTap: () => onTap(t.id), onLong: () => onDown(t.id), onRightClick: () => onDown(t.id) })
  return (
    <div className="pt-slot">
      <div
        ref={setNodeRef}
        className={`pt-card token ${isDragging ? 'placeholder' : ''}`}
        aria-label={`${TOKEN_LABEL[t.kind]} ${t.count}個（タップで増やす、長押し・右クリックで減らす）`}
        {...attributes}
        {...listeners}
        {...press}
      >
        <TokenFace kind={t.kind} />
        <span className="token-count">×{t.count}</span>
      </div>
    </div>
  )
}

/** 無色マナの記号 */
function ColorlessIcon() {
  return (
    <svg className="mana-icon" viewBox="0 0 20 20" aria-hidden>
      <circle cx="10" cy="10" r="9.5" fill="#cbc6c0" stroke="#0005" />
      <path d="M10 3.2 C11 7.6 12.4 9 16.8 10 C12.4 11 11 12.4 10 16.8 C9 12.4 7.6 11 3.2 10 C7.6 9 9 7.6 10 3.2Z" fill="#3a3734" />
    </svg>
  )
}

/** 浮きマナ: ライフと同じく−/＋。数字の長押し（タップ・右クリックも）で色ごとの内訳 */
function FloatingMana({
  total,
  colored,
  onUp,
  onDown,
  onOpen,
}: {
  total: number
  /** 色マナが浮いている色（数字の下に小さく出す） */
  colored: ManaColor[]
  onUp: () => void
  onDown: () => void
  onOpen: () => void
}) {
  const press = useLongPress({ onTap: onOpen, onLong: onOpen, onRightClick: onOpen })
  return (
    <div className="life floating-mana" aria-label="浮きマナ">
      <button type="button" onClick={onDown} disabled={!total} aria-label="浮きマナを1減らす">
        −
      </button>
      <button type="button" className="life-value mana-value" {...press} aria-label={`浮きマナ ${total}（長押しで色ごと）`}>
        <ColorlessIcon />
        {total}
        {colored.length > 0 && (
          <span className="mana-dots" aria-hidden>
            {colored.map((c) => (
              <i key={c} className={`ms-bg-${c.toLowerCase()}`} />
            ))}
          </span>
        )}
      </button>
      <button type="button" onClick={onUp} aria-label="浮きマナを1増やす">
        ＋
      </button>
    </div>
  )
}

const MANA_NAMES: Record<ManaColor, string> = { W: '白', U: '青', B: '黒', R: '赤', G: '緑', C: '無色' }

function ManaPanel({
  s,
  apply,
  onClose,
}: {
  s: GameState
  apply: (f: (s: GameState) => GameState) => void
  onClose: () => void
}) {
  // 長押しで開いた直後に指を離したクリックでは閉じない
  const [openedAt] = useState(() => Date.now())
  const closeSoon = () => Date.now() - openedAt > 400 && onClose()
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={closeSoon}>
      <div className="sheet mana-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="sheet-head">
          <b>
            浮きマナ 合計 {manaTotal(s.mana)}
          </b>
          <button type="button" className="ghost close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        <div className="mana-rows">
          {MANA_COLORS.map((c) => (
            <div key={c} className="mana-row">
              <span className={`ms ${c.toLowerCase()}`}>{c === 'C' ? '◇' : c}</span>
              <span className="mana-name">{MANA_NAMES[c]}</span>
              <button type="button" onClick={() => apply((g) => adjustMana(g, c, -1))} aria-label={`${MANA_NAMES[c]}を減らす`}>
                −
              </button>
              <b>{s.mana?.[c] ?? 0}</b>
              <button type="button" onClick={() => apply((g) => adjustMana(g, c, 1))} aria-label={`${MANA_NAMES[c]}を増やす`}>
                ＋
              </button>
            </div>
          ))}
        </div>
        <div className="sheet-row">
          <button type="button" onClick={() => apply(clearMana)} disabled={!manaTotal(s.mana)}>
            すべて0にする
          </button>
          <span className="hint">次のターンに進むと0に戻ります。</span>
        </div>
      </div>
    </div>
  )
}
