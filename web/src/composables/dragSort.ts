import { computed, reactive } from 'vue'

/**
 * 平铺列表按住把手上下拖换位置(鼠标、手指都行;做法和便签的拖动一样,只是没有层级)。
 * 行用 setEl 登记,把手上接 down / move / up,每行的 transform 用 shift(i);放下且位置变了才回调 onMove。
 */
export function useDragSort(onMove: (from: number, to: number) => void) {
  const els: HTMLElement[] = []
  const drag = reactive({ from: -1, to: -1, dy: 0, height: 0 })
  let startY = 0
  let mids: number[] = []

  function setEl(i: number, el: unknown) {
    if (el) els[i] = el as HTMLElement
  }

  /** count:现在列表有几行(筛选会换掉行时给,多登记的不算) */
  function down(i: number, e: PointerEvent, count?: number) {
    if (e.button !== 0) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    if (count !== undefined && els.length > count) els.length = count
    // 列表变短后,后面登记过的行已经不在页面上了
    const live = els.findIndex((el) => !el?.isConnected)
    if (live >= 0) els.length = live
    mids = els.map((el) => {
      const r = el.getBoundingClientRect()
      return r.top + r.height / 2
    })
    drag.height = els[i]?.getBoundingClientRect().height ?? 0
    drag.from = drag.to = i
    drag.dy = 0
    startY = e.clientY
  }

  function move(e: PointerEvent) {
    if (drag.from < 0) return
    drag.dy = e.clientY - startY
    const y = mids[drag.from]! + drag.dy
    let to = 0
    mids.forEach((m, j) => {
      if (j !== drag.from && m < y) to++
    })
    drag.to = to
  }

  function up() {
    if (drag.from < 0) return
    const { from, to } = drag
    drag.from = drag.to = -1
    drag.dy = 0
    if (to !== from) onMove(from, to)
  }

  /** 拖着的那行跟着手走,经过的行让位 */
  function shift(j: number): string | undefined {
    const { from, to, dy, height } = drag
    if (from < 0) return undefined
    if (j === from) return `translateY(${dy}px)`
    if (from < j && j <= to) return `translateY(${-height}px)`
    if (to <= j && j < from) return `translateY(${height}px)`
    return 'translateY(0)'
  }

  return { setEl, down, move, up, shift, dragging: computed(() => drag.from >= 0), drag }
}

/** 把 from 那一项挪到 to(放下后的位置) */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list]
  const [x] = out.splice(from, 1)
  out.splice(to, 0, x!)
  return out
}
