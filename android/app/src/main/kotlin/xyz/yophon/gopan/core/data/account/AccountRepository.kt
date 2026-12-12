package xyz.yophon.gopan.core.data.account

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.MyAccountQuery
import xyz.yophon.gopan.graphql.MyAuditLogQuery
import xyz.yophon.gopan.graphql.MyCapabilitiesQuery
import xyz.yophon.gopan.graphql.SetMyCapabilityMutation
import xyz.yophon.gopan.graphql.fragment.AccountUsageFields
import xyz.yophon.gopan.graphql.fragment.AiPurposeUsageFields
import xyz.yophon.gopan.graphql.fragment.AuditEntryFields
import xyz.yophon.gopan.graphql.fragment.CapabilityFields
import xyz.yophon.gopan.graphql.type.Capability
import javax.inject.Inject
import javax.inject.Singleton

/** 分账号能力(doc/52);[UNKNOWN] 是新版服务端加的、这里还不认识的 */
enum class CapabilityKey {
    AUTO_RENAME,
    AI_DESCRIBE,
    UNKNOWN,
    ;

    companion object {
        fun of(raw: String): CapabilityKey = entries.firstOrNull { it.name == raw } ?: UNKNOWN
    }
}

/**
 * 一种能力对某个账号生不生效:站点总开关、管理员对这个账号的允许、本人开关([selfEnabled] 为 null = 不需要本人打开)。
 * [reason] 是不生效的原因(服务端给的中文),生效为空串。
 */
@Immutable
data class CapabilityState(
    val key: CapabilityKey,
    val rawKey: String,
    val label: String,
    val siteEnabled: Boolean,
    val accountAllowed: Boolean,
    val selfEnabled: Boolean?,
    val effective: Boolean,
    val reason: String,
)

/** 某种用途的 AI 用量;用途:CHAT / TEST / VISION_TEXT / DESCRIBE */
@Immutable
data class AiPurposeUsage(
    val purpose: String,
    val requests: Int,
    val inputTokens: Long,
    val outputTokens: Long,
    val cost: List<AiMoney>,
)

/** 一个账号的用量。管理员看的 AI 部分只含站点提供的服务;本人看的含自己加的 */
@Immutable
data class AccountUsage(
    val quotaBytes: Long,
    val usedBytes: Long,
    val fileCount: Int,
    val folderCount: Int,
    val trashCount: Int,
    val trashBytes: Long,
    val shareCount: Int,
    val linkCount: Int,
    val aiDays: Int,
    val aiRequests: Int,
    val aiInputTokens: Long,
    val aiOutputTokens: Long,
    val aiCost: List<AiMoney>,
    val aiTokensToday: Long,
    val aiByPurpose: List<AiPurposeUsage>,
)

/**
 * 一条管理记录(管理员做的、本人的账号操作)。[action] 是 AuditAction 的原样写法;
 * [changes] 是 JSON 对象 `{"字段":{"from":…,"to":…}}`,密码、key 这类服务端已经只写「已更改」。
 */
@Immutable
data class AuditEntry(
    val id: String,
    val at: String,
    val actorId: String?,
    val actorName: String,
    /** WEB / MCP / CLI / SYSTEM */
    val via: String,
    val action: String,
    /** USER / SITE / AI_PROVIDER / LINK / TASKS */
    val targetKind: String,
    val targetId: String?,
    val targetName: String,
    val changes: String,
    val summary: String,
    /** 服务端已经把末段打了码 */
    val ip: String,
)

@Immutable
data class AuditPage(val items: List<AuditEntry>, val nextCursor: String?)

@Immutable
data class MyAccount(
    val username: String,
    val isAdmin: Boolean,
    val createdAt: String,
    val usage: AccountUsage,
    val capabilities: List<CapabilityState>,
)

/** 本人的账号页:用量、能力、和我账号有关的记录。失败抛 GopanException。 */
interface AccountRepository {
    suspend fun myAccount(): MyAccount

    /** 只要能力(自动规则页顶上那句用) */
    suspend fun myCapabilities(): List<CapabilityState>

    /** 新的在前;nextCursor 为 null 表示到底 */
    suspend fun myAuditLog(cursor: String?): AuditPage

    /** 本人开关(目前只有 AUTO_RENAME) */
    suspend fun setMyCapability(key: CapabilityKey, enabled: Boolean): CapabilityState
}

@Singleton
class ApolloAccountRepository @Inject constructor(private val apollo: ApolloClient) : AccountRepository {

    override suspend fun myAccount(): MyAccount {
        val a = apollo.query(MyAccountQuery()).execute().requireData().myAccount
        return MyAccount(
            username = a.username,
            isAdmin = a.isAdmin,
            createdAt = a.createdAt,
            usage = a.usage.accountUsageFields.toDomain(),
            capabilities = a.capabilities.map { it.capabilityFields.toDomain() },
        )
    }

    override suspend fun myCapabilities(): List<CapabilityState> =
        apollo.query(MyCapabilitiesQuery()).execute().requireData().myAccount.capabilities.map { it.capabilityFields.toDomain() }

    override suspend fun myAuditLog(cursor: String?): AuditPage {
        val p = apollo.query(MyAuditLogQuery(cursor = Optional.presentIfNotNull(cursor), limit = Optional.present(PAGE_SIZE)))
            .execute().requireData().myAuditLog
        return AuditPage(p.items.map { it.auditEntryFields.toDomain() }, p.nextCursor)
    }

    override suspend fun setMyCapability(key: CapabilityKey, enabled: Boolean): CapabilityState =
        apollo.mutation(SetMyCapabilityMutation(key.toWire(), enabled)).execute().requireData().setMyCapability.capabilityFields.toDomain()

    companion object {
        const val PAGE_SIZE = 50
    }
}

internal fun CapabilityKey.toWire(): Capability = Capability.safeValueOf(name)

internal fun CapabilityFields.toDomain() = CapabilityState(
    key = CapabilityKey.of(key.rawValue),
    rawKey = key.rawValue,
    label = label,
    siteEnabled = siteEnabled,
    accountAllowed = accountAllowed,
    selfEnabled = selfEnabled,
    effective = effective,
    reason = reason,
)

internal fun AiPurposeUsageFields.toDomain() = AiPurposeUsage(
    purpose = purpose,
    requests = requests,
    inputTokens = inputTokens,
    outputTokens = outputTokens,
    cost = cost.map { AiMoney(it.amount, it.currency) },
)

internal fun AccountUsageFields.toDomain() = AccountUsage(
    quotaBytes = quotaBytes,
    usedBytes = usedBytes,
    fileCount = fileCount,
    folderCount = folderCount,
    trashCount = trashCount,
    trashBytes = trashBytes,
    shareCount = shareCount,
    linkCount = linkCount,
    aiDays = aiDays,
    aiRequests = aiRequests,
    aiInputTokens = aiInputTokens,
    aiOutputTokens = aiOutputTokens,
    aiCost = aiCost.map { AiMoney(it.amount, it.currency) },
    aiTokensToday = aiTokensToday,
    aiByPurpose = aiByPurpose.map { it.aiPurposeUsageFields.toDomain() },
)

internal fun AuditEntryFields.toDomain() = AuditEntry(
    id = id,
    at = at,
    actorId = actorId,
    actorName = actorName,
    via = via,
    action = action.rawValue,
    targetKind = targetKind,
    targetId = targetId,
    targetName = targetName,
    changes = changes,
    summary = summary,
    ip = ip,
)

@Module
@InstallIn(SingletonComponent::class)
abstract class AccountModule {
    @Binds
    abstract fun bindAccountRepository(impl: ApolloAccountRepository): AccountRepository

    @Binds
    abstract fun bindAdminAccountsRepository(impl: xyz.yophon.gopan.core.data.admin.ApolloAdminAccountsRepository): xyz.yophon.gopan.core.data.admin.AdminAccountsRepository
}
