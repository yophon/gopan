package xyz.yophon.gopan.feature.drive

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.names.NameEntry
import xyz.yophon.gopan.core.data.names.NameHistoryRepository
import xyz.yophon.gopan.core.data.names.NameOrigin
import xyz.yophon.gopan.core.data.names.isNameHistoryUnsupported
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.core.network.toGopanException
import javax.inject.Inject

sealed interface NameHistoryStatus {
    data object Loading : NameHistoryStatus

    /** 从新到旧,第一条是现在的名字 */
    @Immutable
    data class Content(val entries: List<NameEntry>) : NameHistoryStatus

    /** 服务端太旧,没有名称历史 */
    data object Unsupported : NameHistoryStatus

    data class Error(val message: String) : NameHistoryStatus
}

/** 一条名字在列表里贴的标签 */
enum class NameRole { CURRENT, UPLOADED, EARLIEST, FORMER }

/**
 * 第 [index] 条(0 = 最新)该贴哪些标签:第一条是「当前名称」;只有 upload 才叫「上传时的名称」,
 * initial 只说是「最早记录的名称」(可能是新建、复制来的,或记录之前的旧文件);其余旧名字是「曾用名」。
 */
fun nameRoles(index: Int, entry: NameEntry): List<NameRole> = buildList {
    if (index == 0) add(NameRole.CURRENT)
    when (entry.origin) {
        NameOrigin.UPLOAD -> add(NameRole.UPLOADED)
        NameOrigin.INITIAL -> add(NameRole.EARLIEST)
        NameOrigin.RENAME, NameOrigin.OTHER -> if (index > 0) add(NameRole.FORMER)
    }
}

/**
 * 列表上方一句话(与网页端一致)。没有上传记录时不说「上传后」,也不说「没改过名」——
 * 起点之前改没改过名,服务端并不知道。
 */
fun nameHistorySummary(entries: List<NameEntry>): UiText? {
    if (entries.isEmpty()) return null
    val renames = entries.count { it.origin == NameOrigin.RENAME }
    return when {
        entries.any { it.origin == NameOrigin.UPLOAD } ->
            if (renames > 0) UiText.Res(R.string.names_summary_upload_renamed, renames) else UiText.Res(R.string.names_summary_upload_kept)
        renames > 0 -> UiText.Res(R.string.names_summary_renamed, renames)
        else -> UiText.Res(R.string.names_summary_no_renames)
    }
}

/** 名称历史弹层:打开一次查一次,不进缓存、不落盘 */
@HiltViewModel
class NameHistoryViewModel @Inject constructor(private val repo: NameHistoryRepository) : ViewModel() {

    private val _status = MutableStateFlow<NameHistoryStatus>(NameHistoryStatus.Loading)
    val status: StateFlow<NameHistoryStatus> = _status.asStateFlow()

    private var nodeId: String? = null
    private var token: Long? = null
    private var job: Job? = null

    /** 每打开一次弹层([token] 不同)重新查;旋转屏幕(同一个 token)不重复查 */
    fun open(nodeId: String, token: Long) {
        if (this.nodeId == nodeId && this.token == token) return
        this.nodeId = nodeId
        this.token = token
        fetch()
    }

    fun retry() {
        if (_status.value !is NameHistoryStatus.Loading) fetch()
    }

    private fun fetch() {
        val id = nodeId ?: return
        job?.cancel()
        _status.value = NameHistoryStatus.Loading
        job = viewModelScope.launch {
            gopanResult { repo.history(id) }
                .onSuccess { _status.value = NameHistoryStatus.Content(it) }
                .onFailure { e ->
                    val error = e.toGopanException()
                    _status.value = if (error.isNameHistoryUnsupported()) {
                        NameHistoryStatus.Unsupported
                    } else {
                        NameHistoryStatus.Error(error.message ?: "加载失败")
                    }
                }
        }
    }
}
