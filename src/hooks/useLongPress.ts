import { useRef } from 'react'

/**
 * タップ（クリック）と長押しを分ける。長押しした後のクリックは無視する。
 * マウスの右クリックは onRightClick に渡す（タッチの長押しで出るメニューは抑える）。
 */
export function useLongPress(opts: { onTap: () => void; onLong: () => void; onRightClick?: () => void; ms?: number }) {
  const timer = useRef<number | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)

  const clear = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    start.current = null
  }

  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      fired.current = false
      start.current = { x: e.clientX, y: e.clientY }
      // マウスはドラッグに使うので、長押しはタッチとペンだけ
      if (e.pointerType === 'mouse') return
      timer.current = window.setTimeout(() => {
        fired.current = true
        opts.onLong()
      }, opts.ms ?? 450)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clear()
    },
    onPointerUp: clear,
    // 長押しで開いた画面に、指を離したときのクリックが届かないようにする
    onTouchEnd: (e: React.TouchEvent) => {
      if (fired.current && e.cancelable) e.preventDefault()
    },
    onPointerCancel: clear,
    onPointerLeave: clear,
    onClick: () => {
      if (fired.current) {
        fired.current = false
        return
      }
      opts.onTap()
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      // タッチの長押しでも contextmenu が来るので、長押し中・直後は無視する
      if (timer.current !== undefined || fired.current) return
      opts.onRightClick?.()
    },
  }
}
