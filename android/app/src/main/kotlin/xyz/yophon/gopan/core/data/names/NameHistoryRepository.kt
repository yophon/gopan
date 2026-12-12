package xyz.yophon.gopan.core.data.names

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.exception.ApolloHttpException
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.NodeNameHistoryQuery
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 名称历史里一条的来历。只有服务端明说 upload 的才算「上传时的名称」;
 * initial 是其他起点(新建、复制、解压,或记录之前就有的旧文件),不能当成上传名。
 */
enum class NameOrigin {
    UPLOAD,
    INITIAL,
    RENAME,

    /** 以后服务端加的新类型:只显示名字和时间,不贴标签 */
    OTHER,
    ;

    companion object {
        fun of(raw: String): NameOrigin = when (raw.trim().lowercase()) {
            "upload" -> UPLOAD
            "initial" -> INITIAL
            "rename" -> RENAME
            else -> OTHER
        }
    }
}

/** 名称历史的一条:用过的名字、从什么时候起叫这个名字、怎么来的 */
@Immutable
data class NameEntry(val name: String, val at: String, val origin: NameOrigin)

/**
 * 文件 / 文件夹的名称历史(只有所有者能看)。失败抛 GopanException;
 * 服务端太旧、不认这个查询时 [isNameHistoryUnsupported] 为 true。
 */
interface NameHistoryRepository {
    /** 从新到旧,第一条是现在的名字 */
    suspend fun history(nodeId: String): List<NameEntry>
}

@Singleton
class ApolloNameHistoryRepository @Inject constructor(private val apollo: ApolloClient) : NameHistoryRepository {
    override suspend fun history(nodeId: String): List<NameEntry> =
        apollo.query(NodeNameHistoryQuery(nodeId)).execute().requireData().nodeNameHistory.map {
            NameEntry(name = it.name, at = it.at, origin = NameOrigin.of(it.kind))
        }
}

/**
 * 服务端没有 nodeNameHistory(升级前的旧版本):gqlgen 校验查询时就拒了,
 * 按 graphql-response+json 回 400、按 application/json 回 422,body 里的 code 是 GRAPHQL_VALIDATION_FAILED。
 * 我们发的查询是写死的,校验不过只可能是服务端不认识这个字段。
 */
fun GopanException.isNameHistoryUnsupported(): Boolean =
    code == GopanErrors.GRAPHQL_VALIDATION_FAILED ||
        (code == GopanErrors.HTTP && (cause as? ApolloHttpException)?.statusCode in setOf(400, 422))

@Module
@InstallIn(SingletonComponent::class)
abstract class NameHistoryModule {
    @Binds
    abstract fun bindNameHistoryRepository(impl: ApolloNameHistoryRepository): NameHistoryRepository
}
