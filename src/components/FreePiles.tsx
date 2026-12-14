import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useMemo, useRef, useState } from 'react'
import { addPile, removePile, renamePile, saveLayout } from '../lib/freeLayout'
import type { Group, NameLang } from '../lib/grouping'
import type { DeckCardView } from '../lib/types'
import { cardHandlers, GroupHeaderStatic, PileCardFace, TextPileFace, type ViewProps } from './views'

type Layout = Record<string, number[]>

function layoutOf(groups: Group[]): Layout {
  const out: Layout = {}
  for (const g of groups) if (g.movable) out[g.key] = g.cards.map((v) => v.id!)
  return out
}

// 空のパイルや列の余白にも落とせるよう、ポインター位置を優先して判定する
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  if (hits.length) {
    const card = hits.find((h) => typeof h.id === 'number')
    return card ? [card] : hits
  }
  return closestCenter(args)
}

/** 自由配置: カードをドラッグして列の間・列の中を自由に動かす */
export function FreePiles(p: ViewProps & { deckId: string; mode: 'pile' | 'textpile' }) {
  const serverLayout = useMemo(() => layoutOf(p.groups), [p.groups])
  const [layout, setLayout] = useState<Layout>(serverLayout)
  const [activeId, setActiveId] = useState<number | null>(null)
  const lastDragEnd = useRef(0)

  // ドラッグ中でなければ保存済みの配置に合わせる
  useEffect(() => {
    if (activeId === null) setLayout(serverLayout)
  }, [serverLayout, activeId])

  const views = useMemo(() => new Map(p.groups.flatMap((g) => g.cards).map((v) => [v.id!, v])), [p.groups])
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // スマホは長押しでつかむ（すぐ動かすとスクロールになる）
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
  )

  const containerOf = (id: number | string): string | undefined => {
    if (typeof id === 'string') return id in layout ? id : undefined
    return Object.keys(layout).find((k) => layout[k].includes(id))
  }

  function onDragStart(e: DragStartEvent) {
    setActiveId(e.active.id as number)
    p.onHover(null)
  }

  function onDragOver(e: DragOverEvent) {
    const { active, over } = e
    if (!over) return
    const from = containerOf(active.id as number)
    const to = containerOf(over.id as number | string)
    if (!from || !to || from === to) return
    setLayout((l) => {
      const src = l[from].filter((id) => id !== active.id)
      const dst = [...l[to]]
      const overIndex = typeof over.id === 'number' ? dst.indexOf(over.id) : -1
      dst.splice(overIndex >= 0 ? overIndex : dst.length, 0, active.id as number)
      return { ...l, [from]: src, [to]: dst }
    })
  }

  async function onDragEnd(e: DragEndEvent) {
    const { active, over } = e
    lastDragEnd.current = Date.now()
    let next = layout
    const c = containerOf(active.id as number)
    if (over && c && typeof over.id === 'number' && layout[c].includes(over.id)) {
      const from = layout[c].indexOf(active.id as number)
      const to = layout[c].indexOf(over.id)
      if (from !== to) next = { ...layout, [c]: arrayMove(layout[c], from, to) }
    }
    setLayout(next)
    setActiveId(null)
    await saveLayout(p.deckId, next, [...views.values()])
  }

  const viewProps: ViewProps = {
    ...p,
    // ドラッグ直後のクリックで拡大表示が開かないようにする
    onSelect: (v) => Date.now() - lastDragEnd.current > 250 && p.onSelect(v),
  }
  const active = activeId !== null ? views.get(activeId) : undefined
  const Face = p.mode === 'pile' ? PileCardFace : TextPileFace

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null)
        setLayout(serverLayout)
      }}
    >
      <div className={`columns free ${p.mode === 'textpile' ? 'text' : ''}`}>
        {p.groups.map((g) =>
          g.movable ? (
            <FreeColumn
              key={g.key}
              g={g}
              ids={layout[g.key] ?? []}
              views={views}
              deckId={p.deckId}
              mode={p.mode}
              p={viewProps}
            />
          ) : (
            <StaticColumn key={g.key} g={g} mode={p.mode} p={viewProps} />
          ),
        )}
        <section className="column add-pile">
          <button type="button" onClick={() => addPile(p.deckId, '新しいパイル')}>
            ＋ パイルを追加
          </button>
        </section>
      </div>
      <DragOverlay dropAnimation={null}>
        {active && (
          <div className={p.mode === 'pile' ? 'pile-card dragging' : 'tpile-item dragging'}>
            <Face v={active} lang={p.lang} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function StaticColumn({ g, mode, p }: { g: Group; mode: 'pile' | 'textpile'; p: ViewProps }) {
  const Face = mode === 'pile' ? PileCardFace : TextPileFace
  return (
    <section className="column">
      <GroupHeaderStatic g={g} />
      <div className={mode === 'pile' ? 'pile' : 'tpile'}>
        {g.cards.map((v) => (
          <div key={v.id} className={mode === 'pile' ? 'pile-card' : 'tpile-item'} {...cardHandlers(v, p)}>
            <Face v={v} lang={p.lang} />
          </div>
        ))}
      </div>
    </section>
  )
}

function FreeColumn({
  g,
  ids,
  views,
  deckId,
  mode,
  p,
}: {
  g: Group
  ids: number[]
  views: Map<number, DeckCardView>
  deckId: string
  mode: 'pile' | 'textpile'
  p: ViewProps
}) {
  const { setNodeRef, isOver } = useDroppable({ id: g.key })
  const count = ids.reduce((a, id) => a + (views.get(id)?.qty ?? 0), 0)
  const unsorted = g.key.startsWith('__')
  return (
    <section className={`column ${isOver ? 'drop-over' : ''}`}>
      <h3 className="group-head">
        {unsorted ? (
          g.label
        ) : (
          <input
            className="pile-name"
            defaultValue={g.label}
            key={g.label}
            aria-label="パイル名"
            onBlur={(e) => {
              const n = e.target.value.trim()
              if (n && n !== g.label) renamePile(deckId, g.key, n)
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        )}
        <span className="group-count">
          {count}
          {!unsorted && ids.length === 0 && (
            <button type="button" className="ghost pile-del" aria-label="パイルを削除" onClick={() => removePile(deckId, g.key)}>
              ×
            </button>
          )}
        </span>
      </h3>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className={`${mode === 'pile' ? 'pile' : 'tpile'} drop-zone`}>
          {ids.map((id) => {
            const v = views.get(id)
            return v ? <SortableCard key={id} v={v} lang={p.lang} mode={mode} p={p} /> : null
          })}
        </div>
      </SortableContext>
    </section>
  )
}

function SortableCard({
  v,
  lang,
  mode,
  p,
}: {
  v: DeckCardView
  lang: NameLang
  mode: 'pile' | 'textpile'
  p: ViewProps
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: v.id! })
  const Face = mode === 'pile' ? PileCardFace : TextPileFace
  return (
    <div
      ref={setNodeRef}
      className={`${mode === 'pile' ? 'pile-card' : 'tpile-item'} ${isDragging ? 'placeholder' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...cardHandlers(v, p)}
      {...attributes}
      {...listeners}
    >
      <Face v={v} lang={lang} />
    </div>
  )
}
