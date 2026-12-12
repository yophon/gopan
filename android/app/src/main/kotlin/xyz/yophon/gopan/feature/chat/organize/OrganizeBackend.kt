package xyz.yophon.gopan.feature.chat.organize

import com.apollographql.apollo.ApolloClient
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.OkHttpClient
import xyz.yophon.gopan.core.AppConfig
import xyz.yophon.gopan.core.assistant.AssistantAccess
import xyz.yophon.gopan.core.assistant.AssistantRepository
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.data.clips.ClipSubmission
import xyz.yophon.gopan.core.data.clips.ClipsRepository
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.data.desknote.DeskNoteOp
import xyz.yophon.gopan.core.data.desknote.DeskNoteSaveResult
import xyz.yophon.gopan.core.data.desknote.DeskNoteSync
import xyz.yophon.gopan.core.data.desknote.DeskNotesRepository
import xyz.yophon.gopan.core.data.text.TextFilesRepository
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.RefreshOutcome
import xyz.yophon.gopan.core.network.TokenRefresher
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.core.network.toGopanException
import xyz.yophon.gopan.core.prefs.UserPreferencesRepository
import xyz.yophon.gopan.feature.assistant.AssistantLogic
import xyz.yophon.gopan.graphql.RecognizedTextQuery
import javax.inject.Inject
import javax.inject.Singleton

/** 能用的模型和默认选哪个(助手这台设备上次选的 → 站点默认 → 第一个) */
data class ModelOptions(val all: List<ModelChoice>, val preferred: ModelChoice?)

/** 剪藏的结果:剪过的给出已有那篇的标题,否则服务器开始在后台剪 */
sealed interface ClipOutcome {
    data class Existing(val title: String) : ClipOutcome

    data object Queued : ClipOutcome
}

/**
 * 整理要用到的服务端能力:便签(DeskNote,doc/39)、剪藏(doc/23)、图片识别出的文字、助手的权限和模型(doc/33)。
 * 失败抛 GopanException(消息是中文,直接给人看)。单测里换成假的。
 */
interface ChatOrganizeBackend {
    /** 便签文件夹里的便签,新改的在前;文件夹还没有时为空 */
    suspend fun notes(): List<NoteChoice>

    /** 便签「快速添加」上次选的那张(追加默认加到它) */
    suspend fun quickTarget(): String?

    /** 新建一张便签;[remindAt] 给了时只有一条,带提醒。返回新便签 */
    suspend fun createNote(title: String, items: List<String>, remindAt: String? = null, repeat: String? = null): NoteChoice

    /** 一条条加到便签最后(和便签清单同一套写回,电脑上同时在改也不会盖掉);返回便签标题 */
    suspend fun appendNote(noteId: String, items: List<String>): String

    /** 在便签最后加一条带提醒的;返回便签标题 */
    suspend fun remindInNote(noteId: String, text: String, remindAt: String, repeat: String?): String

    suspend fun clip(url: String): ClipOutcome

    /** 图片识别出的文字(doc/37 三);没识别过为 null */
    suspend fun recognizedText(nodeId: String): String?

    suspend fun access(): AssistantAccess

    suspend fun models(): ModelOptions

    /** 问一次模型,返回回答的文字 */
    suspend fun complete(choice: ModelChoice, system: String, user: String): String
}

@Singleton
class DefaultChatOrganizeBackend @Inject constructor(
    private val desknotes: DeskNotesRepository,
    private val texts: TextFilesRepository,
    private val clips: ClipsRepository,
    private val assistant: AssistantRepository,
    private val prefs: UserPreferencesRepository,
    private val apollo: ApolloClient,
    http: OkHttpClient,
    config: AppConfig,
    private val session: SessionStore,
    private val refresher: dagger.Lazy<TokenRefresher>,
) : ChatOrganizeBackend {

    private val model = OrganizeModelClient(
        http = http,
        origin = config.baseUrl,
        token = { session.accessToken ?: refresher.get().accessTokenForRequest() },
        refresh = { stale -> (refresher.get().refreshAfterUnauthenticated(stale) as? RefreshOutcome.Refreshed)?.accessToken },
    )

    /** 最近一次列出的便签:新建时外观照着最近改过的那张(和便签页「新建」一样) */
    @Volatile
    private var lastEntries: List<DeskNoteEntry> = emptyList()

    override suspend fun notes(): List<NoteChoice> {
        val folder = desknotes.resolveFolder(desknotes.folderPath.first())
        val entries = if (folder.missing) emptyList() else desknotes.loadNotes(folder.id).sortedByDescending { it.file.updatedAt }
        lastEntries = entries
        return entries.map { NoteChoice(it.file.id, it.note.title.ifBlank { UNTITLED }) }
    }

    override suspend fun quickTarget(): String? = desknotes.quickTarget.first()

    override suspend fun createNote(title: String, items: List<String>, remindAt: String?, repeat: String?): NoteChoice {
        val folderId = desknotes.ensureFolder(desknotes.folderPath.first())
        val objs = items.map { text ->
            val base = mapOf("text" to JsonPrimitive(text), "done" to JsonPrimitive(false))
            val remind = if (remindAt == null) emptyMap() else mapOf("remind" to JsonPrimitive(remindAt), "reminded" to JsonPrimitive(false))
            val rep = repeat?.let { mapOf("repeat" to JsonPrimitive(it)) }.orEmpty()
            JsonObject(base + remind + rep)
        }
        val entry = desknotes.createWith(folderId, lastEntries.firstOrNull()?.note, title, objs)
        lastEntries = listOf(entry) + lastEntries
        return NoteChoice(entry.file.id, title)
    }

    private suspend fun open(noteId: String): DeskNoteSync {
        val sync = DeskNoteSync(
            read = { texts.read(noteId).let { it.content to it.sha256 } },
            write = { content, base -> texts.save(noteId, content, base) },
            isConflict = { e -> e.toGopanException().code == EDIT_CONFLICT },
        )
        if (!sync.load()) throw GopanException(GopanErrors.INVALID_INPUT, "这个文件不是 DeskNote 便签")
        return sync
    }

    private fun DeskNoteSaveResult.orThrow(done: Int) {
        if (this is DeskNoteSaveResult.Failed) {
            val why = error?.toGopanException()?.message ?: "保存失败"
            throw GopanException(GopanErrors.UNKNOWN, if (done > 0) "加了 $done 条后出错:$why" else why)
        }
    }

    override suspend fun appendNote(noteId: String, items: List<String>): String {
        val sync = open(noteId)
        items.forEachIndexed { i, text -> sync.persist(DeskNoteOp.Add(text)).orThrow(i) }
        return sync.server?.title.orEmpty()
    }

    override suspend fun remindInNote(noteId: String, text: String, remindAt: String, repeat: String?): String {
        val sync = open(noteId)
        val t = text.trim()
        sync.persist(DeskNoteOp.Add(t)).orThrow(0)
        val index = sync.server?.items?.lastIndex ?: -1
        when (val r = sync.persist(DeskNoteOp.Remind(index, t, remindAt, repeat))) {
            DeskNoteSaveResult.Saved -> Unit
            DeskNoteSaveResult.Gone -> throw GopanException(GopanErrors.UNKNOWN, "条目加上了,但提醒没设上(那一条在别处被改了)")
            is DeskNoteSaveResult.Failed -> throw GopanException(
                GopanErrors.UNKNOWN,
                "条目加上了,但提醒没设上:${r.error?.toGopanException()?.message ?: "保存失败"}",
            )
        }
        return sync.server?.title.orEmpty()
    }

    override suspend fun clip(url: String): ClipOutcome = when (val r = clips.clipUrl(url, force = false)) {
        is ClipSubmission.Existing -> ClipOutcome.Existing(r.clip.title.ifBlank { r.clip.url })
        is ClipSubmission.Queued -> ClipOutcome.Queued
    }

    override suspend fun recognizedText(nodeId: String): String? =
        apollo.query(RecognizedTextQuery(nodeId)).execute().requireData().recognizedText

    override suspend fun access(): AssistantAccess = assistant.access()

    override suspend fun models(): ModelOptions {
        val providers = AssistantLogic.pickable(assistant.providers())
        val default = runCatching { assistant.pickerPrefs().default }.getOrNull()
        val pick = runCatching { prefs.assistantPick.first() }.getOrDefault("")
        val all = providers.flatMap { p ->
            p.models.map { m ->
                val info = p.info(m)
                ModelChoice(p.id, p.name, p.kind, m, info?.name?.ifBlank { null } ?: m, info?.maxOutput)
            }
        }
        val preferred = AssistantLogic.resolvePick(providers, pick, default)?.let { (p, m) -> all.firstOrNull { it.providerId == p.id && it.model == m } }
        return ModelOptions(all, preferred)
    }

    override suspend fun complete(choice: ModelChoice, system: String, user: String): String = model.complete(choice, system, user)

    private companion object {
        const val EDIT_CONFLICT = "EDIT_CONFLICT"
        const val UNTITLED = "(无标题)"
    }
}

/** 整理自己的 Hilt 模块(不动 DataModule) */
@Module
@InstallIn(SingletonComponent::class)
abstract class ChatOrganizeModule {
    @Binds
    abstract fun bindChatOrganizeBackend(impl: DefaultChatOrganizeBackend): ChatOrganizeBackend
}
