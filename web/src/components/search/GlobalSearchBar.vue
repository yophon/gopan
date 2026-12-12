<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import { Close, Folder, Search } from '@element-plus/icons-vue'

import { request } from '@/api/client'
import { NodeDocument } from '@/api/gen/graphql'
import { searchKeyword } from '@/utils/search'
import { buildSearchQuery, isImeEnter, searchScopeFolder } from '@/utils/globalSearch'

/**
 * 统一搜索框(主区顶栏):文件、消息、便签一起搜,回车进 /search。
 * 在某个文件夹里时默认只搜这个文件夹,框里有个「在 xx 中」的小标记,点掉(或空框里按退格)就搜全部。
 * 快捷键(/、Ctrl+K)由 AppShell 接,调这里暴露的 focus()。
 */
const props = withDefaults(defineProps<{ autofocus?: boolean }>(), { autofocus: false })
const emit = defineEmits<{
  (e: 'submitted'): void
  (e: 'escape'): void
}>()

const route = useRoute()
const router = useRouter()

const keyword = ref(route.path === '/search' ? searchKeyword(route.query) : '')
// 在搜索页:框里跟着地址里的关键词;离开搜索页:清空,免得旧词挂在别的文件夹上
watch(
  () => [route.path, route.query] as const,
  ([path, query], old) => {
    if (path === '/search') keyword.value = searchKeyword(query)
    else if (old?.[0] === '/search') keyword.value = ''
  },
)

// ---------- 文件夹范围 ----------

const folder = computed(() => searchScopeFolder(route.name, route.params))
const scopeOn = ref(true)
watch(folder, () => (scopeOn.value = true))
const scoped = computed(() => !!folder.value && scopeOn.value)

// 和文件页的面包屑同一个 key、同一个形状:缓存共用,不多打请求
const crumbs = useQuery({
  queryKey: ['breadcrumb', folder],
  queryFn: async (): Promise<{ id: string; name: string }[]> => {
    const chain: { id: string; name: string }[] = []
    let cur: string | null = folder.value ?? null
    while (cur) {
      const res = await request(NodeDocument, { id: cur })
      chain.unshift({ id: res.node.id, name: res.node.name })
      cur = res.node.parentId ?? null
    }
    return chain
  },
  enabled: computed(() => !!folder.value),
})
const scopeName = computed(() => crumbs.data.value?.at(-1)?.name ?? '当前文件夹')

function dropScope() {
  scopeOn.value = false
  focus()
}

// ---------- 输入 ----------

const inputRef = ref<{ focus: () => void; blur: () => void } | null>(null)
const focused = ref(false)

function focus() {
  inputRef.value?.focus()
}

function submit() {
  const query = buildSearchQuery({
    keyword: keyword.value,
    currentPath: route.path,
    currentQuery: route.query,
    folder: scoped.value ? folder.value : undefined,
  })
  if (!query) return
  void router.push({ path: '/search', query })
  inputRef.value?.blur()
  emit('submitted')
}

function onKeydown(e: Event | KeyboardEvent) {
  const ev = e as KeyboardEvent
  if (ev.key === 'Enter') {
    // 输入法选词上屏的回车不算提交
    if (isImeEnter(ev)) return
    ev.preventDefault()
    submit()
  } else if (ev.key === 'Escape') {
    inputRef.value?.blur()
    emit('escape')
  } else if (ev.key === 'Backspace' && !keyword.value && scoped.value && !isImeEnter(ev)) {
    scopeOn.value = false
  }
}

onMounted(() => {
  if (props.autofocus) focus()
})

defineExpose({ focus })
</script>

<template>
  <div class="gsearch" :class="{ focused }" role="search">
    <el-input
      ref="inputRef"
      v-model="keyword"
      class="gsearch-input"
      placeholder="搜索文件、消息、便签"
      aria-label="搜索文件、消息、便签"
      clearable
      enterkeyhint="search"
      @keydown="onKeydown"
      @focus="focused = true"
      @blur="focused = false"
    >
      <template #prefix>
        <el-icon class="gsearch-icon"><Search /></el-icon>
        <span v-if="scoped" class="scope-chip" :title="`只搜「${scopeName}」里的(含子文件夹)`">
          <el-icon class="scope-folder"><Folder /></el-icon>
          <span class="scope-name">{{ scopeName }}</span>
          <button
            type="button"
            class="scope-x"
            title="改为搜索全部"
            aria-label="改为搜索全部"
            @mousedown.prevent
            @click.stop="dropScope"
          >
            <el-icon><Close /></el-icon>
          </button>
        </span>
      </template>
      <template v-if="!keyword" #suffix><kbd class="gsearch-kbd" title="按 / 或 Ctrl+K 搜索">/</kbd></template>
    </el-input>
  </div>
</template>

<style scoped>
.gsearch {
  flex: 1;
  min-width: 0;
  max-width: 520px;
}
.gsearch-input {
  --el-input-height: 34px;
}
.gsearch-input :deep(.el-input__wrapper) {
  padding: 0 10px;
  border-radius: 8px;
  background: var(--gp-panel);
  box-shadow: none;
  transition: background-color 0.12s, box-shadow 0.12s;
}
.gsearch-input :deep(.el-input__wrapper:hover) {
  box-shadow: 0 0 0 1px var(--el-border-color) inset;
}
.gsearch-input :deep(.el-input__wrapper.is-focus) {
  background: var(--el-bg-color);
  box-shadow: 0 0 0 1px var(--gp-ink) inset;
}
.gsearch-input :deep(.el-input__prefix-inner) {
  align-items: center;
  gap: 6px;
}
.gsearch-icon {
  color: var(--gp-ink-3);
  font-size: 15px;
}
.scope-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 160px;
  height: 22px;
  padding: 0 2px 0 6px;
  border-radius: 5px;
  background: var(--gp-panel-2);
  color: var(--gp-ink-2);
  font-size: 12px;
  line-height: 22px;
}
.focused .scope-chip {
  background: var(--gp-panel);
}
.scope-folder {
  flex: none;
  font-size: 12px;
}
.scope-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.scope-x {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--gp-ink-3);
  font-size: 11px;
  cursor: pointer;
}
.scope-x:hover {
  background: var(--el-fill-color-darker);
  color: var(--gp-ink);
}
.scope-x:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: 0;
}
.gsearch-kbd {
  padding: 0 5px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  font: 11px/16px var(--gp-font);
  color: var(--el-text-color-placeholder);
}
@media (hover: none) {
  .gsearch-kbd {
    display: none;
  }
}
@media (max-width: 767px) {
  .gsearch {
    max-width: none;
  }
  .gsearch-input {
    --el-input-height: 36px;
  }
  .scope-chip {
    max-width: 110px;
  }
}
</style>
