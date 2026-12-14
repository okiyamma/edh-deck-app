import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useMemo, useRef, useState } from 'react'
import { updateDeckCard } from '../lib/deckEdit'
import { emptyBoardGroups, planGroupMove, TAG_PREFIX, type Group, type GroupBy } from '../lib/grouping'
import type { DeckCardView } from '../lib/types'
import { cardHandlers, GroupHeader, PileCardFace, TextPileFace, type ViewProps } from './views'

const NEW_TAG = '__newtag'

/**
 * グループ分け表示のパイル。カードを別のグループへドラッグすると、そのグループの値に付け替える
 * （タグ分けならタグ、統率者・サイド・検討中の列なら区分）。
 */
export function DragPiles(p: ViewProps & { mode: 'pile' | 'textpile'; groupBy: GroupBy }) {
  const [active, setActive] = useState<{ v: DeckCardView; from: string } | null>(null)
  const lastDragEnd = useRef(0)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
  )
  const groupOfCard = useMemo(() => {
    const m = new Map<number, string>()
    for (const g of p.groups) for (const v of g.cards) m.set(v.id!, g.key)
    return m
  }, [p.groups])

  const canDrop = (to: string) => {
    if (!active) return false
    if (to === NEW_TAG) return true
    return planGroupMove(active.v, active.from, to, p.groupBy) !== null
  }

  function onDragStart(e: DragStartEvent) {
    const v = e.active.data.current?.v as DeckCardView
    setActive({ v, from: groupOfCard.get(v.id!) ?? '' })
    p.onHover(null)
  }

  async function onDragEnd(e: DragEndEvent) {
    lastDragEnd.current = Date.now()
    const cur = active
    setActive(null)
    if (!cur || !e.over) return
    let to = String(e.over.id)
    if (to === NEW_TAG) {
      const name = window.prompt('新しいタグの名前')?.trim().replace(/^#/, '')
      if (!name) return
      to = TAG_PREFIX + name
    }
    const changes = planGroupMove(cur.v, cur.from, to, p.groupBy)
    if (changes) await updateDeckCard(cur.v, changes)
  }

  const viewProps: ViewProps = {
    ...p,
    onSelect: (v) => Date.now() - lastDragEnd.current > 250 && p.onSelect(v),
  }
  const Face = p.mode === 'pile' ? PileCardFace : TextPileFace

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
    >
      <div className={`columns ${p.mode === 'textpile' ? 'text' : ''} ${active ? 'dragging-any' : ''}`}>
        {[...p.groups, ...(active ? emptyBoardGroups(p.groups) : [])].map((g) => (
          <DropColumn key={g.key} g={g} mode={p.mode} p={viewProps} enabled={canDrop(g.key)} />
        ))}
        {p.groupBy === 'tag' && active && <NewTagColumn />}
      </div>
      <DragOverlay dropAnimation={null}>
        {active && (
          <div className={p.mode === 'pile' ? 'pile-card dragging' : 'tpile-item dragging'}>
            <Face v={active.v} lang={p.lang} identity={p.identity} showSubTags={p.showSubTags} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function NewTagColumn() {
  const { setNodeRef, isOver } = useDroppable({ id: NEW_TAG })
  return (
    <section className={`column new-tag ${isOver ? 'drop-over' : ''}`}>
      <div ref={setNodeRef} className="drop-zone new-tag-zone">
        ここに落とすと新しいタグを付けます
      </div>
    </section>
  )
}

function DropColumn({
  g,
  mode,
  p,
  enabled,
}: {
  g: Group
  mode: 'pile' | 'textpile'
  p: ViewProps
  enabled: boolean
}) {
  const { setNodeRef, isOver } = useDroppable({ id: g.key, disabled: !enabled })
  return (
    <section ref={setNodeRef} className={`column ${enabled ? 'can-drop' : ''} ${enabled && isOver ? 'drop-over' : ''}`}>
      <GroupHeader g={g} />
      <div className={`${mode === 'pile' ? 'pile' : 'tpile'} drop-zone`}>
        {g.cards.map((v) => (
          <DraggableCard key={v.id} v={v} mode={mode} p={p} />
        ))}
      </div>
    </section>
  )
}

function DraggableCard({ v, mode, p }: { v: DeckCardView; mode: 'pile' | 'textpile'; p: ViewProps }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: v.id!, data: { v } })
  const Face = mode === 'pile' ? PileCardFace : TextPileFace
  return (
    <div
      ref={setNodeRef}
      className={`${mode === 'pile' ? 'pile-card' : 'tpile-item'} ${isDragging ? 'placeholder' : ''}`}
      {...cardHandlers(v, p)}
      {...attributes}
      {...listeners}
    >
      <Face v={v} lang={p.lang} identity={p.identity} showSubTags={p.showSubTags} />
    </div>
  )
}
