package xyz.yophon.gopan.feature.search

import kotlinx.coroutines.delay
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.chat.ChatRepository
import xyz.yophon.gopan.core.network.GopanException

/**
 * 统一搜索测试用的传输助手:只实现搜索和上下文用到的几个方法。
 * 搜索照服务端的口径:取最新的 limit 条命中、升序返回;结果在调用那一刻定下,[delays] 只是让它晚点回来。
 */
class FakeSearchChat : ChatRepository {
    /** 关键词 → 全部命中(升序) */
    val results = HashMap<String, List<ChatMessage>>()
    val errors = HashMap<String, GopanException>()

    /** 依次给每次搜索的耗时(虚拟时钟);用完了就不等 */
    val delays = ArrayDeque<Long>()

    /** 整个会话(升序),上下文用 */
    var history: List<ChatMessage> = emptyList()
    var contextDelayMs = 0L
    var contextError: GopanException? = null

    val calls = ArrayList<String>()

    override suspend fun search(query: String, limit: Int): List<ChatMessage> {
        calls += "search($query,$limit)"
        val hits = results[query].orEmpty().takeLast(limit)
        val error = errors[query]
        delays.removeFirstOrNull()?.let { delay(it) }
        error?.let { throw it }
        return hits
    }

    override suspend fun before(id: String, limit: Int): List<ChatMessage> {
        calls += "before($id)"
        if (contextDelayMs > 0) delay(contextDelayMs)
        contextError?.let { throw it }
        return history.filter { it.id < id }.takeLast(limit)
    }

    override suspend fun after(id: String, limit: Int): List<ChatMessage> {
        calls += "after($id)"
        if (contextDelayMs > 0) delay(contextDelayMs)
        contextError?.let { throw it }
        return history.filter { it.id > id }.take(limit)
    }

    override suspend fun latest(limit: Int): List<ChatMessage> = error("unused")

    override suspend fun sendText(body: String): ChatMessage = error("unused")

    override suspend fun sendNode(nodeId: String): ChatMessage = error("unused")

    override suspend fun delete(id: String) = error("unused")

    override suspend fun ensureFolder(): String = error("unused")

    override suspend fun folderId(): String? = error("unused")
}

/** 统一搜索测试用的便签文件夹 */
class FakeNoteSource : NoteSearchSource {
    var snapshot = NoteSnapshot("notes", missing = false, entries = emptyList())
    var error: GopanException? = null
    var delayMs = 0L
    var loads = 0
        private set

    override suspend fun load(): NoteSnapshot {
        loads++
        val result = snapshot
        val failure = error
        if (delayMs > 0) delay(delayMs)
        failure?.let { throw it }
        return result
    }
}
