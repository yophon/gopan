<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, reactive, ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useEventListener, useMediaQuery } from '@vueuse/core'
import { Back, Bell, MagicStick, Search } from '@element-plus/icons-vue'

import { request } from '@/api/client'
import { MeDocument } from '@/api/gen/graphql'
import { startRealtime } from '@/api/realtime'
import { useAuthStore } from '@/stores/auth'
import { useUploadsStore } from '@/stores/uploads'
import { useBreakpoints } from '@/composables/breakpoints'
import { shellPanel, withoutQuery } from '@/utils/notifications'
import UploadDrawer from '@/components/UploadDrawer.vue'
import SideNav from '@/components/SideNav.vue'
import BrandLogo from '@/components/BrandLogo.vue'
import GlobalSearchBar from '@/components/search/GlobalSearchBar.vue'
import MiniPlayer from '@/components/player/MiniPlayer.vue'
import { previewState } from '@/composables/preview'
import { desktopWindow } from '@/desktop/bridge'
import { assistantOpen, toggleAssistant } from '@/assistant/state'
import { quickNoteOpen, useQuickNoteShortcut } from '@/composables/quickNote'
import { isSearchShortcut } from '@/utils/globalSearch'
import { appbarTitleClaims, appbarTitleEl } from '@/composables/appbarTitle'

// 弹窗 / 抽屉第一次打开时才加载(连同它们用到的表格、表单、标签页这些组件),之后一直挂着,关的动画照常。
// 上传抽屉要轮询后台任务、迷你播放条持有全站唯一的 <audio>,这两个照旧常驻
const PreviewModal = defineAsyncComponent(() => import('@/components/preview/PreviewModal.vue'))
const ChangePasswordDialog = defineAsyncComponent(() => import('@/components/ChangePasswordDialog.vue'))
const AppPasswordsDialog = defineAsyncComponent(() => import('@/components/AppPasswordsDialog.vue'))
const MCPAccessDialog = defineAsyncComponent(() => import('@/components/MCPAccessDialog.vue'))
const NotificationDrawer = defineAsyncComponent(() => import('@/components/notify/NotificationDrawer.vue'))
const DesktopUploadPicker = defineAsyncComponent(() => import('@/desktop/DesktopUploadPicker.vue'))
// 助手(doc/33):连同 tau 内核一起按需加载,点开才下载
const AssistantPanel = defineAsyncComponent(() => import('@/components/assistant/AssistantPanel.vue'))
// 随手记一笔(doc/44):任何页面按 N 打开
const QuickNoteDialog = defineAsyncComponent(() => import('@/components/QuickNoteDialog.vue'))

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const queryClient = useQueryClient()

// 别处改了网盘,这里自动刷新(doc/32 二)
onBeforeUnmount(startRealtime(queryClient))

const { isMobile } = useBreakpoints()

// 助手面板推开主内容时,剩下的宽度得还放得下桌面布局(断点 1023 + 面板 420);
// 窗口没这么宽就让面板浮在内容上面,内容照旧按整个窗口的宽度排,不被挤碎
const roomForAssistant = useMediaQuery('(min-width: 1444px)')

// 桌面端的传输助手小窗(doc/29 D3):只要会话本身,导航、上传抽屉、播放条都不要
const embed = computed(() => route.query.embed === '1' || desktopWindow() === 'mini')

// 随手记的 N 快捷键;传输助手小窗本身就是会话,不用
useQuickNoteShortcut(() => !embed.value)

// ---------- 移动端导航抽屉 ----------

const navOpen = ref(false)
// 兜底:任何来源的跳转(不只是菜单)都把抽屉收起来
watch(() => route.fullPath, () => (navOpen.value = false))

// ---------- 统一搜索(主区顶栏) ----------
// 桌面一直摆着;手机点放大镜在顶栏里展开(在搜索页默认展开),收起回到原来的顶栏

const searchBar = ref<{ focus: () => void } | null>(null)
const mobileSearchOpen = ref(false)

/** 顶栏左边的标题位:文件页把面包屑放进来(见 composables/appbarTitle) */
function setTitleEl(el: unknown) {
  appbarTitleEl.value = el instanceof HTMLElement ? el : null
}
watch(
  () => route.path,
  (path) => (mobileSearchOpen.value = path === '/search'),
  { immediate: true },
)

async function openSearch() {
  if (isMobile.value) mobileSearchOpen.value = true
  await nextTick()
  searchBar.value?.focus()
}

function closeMobileSearch() {
  mobileSearchOpen.value = false
}

// 按 / 或 Ctrl+K 跳到搜索框(正在打字时 / 不抢;有弹窗开着时都不抢)
useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (embed.value || !isSearchShortcut(e)) return
  if (document.querySelector('.el-overlay:not([style*="display: none"])')) return
  e.preventDefault()
  void openSearch()
})

// ---------- 账户 ----------

const pwdDialogVisible = ref(false)
const davDialogVisible = ref(false)
const mcpDialogVisible = ref(false)

// ---------- 通知 ----------

const notifyVisible = ref(false)

const opened = reactive({ preview: false, pwd: false, dav: false, mcp: false, notify: false, assistant: false, quickNote: false })
watchEffect(() => {
  if (quickNoteOpen.value) opened.quickNote = true
  if (assistantOpen.value) opened.assistant = true
  if (previewState.visible) opened.preview = true
  if (pwdDialogVisible.value) opened.pwd = true
  if (davDialogVisible.value) opened.dav = true
  if (mcpDialogVisible.value) opened.mcp = true
  if (notifyVisible.value) opened.notify = true
})

const { data: meData } = useQuery({ queryKey: ['me'], queryFn: () => request(MeDocument) })
const unread = computed(() => meData.value?.me.unreadNotifications ?? 0)

function openNotifications() {
  navOpen.value = false
  notifyVisible.value = true
}

// ---------- ?panel=:通知与推送消息里的链接直达(doc/22 三.4),做完就从地址里去掉 ----------

const uploads = useUploadsStore()

watch(
  () => route.query.panel,
  (raw) => {
    const panel = shellPanel(raw)
    if (!panel) return
    if (panel === 'jobs') uploads.focusJobs()
    else if (panel === 'webdav') davDialogVisible.value = true
    else mcpDialogVisible.value = true
    void router.replace({ path: route.path, query: withoutQuery(route.query, ['panel']), hash: route.hash })
  },
  { immediate: true },
)

// ?assistant=<对话 id>:服务器上跑的助手等确认 / 做完了的通知点进来(doc/34),打开面板里的这个对话
watch(
  () => route.query.assistant,
  async (raw) => {
    if (typeof raw !== 'string' || !raw) return
    toggleAssistant(true)
    void router.replace({ path: route.path, query: withoutQuery(route.query, ['assistant']), hash: route.hash })
    const { openChatById } = await import('@/assistant/controller')
    await openChatById(raw).catch(() => {})
  },
  { immediate: true },
)

async function onLogout() {
  navOpen.value = false
  await auth.logoutAction()
  queryClient.clear()
  await router.push('/login')
}
</script>

<template>
  <el-container class="shell">
    <el-aside v-if="!isMobile && !embed" width="220px" class="aside">
      <SideNav
        @open-dav="davDialogVisible = true"
        @open-mcp="mcpDialogVisible = true"
        @open-pwd="pwdDialogVisible = true"
        @logout="onLogout"
      />
    </el-aside>

    <el-container
      class="body"
      :class="{
        'with-assistant': assistantOpen && roomForAssistant && !isMobile && !embed,
        'assistant-float': assistantOpen && !roomForAssistant && !isMobile && !embed,
      }"
      direction="vertical"
    >
      <!-- 桌面顶栏:左边统一搜索,右边助手、通知;一条栏把全站入口收齐,不另占一行 -->
      <!-- 页面把标题放进左边的标题位时(文件页),排成「标题 … 搜索 助手 通知」;别的页面照旧搜索在左 -->
      <header v-if="!isMobile && !embed" class="appbar" :class="{ 'has-title': appbarTitleClaims > 0 }">
        <div :ref="setTitleEl" class="appbar-title" />
        <GlobalSearchBar ref="searchBar" class="appbar-search" />
        <span class="appbar-spacer" />
        <el-button
          text
          class="appbar-btn"
          :class="{ on: assistantOpen }"
          :icon="MagicStick"
          title="助手"
          aria-label="助手"
          :aria-pressed="assistantOpen"
          @click="toggleAssistant()"
        />
        <el-badge :value="unread" :max="99" :hidden="unread === 0" class="appbar-badge">
          <el-button
            text
            class="appbar-btn"
            :icon="Bell"
            :title="unread ? `通知(${unread} 条未读)` : '通知'"
            :aria-label="unread ? `通知,${unread} 条未读` : '通知'"
            @click="openNotifications"
          />
        </el-badge>
      </header>
      <header v-if="isMobile && !embed" class="topbar" :class="{ searching: mobileSearchOpen }">
        <template v-if="mobileSearchOpen">
          <el-button text class="topbar-btn" :icon="Back" title="收起搜索" aria-label="收起搜索" @click="closeMobileSearch" />
          <GlobalSearchBar ref="searchBar" @escape="closeMobileSearch" />
        </template>
        <template v-else>
          <el-button text class="topbar-btn" title="打开导航" aria-label="打开导航" @click="navOpen = true">
            <!-- 三道杠;Element 的 Menu 图标是四个方块,像「应用」不像「菜单」 -->
            <svg class="menu-glyph" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 5.5h14M3 10h14M3 14.5h14" />
            </svg>
          </el-button>
          <span class="topbar-title"><BrandLogo /></span>
          <el-button text class="topbar-btn" :icon="Search" title="搜索" aria-label="搜索" @click="openSearch" />
          <el-button
            text
            class="topbar-btn"
            :class="{ on: assistantOpen }"
            :icon="MagicStick"
            title="助手"
            aria-label="助手"
            @click="toggleAssistant()"
          />
          <el-badge :value="unread" :max="99" :hidden="unread === 0" class="topbar-badge">
            <el-button
              text
              class="topbar-btn"
              :icon="Bell"
              :title="unread ? `通知(${unread} 条未读)` : '通知'"
              :aria-label="unread ? `通知,${unread} 条未读` : '通知'"
              @click="openNotifications"
            />
          </el-badge>
        </template>
      </header>
      <el-main class="main" :class="{ embed }">
        <router-view />
      </el-main>
      <MiniPlayer v-if="!embed" />
    </el-container>

    <el-drawer
      v-model="navOpen"
      direction="ltr"
      size="82%"
      :with-header="false"
      class="nav-drawer"
    >
      <SideNav
        @navigate="navOpen = false"
        @open-dav="davDialogVisible = true"
        @open-mcp="mcpDialogVisible = true"
        @open-pwd="pwdDialogVisible = true"
        @logout="onLogout"
      />
    </el-drawer>

    <UploadDrawer v-if="!embed" />
    <DesktopUploadPicker v-if="desktopWindow() === 'main'" />
    <PreviewModal v-if="opened.preview" />
    <ChangePasswordDialog v-if="opened.pwd" v-model="pwdDialogVisible" />
    <AppPasswordsDialog v-if="opened.dav" v-model="davDialogVisible" />
    <MCPAccessDialog v-if="opened.mcp" v-model="mcpDialogVisible" />
    <NotificationDrawer v-if="opened.notify" v-model="notifyVisible" />
    <AssistantPanel v-if="opened.assistant && !embed" v-show="assistantOpen" />
    <QuickNoteDialog v-if="opened.quickNote && !embed" v-model="quickNoteOpen" />
  </el-container>
</template>

<style scoped>
.shell {
  height: 100%;
}
.aside {
  border-right: 1px solid var(--gp-line);
  background: var(--el-fill-color-extra-light);
}
.body {
  min-width: 0;
}
/* 助手面板贴在右边:主内容让出它的宽度,开着也能继续点文件列表 */
.body.with-assistant {
  margin-right: 420px;
}
/* 窗口不够宽、助手浮在内容上面时:告诉页面右边被盖住多少,文件页的顶栏和工具栏让开这一块 */
.body.assistant-float {
  --gp-assistant-inset: 420px;
}
/* ---------- 桌面顶栏:48px,和侧栏品牌行对齐 ---------- */
.appbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  height: 48px;
  padding: 0 14px 0 20px;
  border-bottom: 1px solid var(--gp-line);
  background: var(--el-bg-color);
}
.appbar-spacer {
  flex: 1;
  min-width: 8px;
}
/* 标题位:平时不占地方;文件页放进面包屑后占满左边,搜索收到右边、挨着助手和通知 */
.appbar-title {
  display: none;
}
.appbar.has-title {
  /* 标题和下面的工具栏是一组,中间不画线 */
  border-bottom-color: transparent;
  padding-right: calc(14px + var(--gp-assistant-inset, 0px));
}
.appbar.has-title .appbar-title {
  display: flex;
  /* 标题不跟着缩,先缩搜索框;标题最多占到「给搜索框留 168px、给右边两个按钮留位置」为止,再长就在面包屑里省略 */
  flex: 1 0 auto;
  max-width: calc(100% - 270px);
  margin-right: 16px;
  align-items: center;
  min-width: 0;
}
.appbar.has-title .appbar-spacer {
  display: none;
}
.appbar.has-title .appbar-search {
  flex: 0 1 300px;
  min-width: 168px;
  margin: 0 6px 0 auto;
  transition: flex-basis 0.18s var(--gp-ease);
}
/* 打字时宽一点,长关键词看得全 */
.appbar.has-title .appbar-search.focused {
  flex-basis: 400px;
}
.appbar-btn {
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border-radius: 8px;
  color: var(--gp-ink-2);
  font-size: 18px;
}
.appbar-btn:hover {
  color: var(--gp-ink);
}
.appbar-btn.on,
.topbar-btn.on {
  background: var(--gp-panel-2);
  color: var(--gp-ink);
}
.appbar-btn:focus-visible,
.topbar-btn:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: 1px;
}
.appbar-badge :deep(.el-badge__content) {
  font-weight: 400;
}
/* 角标收在按钮右上角里面,两位数也不顶出窗口 */
.appbar-badge :deep(.el-badge__content.is-fixed) {
  top: 6px;
  right: 6px;
  transform: translate(50%, -50%);
}
.topbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  height: calc(48px + var(--sat));
  padding: var(--sat) 8px 0;
  border-bottom: 1px solid var(--gp-line);
  background: var(--el-bg-color);
}
.topbar.searching {
  gap: 2px;
  padding-right: 10px;
}
.topbar-btn {
  width: var(--touch-target);
  height: var(--touch-target);
  margin: 0;
  font-size: 20px;
}
.menu-glyph {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}
.topbar-title {
  flex: 1;
  padding-left: 4px;
  font-size: 18px;
}
.topbar-badge :deep(.el-badge__content.is-fixed) {
  /* 默认向右平移整个角标宽度,两位数时会顶出屏幕右边:收在按钮里面 */
  top: 8px;
  right: 4px;
  transform: translateY(-50%);
}
.main {
  padding: 12px 20px 16px;
  overflow: auto;
}

/* 手机:内边距收紧,底部留安全区,内容区不横向溢出 */
@media (max-width: 767px) {
  .main {
    padding: 10px 12px calc(12px + var(--sab));
    overflow-x: hidden;
  }
}
.main.embed {
  padding: 8px 10px;
}
</style>

<style>
/* 抽屉是 teleport 到 body 的,内部样式写在这里更稳(不给 scoped 打洞) */
.nav-drawer .el-drawer__body {
  padding: 0;
  overflow: hidden;
}
</style>
