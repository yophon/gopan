package xyz.yophon.gopan.core.data.admin

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.AdminBackupQuery
import xyz.yophon.gopan.graphql.AdminCreateUserMutation
import xyz.yophon.gopan.graphql.AdminOverviewQuery
import xyz.yophon.gopan.graphql.AdminResetPasswordMutation
import xyz.yophon.gopan.graphql.AdminRetryFailedTasksMutation
import xyz.yophon.gopan.graphql.AdminSetDisabledMutation
import xyz.yophon.gopan.graphql.AdminSetQuotaMutation
import xyz.yophon.gopan.graphql.AdminUsersQuery
import javax.inject.Inject
import javax.inject.Singleton

@Immutable
data class AdminUser(
    val id: String,
    val username: String,
    val isAdmin: Boolean,
    val disabled: Boolean,
    val quotaBytes: Long,
    val usedBytes: Long,
    val createdAt: String,
    /** 以下是账号管理(doc/52)的列表、详情才给的;旧接口拿不到时是默认值 */
    val aiTokensToday: Long = 0,
    /** 最近一次用登录会话活动的时刻;从没登录过为 null */
    val lastSeenAt: String? = null,
    val fileCount: Int = 0,
    val activeSessions: Int = 0,
)

@Immutable
data class AdminOverview(
    val userCount: Int,
    val totalUsedBytes: Long,
    val blobCount: Int,
    val blobBytes: Long,
    /** 任务队列按状态计数(pending / running / failed / done …) */
    val taskCounts: List<Pair<String, Int>>,
) {
    val failedTasks: Int get() = taskCounts.firstOrNull { it.first == "failed" }?.second ?: 0
}

/** 备份状态(doc/42):宿主机上的备份脚本每次跑完报上来 */
@Immutable
data class AdminBackup(
    /** 上次本地备份成功的时间;从没报过平安为 null */
    val lastOkAt: String?,
    val stale: Boolean,
    /** 要管理员处理的事,一句话;没问题为 null */
    val problem: String?,
    /** problem 是严重的(备份失败、停了),否则是提醒(异地失败、异地快满) */
    val problemAlert: Boolean,
    /** 最近一次运行;3.34.0 之前的脚本只报平安,没有 */
    val lastRun: BackupRun?,
)

@Immutable
data class BackupRun(
    val startedAt: String,
    val ok: Boolean,
    val error: String?,
    /** sync:对象增量同步到异地;tar:本机打全量包 */
    val mode: String,
    val localBytes: Long,
    val dbBytes: Long,
    val offsite: BackupOffsite?,
)

@Immutable
data class BackupOffsite(
    val target: String,
    val ok: Boolean,
    val error: String?,
    val lastOkAt: String?,
    val freeBytes: Long,
    val totalBytes: Long,
    val usedBytes: Long,
    val snapshots: Int,
    val oldest: String?,
    val newest: String?,
)

/** 管理端(所有 admin* 字段服务端要求 is_admin)。失败抛 GopanException。 */
interface AdminRepository {
    suspend fun users(): List<AdminUser>

    suspend fun overview(): AdminOverview

    suspend fun createUser(username: String, password: String, quotaBytes: Long): AdminUser

    suspend fun setQuota(userId: String, quotaBytes: Long)

    suspend fun setDisabled(userId: String, disabled: Boolean)

    /** 生成随机新密码并吊销该用户全部会话;明文只在返回值出现一次 */
    suspend fun resetPassword(userId: String): String

    /** 返回重排的任务数 */
    suspend fun retryFailedTasks(): Int

    /** 备份状态;服务端是 3.34.0 之前的版本(没有这个字段)时由调用方当作没有 */
    suspend fun backup(): AdminBackup? = null
}

@Singleton
class ApolloAdminRepository @Inject constructor(private val apollo: ApolloClient) : AdminRepository {

    override suspend fun users(): List<AdminUser> =
        apollo.query(AdminUsersQuery()).execute().requireData().adminUsers.map {
            AdminUser(it.id, it.username, it.isAdmin, it.disabled, it.quotaBytes, it.usedBytes, it.createdAt)
        }

    override suspend fun overview(): AdminOverview {
        val o = apollo.query(AdminOverviewQuery()).execute().requireData().adminOverview
        return AdminOverview(o.userCount, o.totalUsedBytes, o.blobCount, o.blobBytes, o.taskCounts.map { it.status to it.count })
    }

    override suspend fun createUser(username: String, password: String, quotaBytes: Long): AdminUser {
        val u = apollo.mutation(AdminCreateUserMutation(username, password, Optional.present(quotaBytes))).execute().requireData().adminCreateUser
        return AdminUser(u.id, u.username, isAdmin = false, disabled = u.disabled, quotaBytes = u.quotaBytes, usedBytes = u.usedBytes, createdAt = "")
    }

    override suspend fun setQuota(userId: String, quotaBytes: Long) {
        apollo.mutation(AdminSetQuotaMutation(userId, quotaBytes)).execute().requireData()
    }

    override suspend fun setDisabled(userId: String, disabled: Boolean) {
        apollo.mutation(AdminSetDisabledMutation(userId, disabled)).execute().requireData()
    }

    override suspend fun resetPassword(userId: String): String =
        apollo.mutation(AdminResetPasswordMutation(userId)).execute().requireData().adminResetPassword

    override suspend fun retryFailedTasks(): Int =
        apollo.mutation(AdminRetryFailedTasksMutation()).execute().requireData().adminRetryFailedTasks

    override suspend fun backup(): AdminBackup {
        val b = apollo.query(AdminBackupQuery()).execute().requireData().adminBackup
        return AdminBackup(
            lastOkAt = b.lastOkAt,
            stale = b.stale,
            problem = b.problem,
            problemAlert = b.problemLevel == "alert",
            lastRun = b.lastRun?.let { r ->
                BackupRun(
                    startedAt = r.startedAt, ok = r.ok, error = r.error, mode = r.mode, localBytes = r.localBytes, dbBytes = r.dbBytes,
                    offsite = r.offsite?.let { o ->
                        BackupOffsite(o.target, o.ok, o.error, o.lastOkAt, o.freeBytes, o.totalBytes, o.usedBytes, o.snapshots, o.oldest, o.newest)
                    },
                )
            },
        )
    }
}
