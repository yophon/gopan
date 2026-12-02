package xyz.yophon.gopan.core.data.desknote

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.Immutable
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import xyz.yophon.gopan.core.data.NodesRepository
import xyz.yophon.gopan.core.data.text.TextFilesRepository
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.await
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.core.network.toGopanException
import xyz.yophon.gopan.core.transfer.upload.InitResult
import xyz.yophon.gopan.core.transfer.upload.PartUploader
import xyz.yophon.gopan.core.transfer.upload.UploadApi
import xyz.yophon.gopan.graphql.CreateDeskNoteMutation
import xyz.yophon.gopan.graphql.CreateFolderMutation
import xyz.yophon.gopan.graphql.DeleteNodesMutation
import xyz.yophon.gopan.graphql.DeskNoteFilesQuery
import xyz.yophon.gopan.graphql.DeskNoteFolderQuery
import xyz.yophon.gopan.graphql.NodePreviewQuery
import xyz.yophon.gopan.graphql.type.NodeKind
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/** 便签文件夹里的一个文件 */
@Immutable
data class DeskNoteFile(val id: String, val parentId: String?, val name: String, val sha256: String?, val updatedAt: String) {
    /** 便签 id:文件名去掉 .json(条目链接到别的便签时记的就是它,doc/39 九) */
    val noteId: String get() = name.substringBeforeLast('.')
}

@Immutable
data class DeskNoteEntry(val file: DeskNoteFile, val note: DeskNote)

/** 便签图片:节点 id + 列表里给的缩略图地址(刚传上去还没生成时为空) */
@Immutable
data class DeskNoteImage(val id: String, val thumbUrl: String?)

/** 便签文件夹:[id] 为 null 是根目录;[missing] 是还没有这个文件夹(桌面端没同步上来过) */
data class DeskNoteFolder(val id: String?, val missing: Boolean)

/**
 * DeskNote 便签的网盘读写(doc/39 八),和网页端 composables/desknotes.ts 对应:
 * 便签文件夹在哪(记在本机)、列出所有便签、新建 / 删除整张、快速添加,
 * 便签图片(放在便签所在文件夹的 images/ 里,名字由内容决定)的列表和上传。失败抛 GopanException。
 */
@Singleton
class DeskNotesRepository @Inject constructor(
    private val apollo: ApolloClient,
    private val texts: TextFilesRepository,
    private val nodes: NodesRepository,
    private val uploads: UploadApi,
    private val prefs: DataStore<Preferences>,
    @Named(PartUploader.TRANSFER_CLIENT) private val http: OkHttpClient,
    @ApplicationContext private val context: Context,
) {
    // ---------- 便签文件夹、快速添加的目标(记在本机) ----------

    val folderPath: Flow<String> = prefs.data.map { normPath(it[FOLDER_KEY] ?: DeskNotes.DEFAULT_FOLDER) }

    suspend fun setFolderPath(path: String) {
        prefs.edit { it[FOLDER_KEY] = normPath(path.ifBlank { DeskNotes.DEFAULT_FOLDER }) }
    }

    val quickTarget: Flow<String?> = prefs.data.map { it[QUICK_KEY] }

    suspend fun setQuickTarget(id: String) {
        prefs.edit { it[QUICK_KEY] = id }
    }

    suspend fun resolveFolder(path: String): DeskNoteFolder {
        val p = normPath(path)
        if (p == "/") return DeskNoteFolder(null, false)
        val hit = apollo.query(DeskNoteFolderQuery(p)).execute().requireData().nodesByPaths.firstOrNull { it.kind == NodeKind.FOLDER }
        return if (hit != null) DeskNoteFolder(hit.id, false) else DeskNoteFolder(null, true)
    }

    /** 找文件夹,没有就一层层建出来 */
    suspend fun ensureFolder(path: String): String? {
        val p = normPath(path)
        if (p == "/") return null
        var parent: String? = null
        var sofar = ""
        for (seg in p.split('/').filter { it.isNotEmpty() }) {
            sofar += "/$seg"
            val found = resolveFolder(sofar)
            if (!found.missing) {
                parent = found.id
                continue
            }
            parent = try {
                apollo.mutation(CreateFolderMutation(Optional.presentIfNotNull(parent), seg)).execute().requireData().createFolder.nodeItem.id
            } catch (e: GopanException) {
                // 别处同时建了:再找一次
                resolveFolder(sofar).takeIf { !it.missing }?.id ?: throw e
            }
        }
        return parent
    }

    // ---------- 列出便签 ----------

    private data class FolderItem(val file: DeskNoteFile, val folder: Boolean, val size: Long, val thumbUrl: String?)

    private suspend fun listFolder(parentId: String?): List<FolderItem> {
        val out = mutableListOf<FolderItem>()
        var cursor: String? = null
        repeat(MAX_PAGES) {
            val page = apollo.query(DeskNoteFilesQuery(Optional.presentIfNotNull(parentId), Optional.presentIfNotNull(cursor)))
                .execute().requireData().children
            page.items.forEach { n ->
                out += FolderItem(
                    DeskNoteFile(n.id, n.parentId, n.name, n.sha256, n.updatedAt),
                    folder = n.kind == NodeKind.FOLDER,
                    size = n.size ?: 0L,
                    thumbUrl = n.preview.thumbUrl,
                )
            }
            cursor = page.nextCursor ?: return out
        }
        return out
    }

    /** 读过的便签内容,按节点 id 记着;sha256 没变就不再读 */
    private val cache = ConcurrentHashMap<String, Pair<String, DeskNote?>>()

    /** 文件夹里所有的便签(认不出来的 json 跳过),新改的在前 */
    suspend fun loadNotes(folderId: String?): List<DeskNoteEntry> = coroutineScope {
        val files = listFolder(folderId).filter { !it.folder && DeskNotes.isName(it.file.name) && it.size < MAX_NOTE_BYTES }
        val gate = Semaphore(PARALLEL_READS)
        files.map { f ->
            async {
                val hit = cache[f.file.id]
                val note = if (hit != null && f.file.sha256 != null && hit.first == f.file.sha256) hit.second else gate.withPermit {
                    runCatching { texts.read(f.file.id) }.getOrNull()?.let { t ->
                        DeskNotes.parse(t.content).also { cache[f.file.id] = t.sha256 to it }
                    }
                }
                note?.let { DeskNoteEntry(f.file, it) }
            }
        }.awaitAll().filterNotNull()
    }

    /** 新建一张便签(文件名照桌面端的规则),返回节点 id;桌面端下一次同步会把它拉下来摆到桌面上 */
    suspend fun create(folderId: String?, like: DeskNote?): String = createWith(folderId, like).file.id

    /** 新建一张带标题和条目的便签(转成便签用,doc/39 九);返回的 entry 里 file.name 去掉 .json 就是便签 id */
    suspend fun createWith(folderId: String?, like: DeskNote?, title: String = "新便签", items: List<JsonObject> = emptyList()): DeskNoteEntry {
        val note = DeskNotes.newNote(title, like, items)
        val name = "${DeskNotes.newId()}.json"
        val id = apollo.mutation(
            CreateDeskNoteMutation(Optional.presentIfNotNull(folderId), name, Optional.present(DeskNotes.serialize(note))),
        ).execute().requireData().createTextFile.id
        nodes.markChanged()
        return DeskNoteEntry(DeskNoteFile(id, folderId, name, null, ""), note)
    }

    /** 删掉整张便签:进网盘回收站,桌面端同步时跟着删(进它自己的回收站) */
    suspend fun delete(id: String) {
        apollo.mutation(DeleteNodesMutation(listOf(id))).execute().requireData()
        cache.remove(id)
        nodes.markChanged()
    }

    /** 快速添加:往一张便签最后加一条,走和清单同一套写回(桌面端同时在改时重放,不盖掉) */
    suspend fun append(nodeId: String, text: String) {
        val sync = DeskNoteSync(
            read = { texts.read(nodeId).let { it.content to it.sha256 } },
            write = { content, base -> texts.save(nodeId, content, base) },
            isConflict = { e -> e.toGopanException().code == EDIT_CONFLICT },
        )
        if (!sync.load()) throw GopanException(GopanErrors.INVALID_INPUT, "这个文件不是 DeskNote 便签")
        when (val r = sync.persist(DeskNoteOp.Add(text))) {
            DeskNoteSaveResult.Saved -> Unit
            DeskNoteSaveResult.Gone -> Unit
            is DeskNoteSaveResult.Failed -> throw (r.error?.toGopanException() ?: GopanException(GopanErrors.UNKNOWN, "保存失败"))
        }
    }

    // ---------- 图片 ----------

    private suspend fun imageDir(parentId: String?): String? =
        listFolder(parentId).firstOrNull { it.folder && it.file.name == DeskNotes.IMAGE_DIR }?.file?.id

    /** 便签所在文件夹的图片:文件名 → 节点 */
    suspend fun images(parentId: String?): Map<String, DeskNoteImage> {
        val dir = imageDir(parentId) ?: return emptyMap()
        return listFolder(dir).filter { !it.folder }.associate { it.file.name to DeskNoteImage(it.file.id, it.thumbUrl) }
    }

    /** 看大图用的地址(15 分钟有效) */
    suspend fun imageUrl(id: String): String? {
        val p = apollo.query(NodePreviewQuery(id)).execute().requireData().node.preview
        return p.largeUrl ?: p.contentUrl ?: p.thumbUrl
    }

    /**
     * 传一张图到便签所在文件夹的 images/,返回文件名(写进条目的 image)。
     * 名字由内容决定:已经有同名的就是同一张,不用再传;两边同时传同一张也只留一份(覆盖而不是改名)。
     */
    suspend fun uploadImage(parentId: String?, uri: Uri, existing: Map<String, DeskNoteImage>): String {
        val (bytes, mime) = withContext(Dispatchers.IO) {
            val type = context.contentResolver.getType(uri)?.lowercase().orEmpty()
            if (!type.startsWith("image/")) throw GopanException(GopanErrors.INVALID_INPUT, "只能加图片")
            val data = context.contentResolver.openInputStream(uri)?.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > DeskNotes.IMAGE_MAX_BYTES) throw GopanException(GopanErrors.INVALID_INPUT, "图片超过 20 MB")
                }
                out.toByteArray()
            } ?: throw GopanException(GopanErrors.NOT_FOUND, "读不到这张图")
            if (data.isEmpty()) throw GopanException(GopanErrors.INVALID_INPUT, "空文件")
            // 桌面端只认 png / jpg / gif / webp / bmp:相册里的 HEIC 等先解码、转成 JPEG
            if (type in DeskNotes.IMAGE_TYPES) data to type else toJpeg(data) to "image/jpeg"
        }
        val sha = withContext(Dispatchers.Default) {
            MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        }
        val name = DeskNotes.imageName(sha, mime)
        if (name in existing) return name
        val dir = imageDir(parentId) ?: try {
            apollo.mutation(CreateFolderMutation(Optional.presentIfNotNull(parentId), DeskNotes.IMAGE_DIR)).execute().requireData().createFolder.nodeItem.id
        } catch (e: GopanException) {
            imageDir(parentId) ?: throw e
        }
        when (val r = uploads.init(dir, name, sha, bytes.size.toLong(), replace = true)) {
            is InitResult.Instant -> Unit
            is InitResult.Session -> {
                val s = r.session
                for (p in s.partUrls) {
                    val from = ((p.partNumber - 1) * s.partSize).toInt()
                    val to = minOf(from + s.partSize.toInt(), bytes.size)
                    val body = bytes.copyOfRange(from, to).toRequestBody(OCTET)
                    http.newCall(Request.Builder().url(p.url).put(body).build()).await().use { resp ->
                        if (!resp.isSuccessful) throw GopanException(GopanErrors.HTTP, "图片没传上去(HTTP ${resp.code})")
                    }
                }
                // 服务端在后台校验内容,校验完之前回 UPLOAD_PROCESSING:隔一秒再问
                for (i in 0..MAX_COMPLETE_POLLS) {
                    try {
                        uploads.complete(s.id)
                        break
                    } catch (e: GopanException) {
                        if (e.code != GopanErrors.UPLOAD_PROCESSING || i == MAX_COMPLETE_POLLS) throw e
                        delay(1000)
                    }
                }
            }
        }
        nodes.markChanged()
        return name
    }

    private fun toJpeg(data: ByteArray): ByteArray {
        val bmp = android.graphics.BitmapFactory.decodeByteArray(data, 0, data.size)
            ?: throw GopanException(GopanErrors.INVALID_INPUT, "这张图的格式认不出来(只能加 png、jpg、gif、webp、bmp、heic)")
        val out = java.io.ByteArrayOutputStream()
        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
        bmp.recycle()
        return out.toByteArray()
    }

    companion object {
        private const val JPEG_QUALITY = 90
        private val FOLDER_KEY = stringPreferencesKey("desknote_folder")
        private val QUICK_KEY = stringPreferencesKey("desknote_quick_target")
        private val OCTET = "application/octet-stream".toMediaType()
        private const val EDIT_CONFLICT = "EDIT_CONFLICT"
        private const val MAX_PAGES = 50
        private const val PARALLEL_READS = 6
        private const val MAX_NOTE_BYTES = 1L shl 20
        private const val MAX_COMPLETE_POLLS = 120

        /** 规范成 /a/b 的样子;空的当根目录 / */
        fun normPath(p: String): String = "/" + p.split('/').map { it.trim() }.filter { it.isNotEmpty() }.joinToString("/")
    }
}
