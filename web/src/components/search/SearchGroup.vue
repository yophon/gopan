<script setup lang="ts">
import type { Component } from 'vue'
import { ArrowRight, Refresh } from '@element-plus/icons-vue'

import type { SourceState } from '@/composables/searchSource'

/**
 * 统一搜索里的一组结果(doc/47):搜着、失败(带重试)、说明、没找到、结果和「加载更多」都在这里,
 * 各组各管各的,一组失败不影响别的组。有 title 是「全部」里的一组(带标题和「查看全部」),没有是单个标签页。
 */
withDefaults(
  defineProps<{
    state: SourceState<unknown>
    /** 显示出来的条数(内容、便签去重合并以后的) */
    count: number
    title?: string
    icon?: Component
    /** 标题旁的数 */
    countText?: string
    emptyText?: string
    /** 「全部」里还有没露出来的:显示「查看全部」 */
    viewAll?: boolean
    /** 显示「加载更多」 */
    paged?: boolean
  }>(),
  { title: '', icon: undefined, countText: '', emptyText: '没有找到', viewAll: false, paged: false },
)

const emit = defineEmits<{
  (e: 'retry'): void
  (e: 'more'): void
  (e: 'view-all'): void
}>()
</script>

<template>
  <section class="search-group" :class="{ titled: !!title }">
    <header v-if="title" class="sg-head">
      <el-icon v-if="icon" class="sg-icon"><component :is="icon" /></el-icon>
      <span class="sg-title">{{ title }}</span>
      <span v-if="countText && state.status === 'ready'" class="sg-count">{{ countText }}</span>
      <el-button v-if="viewAll && state.status === 'ready'" link type="primary" size="small" class="sg-all" @click="emit('view-all')">
        查看全部<el-icon class="el-icon--right"><ArrowRight /></el-icon>
      </el-button>
    </header>

    <div v-if="state.status === 'loading'" class="sg-loading" aria-busy="true">
      <el-skeleton :rows="title ? 1 : 4" animated />
    </div>

    <div v-else-if="state.status === 'error'" class="sg-error" role="alert">
      <span class="sg-error-text">{{ state.error }}</span>
      <el-button size="small" :icon="Refresh" @click="emit('retry')">重试</el-button>
    </div>

    <template v-else-if="count === 0">
      <p v-if="state.notice" class="sg-notice">{{ state.notice }}</p>
      <p v-else-if="title" class="sg-notice">{{ emptyText }}</p>
      <el-empty v-else :description="emptyText" :image-size="80">
        <slot name="empty" />
      </el-empty>
      <div v-if="paged && state.hasMore" class="sg-more">
        <el-button :loading="state.loadingMore" @click="emit('more')">接着找</el-button>
      </div>
    </template>

    <template v-else>
      <slot />
      <p v-if="state.notice" class="sg-notice sg-notice-after">{{ state.notice }}</p>
      <div v-if="paged && state.hasMore" class="sg-more">
        <el-button :loading="state.loadingMore" @click="emit('more')">加载更多</el-button>
      </div>
      <div v-if="state.error" class="sg-error sg-error-more" role="alert">
        <span class="sg-error-text">{{ state.error }}</span>
        <el-button link type="primary" size="small" @click="emit('retry')">重试</el-button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.search-group.titled {
  padding: 4px 0 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  margin-bottom: 8px;
}
.sg-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  font-size: 14px;
  font-weight: 600;
}
.sg-icon {
  color: var(--el-text-color-secondary);
}
.sg-count {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.sg-all {
  margin-left: auto;
}
.sg-loading {
  padding: 8px 4px;
}
.sg-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 8px;
  font-size: 13px;
  color: var(--el-color-danger);
}
.sg-error-more {
  justify-content: center;
  padding: 0 0 12px;
}
.sg-notice {
  margin: 0;
  padding: 8px 4px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.sg-notice-after {
  font-size: 12px;
}
.sg-more {
  display: flex;
  justify-content: center;
  padding: 16px;
}
</style>
