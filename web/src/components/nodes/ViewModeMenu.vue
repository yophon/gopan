<script setup lang="ts">
import { computed } from 'vue'
import { Check, Grid, List } from '@element-plus/icons-vue'

import { densityLabels, useUiStore, type Density } from '@/stores/ui'
import { viewCommand } from '@/utils/driveChrome'

/**
 * 文件页的「显示方式」下拉:列表 / 网格,下面接紧凑 / 标准 / 宽松。
 * 桌面工具栏和手机工具栏共用这一份;触发按钮的 class 等属性透传到按钮上。
 */
defineOptions({ inheritAttrs: false })

const ui = useUiStore()
const densityOptions = Object.entries(densityLabels) as [Density, string][]
const label = computed(() => `显示方式:${ui.viewMode === 'grid' ? '网格' : '列表'} · ${densityLabels[ui.density]}`)

function onCommand(cmd: string) {
  const next = viewCommand(cmd)
  if (next.view) ui.viewMode = next.view
  if (next.density) ui.density = next.density
}
</script>

<template>
  <el-dropdown trigger="click" @command="onCommand">
    <el-button v-bind="$attrs" :icon="ui.viewMode === 'grid' ? Grid : List" :title="label" :aria-label="label" />
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item command="view:list" :icon="List">
          <span class="more-label">列表</span><el-icon v-if="ui.viewMode === 'list'" class="dd-check"><Check /></el-icon>
        </el-dropdown-item>
        <el-dropdown-item command="view:grid" :icon="Grid">
          <span class="more-label">网格</span><el-icon v-if="ui.viewMode === 'grid'" class="dd-check"><Check /></el-icon>
        </el-dropdown-item>
        <el-dropdown-item v-for="([d, text], i) in densityOptions" :key="d" :command="`density:${d}`" :divided="i === 0">
          <span class="more-label">{{ text }}</span><el-icon v-if="ui.density === d" class="dd-check"><Check /></el-icon>
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>
