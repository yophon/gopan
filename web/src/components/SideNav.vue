<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import {
  ArrowRight,
  Cellphone,
  ChatDotRound,
  Clock,
  Collection,
  Connection,
  Delete,
  Folder,
  Key,
  Lock,
  Memo,
  Notebook,
  Monitor,
  Operation,
  PieChart,
  Scissor,
  Setting,
  Share,
  Star,
  SwitchButton,
  User,
} from '@element-plus/icons-vue'

import BrandLogo from '@/components/BrandLogo.vue'
import { request } from '@/api/client'
import { MeDocument } from '@/api/gen/graphql'
import { useAuthStore } from '@/stores/auth'
import { formatBytes } from '@/utils/format'
import { useThemeMode, type ThemeMode } from '@/composables/themeMode'
import { desktopWindow, invokeDesktop } from '@/desktop/bridge'

/**
 * 侧栏内容。桌面直接放进 el-aside,手机放进 el-drawer ——
 * 两处共用这一份,避免菜单与账户操作两个版本漂移。
 * 导航完成后 emit('navigate'),由 AppShell 决定要不要关抽屉。
 * 搜索、助手、通知在主区顶栏(AppShell),这里只管导航、容量和账户。
 */
const emit = defineEmits<{
  (e: 'navigate'): void
  (e: 'open-dav'): void
  (e: 'open-mcp'): void
  (e: 'open-pwd'): void
  (e: 'logout'): void
}>()

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

// ---------- 配额 ----------
// 与 AppShell 无关的独立订阅:vue-query 按 key 共享缓存,这里不会多打一次请求
const { data: meData } = useQuery({
  queryKey: ['me'],
  queryFn: () => request(MeDocument),
})
const me = computed(() => meData.value?.me ?? null)
const quotaPercent = computed(() => {
  if (!me.value || me.value.quotaBytes <= 0) return 0
  return Math.min(100, Math.round((me.value.usedBytes / me.value.quotaBytes) * 100))
})
const quotaLevel = computed(() => (quotaPercent.value >= 90 ? 'danger' : quotaPercent.value >= 70 ? 'warning' : ''))

// ---------- 导航:分四组 ----------

interface NavItem {
  to: string
  label: string
  icon: Component
}

const groups = computed<{ title: string; items: NavItem[] }[]>(() => [
  {
    title: '文件',
    items: [
      { to: '/drive', label: '我的文件', icon: Folder },
      { to: '/recent', label: '最近', icon: Clock },
      { to: '/starred', label: '收藏', icon: Star },
      { to: '/trash', label: '回收站', icon: Delete },
    ],
  },
  {
    title: '个人',
    items: [
      { to: '/chat', label: '传输助手', icon: ChatDotRound },
      { to: '/notes', label: '便签', icon: Notebook },
      { to: '/shares', label: '我的分享', icon: Share },
    ],
  },
  {
    title: '阅读',
    items: [
      { to: '/feeds', label: '订阅', icon: Collection },
      { to: '/clips', label: '剪藏', icon: Scissor },
    ],
  },
  {
    title: '管理',
    items: [
      { to: '/rules', label: '自动规则', icon: Operation },
      { to: '/activity', label: '动态', icon: Memo },
      { to: '/space', label: '空间分析', icon: PieChart },
      ...(me.value?.isAdmin ? [{ to: '/admin', label: '管理', icon: Setting }] : []),
    ],
  },
])

function isActive(to: string): boolean {
  return route.path === to || route.path.startsWith(`${to}/`)
}

// ---------- 账户菜单:外观、我的账号、登录设备、接入凭证、改密码、退出 ----------

const { mode: themeMode, setMode: setThemeMode } = useThemeMode()
const themeOptions: { label: string; value: ThemeMode }[] = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
]
const accountOpen = ref(false)

function accountAction(action: () => void) {
  accountOpen.value = false
  action()
}

function goDevices() {
  void router.push('/devices')
  emit('navigate')
}

function goAccount() {
  void router.push('/account')
  emit('navigate')
}
</script>

<template>
  <div class="side-nav">
    <div class="brand">
      <router-link to="/drive" class="brand-link" title="我的文件" @click="emit('navigate')"><BrandLogo /></router-link>
    </div>

    <nav class="nav-scroll" aria-label="主导航">
      <section v-for="g in groups" :key="g.title" class="nav-group" :aria-label="g.title">
        <h2 class="nav-title">{{ g.title }}</h2>
        <router-link
          v-for="item in g.items"
          :key="item.to"
          :to="item.to"
          class="nav-item"
          :class="{ active: isActive(item.to) }"
          :aria-current="isActive(item.to) ? 'page' : undefined"
          @click="emit('navigate')"
        >
          <el-icon class="nav-icon"><component :is="item.icon" /></el-icon>
          <span class="nav-label">{{ item.label }}</span>
        </router-link>
      </section>
      <router-link to="/app" class="nav-extra" :class="{ active: isActive('/app') }" @click="emit('navigate')">
        <el-icon class="nav-icon"><Cellphone /></el-icon>
        <span class="nav-label">安卓 App · 更新日志</span>
      </router-link>
    </nav>

    <div class="nav-foot">
      <!-- 用量条可点:进空间分析(doc/23 三) -->
      <router-link
        v-if="me"
        to="/space"
        class="quota-area"
        :class="{ active: route.path === '/space' }"
        :title="`已用 ${quotaPercent}%,点开看看空间花在哪`"
        :aria-label="`空间:已用 ${formatBytes(me.usedBytes)},共 ${formatBytes(me.quotaBytes)}`"
        @click="emit('navigate')"
      >
        <span class="quota-bar" :class="quotaLevel">
          <span class="quota-fill" :style="{ width: `${quotaPercent}%` }" />
        </span>
        <span class="quota-text">
          <span>{{ formatBytes(me.usedBytes) }} / {{ formatBytes(me.quotaBytes) }}</span>
          <span class="quota-pct">{{ quotaPercent }}%</span>
        </span>
      </router-link>
      <el-popover
        v-model:visible="accountOpen"
        trigger="click"
        placement="top-start"
        :width="248"
        :show-arrow="false"
        :offset="6"
        popper-class="account-popper"
      >
        <template #reference>
          <button type="button" class="user-area" :class="{ open: accountOpen }" aria-label="账户与设置" title="账户与设置">
            <span class="avatar">{{ (auth.user?.username ?? '?').slice(0, 1).toUpperCase() }}</span>
            <span class="username" :title="auth.user?.username">{{ auth.user?.username }}</span>
            <el-icon class="user-more"><ArrowRight /></el-icon>
          </button>
        </template>
        <div class="account-menu">
          <div class="account-section">
            <span class="account-label">外观</span>
            <el-segmented
              :model-value="themeMode"
              :options="themeOptions"
              size="small"
              block
              @change="(v: string | number | boolean) => setThemeMode(v as ThemeMode)"
            />
          </div>
          <button type="button" class="account-item" @click="accountAction(goAccount)">
            <el-icon><User /></el-icon>我的账号
          </button>
          <button type="button" class="account-item" @click="accountAction(goDevices)">
            <el-icon><Monitor /></el-icon>登录设备
          </button>
          <button type="button" class="account-item" @click="accountAction(() => emit('open-dav'))">
            <el-icon><Connection /></el-icon>WebDAV 应用密码
          </button>
          <button type="button" class="account-item" @click="accountAction(() => emit('open-mcp'))">
            <el-icon><Key /></el-icon>Agent 接入
          </button>
          <button type="button" class="account-item" @click="accountAction(() => emit('open-pwd'))">
            <el-icon><Lock /></el-icon>修改密码
          </button>
          <button
            v-if="desktopWindow()"
            type="button"
            class="account-item"
            @click="accountAction(() => void invokeDesktop('desktop_open_settings').catch(() => {}))"
          >
            <el-icon><Setting /></el-icon>桌面端设置
          </button>
          <button type="button" class="account-item danger" @click="accountAction(() => emit('logout'))">
            <el-icon><SwitchButton /></el-icon>退出登录
          </button>
        </div>
      </el-popover>
    </div>
  </div>
</template>

<style scoped>
.side-nav {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
/* 和主区顶栏同高,两边的第一条线对齐 */
.brand {
  display: flex;
  flex: none;
  align-items: center;
  height: 48px;
  padding: 0 18px;
  font-size: 18px;
}
.brand-link {
  display: inline-flex;
  align-items: center;
  margin: 0 -4px;
  padding: 2px 4px;
  border-radius: 6px;
  color: inherit;
  text-decoration: none;
}
.brand-link:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: 0;
}

/* 菜单区单独滚动:矮屏照样够得着每一项,底下的容量和账户不动 */
.nav-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 2px 8px 8px;
  scrollbar-width: thin;
}
.nav-group + .nav-group {
  margin-top: 10px;
}
.nav-title {
  margin: 0;
  padding: 6px 10px 3px;
  color: var(--gp-ink-3);
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
}
.nav-item,
.nav-extra {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 10px;
  border-radius: 7px;
  color: var(--gp-ink-2);
  font-size: 14px;
  text-decoration: none;
  transition: background-color 0.12s, color 0.12s;
}
.nav-item:hover,
.nav-extra:hover {
  background: var(--gp-panel);
  color: var(--gp-ink);
}
.nav-item.active,
.nav-extra.active {
  background: var(--gp-panel-2);
  color: var(--gp-ink);
  font-weight: 600;
}
/* 当前页:左边一小道信号橙 */
.nav-item.active::before,
.nav-extra.active::before {
  content: '';
  position: absolute;
  top: 9px;
  bottom: 9px;
  left: 0;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background: var(--gp-accent);
}
.nav-item:focus-visible,
.nav-extra:focus-visible,
.quota-area:focus-visible,
.user-area:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: -2px;
}
.nav-icon {
  flex: none;
  font-size: 16px;
}
.nav-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nav-extra {
  margin-top: 10px;
  color: var(--gp-ink-3);
  font-size: 13px;
}

/* ---------- 底部:容量 + 账户,固定 ---------- */
.nav-foot {
  flex: none;
  padding: 6px 8px 8px;
  border-top: 1px solid var(--gp-line);
}
.quota-area {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 7px;
  color: inherit;
  text-decoration: none;
}
.quota-area:hover,
.quota-area.active {
  background: var(--gp-panel);
}
.quota-bar {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--gp-panel-2);
  overflow: hidden;
}
.quota-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--gp-ink);
}
.quota-bar.warning .quota-fill {
  background: var(--el-color-warning);
}
.quota-bar.danger .quota-fill {
  background: var(--el-color-danger);
}
.quota-text {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  white-space: nowrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
.quota-pct {
  color: var(--gp-ink-2);
  font-weight: 600;
}
.user-area {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin-top: 2px;
  padding: 6px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.user-area:hover,
.user-area.open {
  background: var(--gp-panel);
}
.avatar {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--gp-ink);
  color: var(--el-bg-color);
  font-size: 12px;
  font-weight: 700;
}
.username {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--gp-ink);
  font-size: 14px;
  font-weight: 600;
}
.user-more {
  flex: none;
  color: var(--gp-ink-3);
  transform: rotate(-90deg);
}

/* 抽屉里:顶部让出刘海,底部给 Home Indicator 留安全区,菜单项加高到触屏尺寸 */
@media (max-width: 767px) {
  .brand {
    height: calc(52px + var(--sat));
    padding-top: var(--sat);
  }
  .nav-item,
  .nav-extra {
    height: var(--touch-target);
  }
  .nav-foot {
    padding-bottom: calc(8px + var(--sab));
  }
  .user-area {
    min-height: var(--touch-target);
  }
}
</style>

<style>
/* 账户菜单是 teleport 到 body 的 popover,样式不走 scoped */
.account-popper.el-popover {
  padding: 6px;
}
.account-menu {
  display: flex;
  flex-direction: column;
}
.account-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px 10px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.account-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.account-item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--el-text-color-primary);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.account-item .el-icon {
  font-size: 16px;
  color: var(--el-text-color-secondary);
}
.account-item:hover {
  background: var(--el-fill-color-light);
}
.account-item:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: -2px;
}
.account-item.danger,
.account-item.danger .el-icon {
  color: var(--el-color-danger);
}
</style>
