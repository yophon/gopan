import type { Extension } from '@yophon/tau-kernel'

export interface PromptSettings {
  content: string
  toolGuideEnabled: boolean
  toolGuide: string
}

// 在记忆和 MCP 扩展之前替换本轮的基础提示。tau 只记录变化，清空时移除旧提示。
export function personalPrompt(load: () => Promise<PromptSettings>): Extension {
  return (api) => {
    api.on('before_agent_start', async () => {
      const { content, toolGuideEnabled, toolGuide } = await load()
      const parts = [content, toolGuideEnabled ? toolGuide : '']
      return { systemPrompt: parts.filter((s) => s.trim()).join('\n\n') }
    })
  }
}
