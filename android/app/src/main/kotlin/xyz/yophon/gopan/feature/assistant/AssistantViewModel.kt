package xyz.yophon.gopan.feature.assistant

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.Immutable
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.toRoute
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import xyz.yophon.gopan.core.assistant.AiConversationRow
import xyz.yophon.gopan.core.assistant.AiConversationUsage
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.AssistantEngine
import xyz.yophon.gopan.core.assistant.AssistantRepository
import xyz.yophon.gopan.core.assistant.ChatImages
import xyz.yophon.gopan.core.assistant.RefNode
import xyz.yophon.gopan.core.assistant.SendArgs
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.toGopanException
import xyz.yophon.gopan.core.prefs.UserPreferencesRepository
import xyz.yophon.gopan.core.ui.nav.Routes
import javax.inject.Inject

@Immutable
data class AssistantUi(
    /** null = 还在取 */
    val providers: List<AiProvider>? = null,
    val pick: String = "",
    val direct: Boolean = false,
    val history: List<AiConversationRow>? = null,
    val message: String? = null,
    /** 服务器上能不能跑(装了运行环境,doc/34) */
    val serverAvailable: Boolean = false,
    /** 要随下一句发的图(JPEG data URL,已缩好,doc/35) */
    val pendingImages: List<String> = emptyList(),
    /** 回答里引用的文件,按 id;null = 查不到(删了、没权限),不在表里 = 还没查 */
    val refs: Map<String, RefNode?> = emptyMap(),
    /** 站点默认模型(服务 id 到模型),没选过的设备用它(doc/40) */
    val default: Pair<String, String>? = null,
    /** 收藏,「服务 id|模型」,跟账号走 */
    val favorites: List<String> = emptyList(),
    /** 打开的旧对话用的模型不能用了:「gpt-x(已停用)」,发之前要先换一个 */
    val stale: String? = null,
    /** 当前对话经服务器转发的用量和花费(doc/41);没有对话或还没取到为 null */
    val usage: AiConversationUsage? = null,
    /** 「问助手」分享来的文字(doc/37 四):页面接到输入框后面后清掉 */
    val prefill: String? = null,
) {
    /** 能选的服务:停用的(自己停掉的也是)不出现 */
    val available: List<AiProvider> get() = AssistantLogic.pickable(providers.orEmpty())
    val current: Pair<AiProvider, String>? get() = if (stale != null) null else AssistantLogic.resolvePick(available, pick, default)
}

/**
 * 助手页面(doc/33 八之 2)。对话本身在 [AssistantEngine] 里(整个 App 一份),这里管选哪个服务 / 模型、
 * 对话记录列表,以及从文件页带进来的「你在看什么」。
 */
@HiltViewModel
class AssistantViewModel @Inject constructor(
    @ApplicationContext private val appContext: Context,
    savedStateHandle: SavedStateHandle,
    private val engine: AssistantEngine,
    private val repo: AssistantRepository,
    private val prefs: UserPreferencesRepository,
    private val askInbox: AskAssistantInbox,
) : ViewModel() {
    private val route = savedStateHandle.toRoute<Routes.Assistant>()
    private val context: String = route.context.orEmpty()

    /** 从文件页带进来时选中了几项(「这几个」指它们);在哪个文件夹不用提,模型那边知道 */
    val selectionCount: Int = Regex("""选中了 (\d+) 项""").find(context)?.groupValues?.get(1)?.toIntOrNull() ?: 0

    val chat = engine.state

    private val _ui = MutableStateFlow(AssistantUi())
    val ui: StateFlow<AssistantUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch {
            combine(prefs.assistantPick, prefs.assistantDirect) { pick, direct -> pick to direct }.collect { (pick, direct) ->
                _ui.update { it.copy(pick = pick, direct = direct) }
            }
        }
        refreshProviders()
        viewModelScope.launch {
            runCatching { repo.runAvailable() }.onSuccess { a -> _ui.update { it.copy(serverAvailable = a) } }
        }
        route.conversation?.let { engine.open(it) }
        // 当前对话的花费(doc/41):换了对话、一轮结束时重新取
        viewModelScope.launch {
            chat.map { it.conversation?.id to it.running }.distinctUntilChanged().collect { (id, running) ->
                if (id == null) _ui.update { it.copy(usage = null) } else if (!running) refreshUsage(id)
            }
        }
        // 回答里引用的文件:出现新的 id 就查(doc/35 六)
        viewModelScope.launch {
            chat.map { s -> (s.items.filter { it.kind == "assistant" }.map { it.text } + s.live).flatMap { AssistantLogic.refsIn(it) }.map { it.id }.toSet() }
                .distinctUntilChanged()
                .collect(::ensureRefs)
        }
    }

    // 缩略图地址是预签名的,15 分钟过期:10 分钟后再用到重新查
    private val refFetchedAt = mutableMapOf<String, Long>()

    /** [keys] 是引用里写的 id 或路径;查到的按同一个键记下 */
    private fun ensureRefs(keys: Set<String>) {
        val now = System.currentTimeMillis()
        val todo = keys.filter { k -> refFetchedAt[k]?.let { now - it > 10 * 60_000 } ?: true }.take(100)
        if (todo.isEmpty()) return
        todo.forEach { refFetchedAt[it] = now }
        val (paths, ids) = todo.partition { it.startsWith("/") }
        viewModelScope.launch {
            runCatching {
                val byId = if (ids.isEmpty()) emptyList() else repo.nodesByIds(ids)
                val byPath = if (paths.isEmpty()) emptyList() else repo.nodesByPaths(paths)
                byId.associateBy { it.id } + byPath.filter { it.path != null }.associateBy { it.path!! }
            }
                .onSuccess { found -> _ui.update { u -> u.copy(refs = u.refs + todo.associateWith { found[it] }) } }
                .onFailure { todo.forEach(refFetchedAt::remove) }
        }
    }

    /** 选了图:缩好放进待发(最多 [ChatImages.MAX] 张) */
    fun addImages(uris: List<Uri>) {
        viewModelScope.launch {
            val room = ChatImages.MAX - _ui.value.pendingImages.size
            val urls = withContext(Dispatchers.Default) { uris.take(room.coerceAtLeast(0)).mapNotNull { ChatImages.load(appContext.contentResolver, it) } }
            _ui.update { it.copy(pendingImages = (it.pendingImages + urls).take(ChatImages.MAX)) }
            if (urls.size < uris.size) _ui.update { it.copy(message = appContext.getString(xyz.yophon.gopan.R.string.assistant_images_skipped)) }
        }
    }

    /** 「问助手」带过来、先传进传输助手的文件(doc/37 十一):输入框上方的回形针标签,发这句话时带给助手 */
    val attached: StateFlow<AskAttachments> = askInbox.attachments

    /** 标签上的 ×:不带这些文件了(已经在传的照样传进传输助手) */
    fun removeAttached() = askInbox.dropAttached()

    /**
     * 系统分享「问助手」带来的(doc/37 四、十一):页面在前台时一直收。不在跑就新开一段对话;
     * 图放进待发(最多 [ChatImages.MAX] 张),文字交给页面接到输入框后面,文件在 [attached] 里传着。不自动发。
     */
    suspend fun receiveAsks() = coroutineScope {
        // 带过来的文件有没带上的:说一次(说完清零,下一次大于 0 就是新的)
        launch {
            askInbox.attachments.map { it.failed to it.reason }.filter { it.first > 0 }.collect { (n, why) ->
                _ui.update { it.copy(message = appContext.getString(xyz.yophon.gopan.R.string.assistant_attached_failed, n, why.orEmpty())) }
                askInbox.attachedFailureShown()
            }
        }
        askInbox.pending.filterNotNull().collect {
            val p = askInbox.take() ?: return@collect
            if (!chat.value.running) newChat()
            _ui.update { u ->
                val all = u.pendingImages + p.images
                val dropped = p.skipped + (all.size - ChatImages.MAX).coerceAtLeast(0)
                u.copy(
                    pendingImages = all.take(ChatImages.MAX),
                    prefill = listOfNotNull(u.prefill, p.text).joinToString("\n").ifEmpty { null },
                    message = if (dropped > 0) appContext.getString(xyz.yophon.gopan.R.string.assistant_images_skipped) else u.message,
                )
            }
        }
    }

    fun prefillShown() = _ui.update { it.copy(prefill = null) }

    fun removeImage(index: Int) = _ui.update { u -> u.copy(pendingImages = u.pendingImages.filterIndexed { i, _ -> i != index }) }

    fun setOnServer(on: Boolean) = engine.setOnServer(on)

    private var started = false

    /** 回到这一页(比如从助手设置回来):服务、启用的模型可能改过,重新取;第一次 init 里已经取了 */
    fun onVisible() {
        if (started) refreshProviders() else started = true
    }

    fun refreshProviders() {
        viewModelScope.launch {
            runCatching { repo.providers() }
                .onSuccess { list -> _ui.update { it.copy(providers = list) } }
                .onFailure { e -> _ui.update { it.copy(providers = it.providers ?: emptyList(), message = e.userText()) } }
        }
        // 站点默认和收藏取不到不碍事:退回第一个、没有收藏
        viewModelScope.launch {
            runCatching { repo.pickerPrefs() }.onSuccess { p -> _ui.update { it.copy(default = p.default, favorites = p.favorites) } }
        }
    }

    private fun refreshUsage(id: String) {
        viewModelScope.launch {
            runCatching { repo.conversationUsage(id) }.onSuccess { u ->
                if (chat.value.conversation?.id == id) _ui.update { it.copy(usage = u) }
            }
        }
    }

    /** 长按标题 / 点花费:把这段对话的明细用一条提示说出来 */
    fun showUsage() {
        val u = _ui.value.usage ?: AiConversationUsage()
        _ui.update { it.copy(message = AssistantLogic.usageDetail(u)) }
    }

    fun pick(provider: AiProvider, model: String) {
        _ui.update { it.copy(stale = null) }
        viewModelScope.launch { prefs.setAssistantPick(AssistantLogic.pickValue(provider, model)) }
    }

    /** 收藏 / 取消收藏:先改界面,存不上再改回去 */
    fun setFavorite(key: String, on: Boolean) {
        val before = _ui.value.favorites
        val next = if (on) before.filterNot { it == key } + key else before.filterNot { it == key }
        _ui.update { it.copy(favorites = next) }
        viewModelScope.launch {
            runCatching { repo.setFavorites(next) }
                .onSuccess { saved -> _ui.update { it.copy(favorites = saved) } }
                .onFailure { e -> _ui.update { it.copy(favorites = before, message = e.userText()) } }
        }
    }

    /** 发出去了返回 true(图太大、带过来的文件还没传完时不发,输入框里的字留着) */
    fun send(text: String): Boolean {
        val (provider, model) = _ui.value.current ?: return false
        // 带过来的文件要传完才有 id 交给助手:没传完先不发,不想等可以点 × 不带它们
        val attached = askInbox.attachments.value
        if (attached.busy) {
            _ui.update { it.copy(message = appContext.getString(xyz.yophon.gopan.R.string.assistant_attached_wait)) }
            return false
        }
        val images = ChatImages.fitBudget(_ui.value.pendingImages)
        if (images == null) {
            _ui.update { it.copy(message = appContext.getString(xyz.yophon.gopan.R.string.assistant_images_too_large)) }
            return false
        }
        _ui.update { it.copy(pendingImages = emptyList()) }
        val ready = attached.ready
        engine.send(
            SendArgs(
                text = text,
                context = AssistantLogic.withAttached(context, ready.map { AssistantLogic.Selected(it.nodeId.orEmpty(), it.name, folder = false) }),
                images = images,
                provider = SendArgs.Provider(provider.id, provider.name, provider.kind, provider.baseUrl, provider.site),
                model = model,
                mode = if (_ui.value.direct && !provider.site) "direct" else "proxy",
                modelInfo = AssistantLogic.modelInfo(provider.info(model)),
            ),
        )
        // 带上的文件随这句话交出去了;发的这一会儿新带来的留着
        askInbox.consumeAttached(ready.map { it.key }.toSet())
        return true
    }

    fun stop() = engine.stop()

    fun answer(answer: String) = engine.answer(answer)

    fun newChat() {
        _ui.update { it.copy(stale = null) }
        engine.newChat()
    }

    fun loadHistory() {
        viewModelScope.launch {
            runCatching { repo.conversations() }
                .onSuccess { list -> _ui.update { it.copy(history = list) } }
                .onFailure { e -> _ui.update { it.copy(history = it.history ?: emptyList(), message = e.userText()) } }
        }
    }

    fun open(row: AiConversationRow) {
        engine.open(row.id, server = row.runner == "SERVER")
        _ui.update { it.copy(stale = null) }
        if (row.providerId.isNullOrEmpty() && row.model.isEmpty()) return
        // 原来的模型不能用了就标出来,不悄悄换成别的(doc/40)
        val available = _ui.value.available
        val why = AssistantLogic.staleReason(available, row.providerId, row.model)
        if (why != null) {
            _ui.update { it.copy(stale = "${row.model.ifEmpty { "原来的模型" }}($why)") }
            return
        }
        available.firstOrNull { it.id == row.providerId }?.let { pick(it, row.model) }
    }

    fun delete(row: AiConversationRow) {
        viewModelScope.launch {
            runCatching { repo.deleteConversation(row.id) }
                .onSuccess {
                    if (chat.value.conversation?.id == row.id) engine.newChat()
                    _ui.update { u -> u.copy(history = u.history?.filterNot { it.id == row.id }) }
                }
                .onFailure { e -> _ui.update { it.copy(message = e.userText()) } }
        }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

/** 给用户看的出错原因 */
internal fun Throwable.userText(): String = (this as? GopanException ?: toGopanException()).message ?: "出错了"
