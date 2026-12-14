import { ref, shallowRef } from 'vue'

/**
 * 桌面顶栏左边的「标题位」。页面(目前只有文件页)用 <Teleport> 把自己的标题放进来,
 * 顶栏就排成一行「标题 … 搜索 助手 通知」,省掉页面里单独的一行标题。
 * 没有页面占用时顶栏照旧:搜索在左。
 *
 * 节点由 AppShell 挂上;手机、传输助手小窗没有桌面顶栏,这里就是 null,页面原地显示标题。
 */
export const appbarTitleEl = shallowRef<HTMLElement | null>(null)

/** 占用标题位的页面数;大于 0 时顶栏换排法 */
export const appbarTitleClaims = ref(0)
