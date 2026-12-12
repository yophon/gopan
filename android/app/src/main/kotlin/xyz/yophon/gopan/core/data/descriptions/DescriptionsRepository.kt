package xyz.yophon.gopan.core.data.descriptions

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.ClearNodeDescriptionMutation
import xyz.yophon.gopan.graphql.GenerateNodeDescriptionMutation
import xyz.yophon.gopan.graphql.NodeDescriptionQuery
import xyz.yophon.gopan.graphql.SetNodeDescriptionMutation
import xyz.yophon.gopan.graphql.fragment.NodeDescriptionFields
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 文件描述(doc/51):属主私有的一段说明。[source] 为 AI 是自动整理按规则只填空白时写的;
 * 手写的(含确认保存的 AI 草稿)是 MANUAL,[aiModel] 记着草稿出自哪个模型。
 */
@Immutable
data class NodeDescription(
    val text: String,
    val source: DescriptionSource,
    val aiModel: String?,
    val updatedAt: String,
)

enum class DescriptionSource {
    MANUAL,
    AI,
    UNKNOWN,
    ;

    companion object {
        fun of(raw: String): DescriptionSource = entries.firstOrNull { it.name == raw } ?: UNKNOWN
    }
}

/** AI 写的草稿:不落库,要用户看过(可改)后自己保存。[basis]:TEXT / OCR / IMAGE / META */
@Immutable
data class DescriptionDraft(
    val text: String,
    val providerId: String,
    val model: String,
    val basis: String,
    val inputTokens: Long,
    val outputTokens: Long,
    val cost: AiMoney?,
)

/** 只在详情里按需查,不进列表缓存、不落盘。失败抛 GopanException(CONFLICT / CAPABILITY_OFF / NOT_FOUND…) */
interface DescriptionsRepository {
    /** 没写过为 null */
    suspend fun description(nodeId: String): NodeDescription?

    /**
     * 保存;[text] 去掉首尾空白后为空 = 清除。[expectedUpdatedAt] 是开始编辑时看到的 updatedAt(当时没有传 null),
     * 对不上服务端回 CONFLICT。保存 AI 草稿时带上 [aiModel]。返回保存后的(清除了为 null)
     */
    suspend fun save(nodeId: String, text: String, aiModel: String?, expectedUpdatedAt: String?): NodeDescription?

    suspend fun clear(nodeId: String)

    /** 只写草稿,不保存、不改名 */
    suspend fun generate(nodeId: String, providerId: String, model: String): DescriptionDraft
}

@Singleton
class ApolloDescriptionsRepository @Inject constructor(private val apollo: ApolloClient) : DescriptionsRepository {

    override suspend fun description(nodeId: String): NodeDescription? =
        apollo.query(NodeDescriptionQuery(nodeId)).execute().requireData().node.description?.nodeDescriptionFields?.toDomain()

    override suspend fun save(nodeId: String, text: String, aiModel: String?, expectedUpdatedAt: String?): NodeDescription? =
        apollo.mutation(
            SetNodeDescriptionMutation(
                nodeId = nodeId,
                text = text,
                aiModel = Optional.presentIfNotNull(aiModel),
                // 没有描述时也显式传 null:服务端据此知道「当时没有」
                expectedUpdatedAt = Optional.present(expectedUpdatedAt),
            ),
        ).execute().requireData().setNodeDescription.description?.nodeDescriptionFields?.toDomain()

    override suspend fun clear(nodeId: String) {
        apollo.mutation(ClearNodeDescriptionMutation(nodeId)).execute().requireData()
    }

    override suspend fun generate(nodeId: String, providerId: String, model: String): DescriptionDraft {
        val d = apollo.mutation(GenerateNodeDescriptionMutation(nodeId, providerId, model)).execute().requireData().generateNodeDescription
        return DescriptionDraft(
            text = d.text,
            providerId = d.providerId,
            model = d.model,
            basis = d.basis,
            inputTokens = d.inputTokens,
            outputTokens = d.outputTokens,
            cost = d.cost?.let { AiMoney(it.amount, it.currency) },
        )
    }

    private fun NodeDescriptionFields.toDomain() = NodeDescription(text, DescriptionSource.of(source.rawValue), aiModel, updatedAt)
}

@Module
@InstallIn(SingletonComponent::class)
abstract class DescriptionsModule {
    @Binds
    abstract fun bindDescriptionsRepository(impl: ApolloDescriptionsRepository): DescriptionsRepository
}
