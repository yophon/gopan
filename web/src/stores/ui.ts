import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

import { parseDensity, type Density } from '@/components/nodes/nodeDisplay'

export { parseDensity, type Density }

export type ViewMode = 'list' | 'grid'

const VIEW_KEY = 'gopan_ui_view'
const DENSITY_KEY = 'gopan_ui_density'
const DETAIL_PIN_KEY = 'gopan_ui_detail_pinned'

/** localStorage 里的视图偏好:只认 'grid',其余(含脏值)一律回落到 list */
export function parseViewMode(raw: unknown): ViewMode {
  return raw === 'grid' ? 'grid' : 'list'
}

/** 文件列表疏密(紧凑 / 标准 / 宽松)的显示名;解析与尺寸见 nodeDisplay */
export const densityLabels: Record<Density, string> = { compact: '紧凑', standard: '标准', comfortable: '宽松' }

function load<T>(key: string, parse: (raw: unknown) => T): T {
  try {
    return parse(localStorage.getItem(key))
  } catch {
    // 隐私模式/禁用存储:不记住偏好即可,不影响使用
    return parse(null)
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 同上,写不进去就算了
  }
}

export const useUiStore = defineStore('ui', () => {
  /** 文件列表的形态(列表 / 网格),手机与桌面共用 */
  const viewMode = ref<ViewMode>(load(VIEW_KEY, parseViewMode))
  /** 列表疏密,手机与桌面共用 */
  const density = ref<Density>(load(DENSITY_KEY, parseDensity))
  /** 宽屏把详情固定在右侧,跟着选中项走 */
  const detailPinned = ref<boolean>(load(DETAIL_PIN_KEY, (raw) => raw === '1'))
  /** 触屏多选态:桌面单击就是选中,手机靠它把卡片点击切成勾选 */
  const selectionMode = ref(false)

  watch(viewMode, (mode) => save(VIEW_KEY, mode))
  watch(density, (d) => save(DENSITY_KEY, d))
  watch(detailPinned, (on) => save(DETAIL_PIN_KEY, on ? '1' : '0'))

  function toggleViewMode() {
    viewMode.value = viewMode.value === 'grid' ? 'list' : 'grid'
  }

  return { viewMode, density, detailPinned, selectionMode, toggleViewMode }
})
