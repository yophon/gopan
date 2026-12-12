package xyz.yophon.gopan.feature.search

import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.flow.first
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.data.desknote.DeskNotesRepository
import javax.inject.Inject

/** 便签文件夹此刻的样子:[folderId] 为 null 是根目录;[missing] 是还没有这个文件夹(桌面端没同步上来过) */
data class NoteSnapshot(val folderId: String?, val missing: Boolean, val entries: List<DeskNoteEntry>) {
    /** 便签文件的节点 id:内容搜索的结果里去掉它们(片段是原始 json,便签那一组里有) */
    val fileIds: Set<String> get() = entries.mapTo(HashSet()) { it.file.id }
}

/** 统一搜索读便签用;测试里换成假的 */
interface NoteSearchSource {
    /** 读便签文件夹里所有的便签;失败抛 GopanException */
    suspend fun load(): NoteSnapshot
}

/**
 * 复用便签总览的读法(DeskNotesRepository):文件夹路径记在本机,便签内容按 sha256 缓存,只读变了的。
 * 服务端没有便签的搜索接口,读出来在手机上按标题和条目文字找。
 */
class DeskNoteSearchSource @Inject constructor(private val repo: DeskNotesRepository) : NoteSearchSource {
    override suspend fun load(): NoteSnapshot {
        val folder = repo.resolveFolder(repo.folderPath.first())
        if (folder.missing) return NoteSnapshot(null, missing = true, entries = emptyList())
        return NoteSnapshot(folder.id, missing = false, entries = repo.loadNotes(folder.id))
    }
}

@Module
@InstallIn(SingletonComponent::class)
abstract class SearchModule {
    @Binds
    abstract fun bindNoteSearchSource(impl: DeskNoteSearchSource): NoteSearchSource
}
