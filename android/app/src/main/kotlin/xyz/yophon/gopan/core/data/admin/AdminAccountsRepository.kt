package xyz.yophon.gopan.core.data.admin

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.data.account.AccountUsage
import xyz.yophon.gopan.core.data.account.AiPurposeUsage
import xyz.yophon.gopan.core.data.account.AuditEntry
import xyz.yophon.gopan.core.data.account.AuditPage
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.data.account.toDomain
import xyz.yophon.gopan.core.data.account.toWire
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.AdminAuditLogQuery
import xyz.yophon.gopan.graphql.AdminRevokeAllSessionsMutation
import xyz.yophon.gopan.graphql.AdminRevokeSessionMutation
import xyz.yophon.gopan.graphql.AdminSetAdminMutation
import xyz.yophon.gopan.graphql.AdminSetCapabilityMutation
import xyz.yophon.gopan.graphql.AdminSetSiteSettingsMutation
import xyz.yophon.gopan.graphql.AdminSiteSettingsQuery
import xyz.yophon.gopan.graphql.AdminUsageQuery
import xyz.yophon.gopan.graphql.AdminUserDetailQuery
import xyz.yophon.gopan.graphql.AdminUserListQuery
import xyz.yophon.gopan.graphql.fragment.AdminUserFields
import xyz.yophon.gopan.graphql.type.AdminUserFilter
import xyz.yophon.gopan.graphql.type.AdminUserOrder
import xyz.yophon.gopan.graphql.type.AdminUserRole
import xyz.yophon.gopan.graphql.type.AdminUserStatus
import xyz.yophon.gopan.graphql.type.AuditAction
import xyz.yophon.gopan.graphql.type.AuditFilter
import xyz.yophon.gopan.graphql.type.SiteSettingsInput
import javax.inject.Inject
import javax.inject.Singleton

/** 站点总开关(doc/52):自动改名默认关,AI 描述默认开 */
@Immutable
data class SiteSettings(val autoRename: Boolean, val aiDescribe: Boolean)

enum class UserRoleFilter { ADMIN, USER }

enum class UserStatusFilter { ACTIVE, DISABLED }

/** 用户列表的排序;默认 CREATED(新的在前) */
enum class UserOrder { CREATED, USERNAME, USED, LAST_SEEN, AI_TOKENS }

/** 用户列表的查询条件;全默认 = 不筛选 */
@Immutable
data class UserQuery(
    val q: String = "",
    val role: UserRoleFilter? = null,
    val status: UserStatusFilter? = null,
    val order: UserOrder = UserOrder.CREATED,
)

@Immutable
data class AdminUserPage(val items: List<AdminUser>, val total: Int, val nextCursor: String?)

/** 管理员看到的某个账号的一个登录设备 */
@Immutable
data class AdminSession(
    val familyId: String,
    val userAgent: String,
    val ip: String,
    val createdAt: String,
    val lastSeenAt: String,
    val revokedAt: String?,
    val active: Boolean,
)

@Immutable
data class AdminUserDetail(
    val user: AdminUser,
    val usage: AccountUsage,
    val capabilities: List<CapabilityState>,
    val sessions: List<AdminSession>,
    val recentAudit: List<AuditEntry>,
    /** 撤销管理员做不了的原因(自己、最后一个管理员);能撤或本来不是管理员为 null */
    val revokeAdminBlocked: String?,
)

@Immutable
data class UserAiUsage(val user: AdminUser, val requests: Int, val inputTokens: Long, val outputTokens: Long, val cost: List<AiMoney>)

/** 站点用量;AI 只含站点提供的模型服务 */
@Immutable
data class SiteUsage(
    val userCount: Int,
    val disabledCount: Int,
    val adminCount: Int,
    val quotaBytes: Long,
    val usedBytes: Long,
    val blobBytes: Long,
    val fileCount: Int,
    val folderCount: Int,
    val aiDays: Int,
    val aiRequests: Int,
    val aiInputTokens: Long,
    val aiOutputTokens: Long,
    val aiCost: List<AiMoney>,
    val aiByPurpose: List<AiPurposeUsage>,
    val topStorage: List<AdminUser>,
    val topAi: List<UserAiUsage>,
)

/** 管理记录的筛选;[after] / [before] 是 RFC 3339,区间 [after, before) */
@Immutable
data class AuditQuery(
    val actions: Set<String> = emptySet(),
    val after: String? = null,
    val before: String? = null,
    val q: String = "",
    val actorId: String? = null,
    val targetId: String? = null,
) {
    val isEmpty: Boolean get() = actions.isEmpty() && after == null && before == null && q.isBlank() && actorId == null && targetId == null
}

/** 账号管理(doc/52):用户列表与详情、用量、管理记录、站点开关。服务端要求管理员;失败抛 GopanException。 */
interface AdminAccountsRepository {
    suspend fun siteSettings(): SiteSettings

    /** 只改给了的那项 */
    suspend fun setSiteSettings(autoRename: Boolean? = null, aiDescribe: Boolean? = null): SiteSettings

    suspend fun users(query: UserQuery, cursor: String?): AdminUserPage

    suspend fun user(id: String): AdminUserDetail

    /** [days] 1–90 */
    suspend fun usage(days: Int): SiteUsage

    suspend fun audit(query: AuditQuery, cursor: String?): AuditPage

    /** 授予 / 撤销管理员;不能撤自己、不能撤最后一个,停用的不能授予 */
    suspend fun setAdmin(userId: String, admin: Boolean): AdminUser

    suspend fun setCapability(userId: String, key: CapabilityKey, allowed: Boolean): CapabilityState

    suspend fun revokeSession(userId: String, familyId: String)

    /** 返回吊销了几个 */
    suspend fun revokeAllSessions(userId: String): Int
}

@Singleton
class ApolloAdminAccountsRepository @Inject constructor(private val apollo: ApolloClient) : AdminAccountsRepository {

    override suspend fun siteSettings(): SiteSettings {
        val s = apollo.query(AdminSiteSettingsQuery()).execute().requireData().adminSiteSettings
        return SiteSettings(s.autoRename, s.aiDescribe)
    }

    override suspend fun setSiteSettings(autoRename: Boolean?, aiDescribe: Boolean?): SiteSettings {
        val input = SiteSettingsInput(autoRename = Optional.presentIfNotNull(autoRename), aiDescribe = Optional.presentIfNotNull(aiDescribe))
        val s = apollo.mutation(AdminSetSiteSettingsMutation(input)).execute().requireData().adminSetSiteSettings
        return SiteSettings(s.autoRename, s.aiDescribe)
    }

    override suspend fun users(query: UserQuery, cursor: String?): AdminUserPage {
        val p = apollo.query(
            AdminUserListQuery(
                filter = Optional.present(query.toFilter()),
                cursor = Optional.presentIfNotNull(cursor),
                limit = Optional.present(PAGE_SIZE),
            ),
        ).execute().requireData().adminUserList
        return AdminUserPage(p.items.map { it.adminUserFields.toDomain() }, p.total, p.nextCursor)
    }

    override suspend fun user(id: String): AdminUserDetail {
        val d = apollo.query(AdminUserDetailQuery(id)).execute().requireData().adminUserDetail
        return AdminUserDetail(
            user = d.user.adminUserFields.toDomain(),
            usage = d.usage.accountUsageFields.toDomain(),
            capabilities = d.capabilities.map { it.capabilityFields.toDomain() },
            sessions = d.sessions.map { AdminSession(it.familyId, it.userAgent, it.ip, it.createdAt, it.lastSeenAt, it.revokedAt, it.active) },
            recentAudit = d.recentAudit.map { it.auditEntryFields.toDomain() },
            revokeAdminBlocked = d.revokeAdminBlocked,
        )
    }

    override suspend fun usage(days: Int): SiteUsage {
        val u = apollo.query(AdminUsageQuery(days = Optional.present(days))).execute().requireData().adminUsage
        return SiteUsage(
            userCount = u.userCount,
            disabledCount = u.disabledCount,
            adminCount = u.adminCount,
            quotaBytes = u.quotaBytes,
            usedBytes = u.usedBytes,
            blobBytes = u.blobBytes,
            fileCount = u.fileCount,
            folderCount = u.folderCount,
            aiDays = u.aiDays,
            aiRequests = u.aiRequests,
            aiInputTokens = u.aiInputTokens,
            aiOutputTokens = u.aiOutputTokens,
            aiCost = u.aiCost.map { AiMoney(it.amount, it.currency) },
            aiByPurpose = u.aiByPurpose.map { it.aiPurposeUsageFields.toDomain() },
            topStorage = u.topStorage.map { it.adminUserFields.toDomain() },
            topAi = u.topAi.map {
                UserAiUsage(it.user.adminUserFields.toDomain(), it.requests, it.inputTokens, it.outputTokens, it.cost.map { c -> AiMoney(c.amount, c.currency) })
            },
        )
    }

    override suspend fun audit(query: AuditQuery, cursor: String?): AuditPage {
        val p = apollo.query(
            AdminAuditLogQuery(
                filter = Optional.present(query.toFilter()),
                cursor = Optional.presentIfNotNull(cursor),
                limit = Optional.present(PAGE_SIZE),
            ),
        ).execute().requireData().adminAuditLog
        return AuditPage(p.items.map { it.auditEntryFields.toDomain() }, p.nextCursor)
    }

    override suspend fun setAdmin(userId: String, admin: Boolean): AdminUser =
        apollo.mutation(AdminSetAdminMutation(userId, admin)).execute().requireData().adminSetAdmin.adminUserFields.toDomain()

    override suspend fun setCapability(userId: String, key: CapabilityKey, allowed: Boolean): CapabilityState =
        apollo.mutation(AdminSetCapabilityMutation(userId, key.toWire(), allowed)).execute().requireData().adminSetCapability.capabilityFields.toDomain()

    override suspend fun revokeSession(userId: String, familyId: String) {
        apollo.mutation(AdminRevokeSessionMutation(userId, familyId)).execute().requireData()
    }

    override suspend fun revokeAllSessions(userId: String): Int =
        apollo.mutation(AdminRevokeAllSessionsMutation(userId)).execute().requireData().adminRevokeAllSessions

    companion object {
        const val PAGE_SIZE = 50

        fun UserQuery.toFilter() = AdminUserFilter(
            q = Optional.presentIfNotNull(q.trim().ifEmpty { null }),
            role = Optional.presentIfNotNull(role?.let { AdminUserRole.safeValueOf(it.name) }),
            status = Optional.presentIfNotNull(status?.let { AdminUserStatus.safeValueOf(it.name) }),
            order = Optional.present(AdminUserOrder.safeValueOf(order.name)),
        )

        fun AuditQuery.toFilter() = AuditFilter(
            actorId = Optional.presentIfNotNull(actorId),
            targetId = Optional.presentIfNotNull(targetId),
            actions = Optional.presentIfNotNull(actions.takeIf { it.isNotEmpty() }?.map { AuditAction.safeValueOf(it) }),
            after = Optional.presentIfNotNull(after),
            before = Optional.presentIfNotNull(before),
            q = Optional.presentIfNotNull(q.trim().ifEmpty { null }),
        )
    }
}

internal fun AdminUserFields.toDomain() = AdminUser(
    id = id,
    username = username,
    isAdmin = isAdmin,
    disabled = disabled,
    quotaBytes = quotaBytes,
    usedBytes = usedBytes,
    createdAt = createdAt,
    aiTokensToday = aiTokensToday,
    lastSeenAt = lastSeenAt,
    fileCount = fileCount,
    activeSessions = activeSessions,
)
