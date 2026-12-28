package xyz.yophon.gopan.core.assistant

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.AiConversationRunnerQuery
import xyz.yophon.gopan.graphql.AiConversationUsageQuery
import xyz.yophon.gopan.graphql.AiConversationsQuery
import xyz.yophon.gopan.graphql.AiRunAvailableQuery
import xyz.yophon.gopan.graphql.AiRunQuery
import xyz.yophon.gopan.graphql.AiMemoryQuery
import xyz.yophon.gopan.graphql.AiPromptQuery
import xyz.yophon.gopan.graphql.AnswerAiRunMutation
import xyz.yophon.gopan.graphql.SetAiMemoryMutation
import xyz.yophon.gopan.graphql.SetAiPromptMutation
import xyz.yophon.gopan.graphql.NodesByIdsQuery
import xyz.yophon.gopan.graphql.NodesByPathsQuery
import xyz.yophon.gopan.graphql.SetAiConversationRunnerMutation
import xyz.yophon.gopan.graphql.StartAiRunMutation
import xyz.yophon.gopan.graphql.StopAiRunMutation
import xyz.yophon.gopan.graphql.type.AiRunner
import xyz.yophon.gopan.graphql.AddAiModelsMutation
import xyz.yophon.gopan.graphql.AiSchedulesQuery
import xyz.yophon.gopan.graphql.AiVisionMineQuery
import xyz.yophon.gopan.graphql.CreateAiScheduleMutation
import xyz.yophon.gopan.graphql.DeleteAiScheduleMutation
import xyz.yophon.gopan.graphql.RunAiScheduleNowMutation
import xyz.yophon.gopan.graphql.SetAiScheduleEnabledMutation
import xyz.yophon.gopan.graphql.SetAiVisionMineMutation
import xyz.yophon.gopan.graphql.UpdateAiScheduleMutation
import xyz.yophon.gopan.graphql.fragment.AiScheduleFields
import xyz.yophon.gopan.graphql.fragment.AiVisionMineFields
import xyz.yophon.gopan.graphql.type.AiScheduleInput
import xyz.yophon.gopan.graphql.type.AiScheduleKind
import xyz.yophon.gopan.graphql.type.AiScheduleRuleInput
import xyz.yophon.gopan.graphql.AiPickerPrefsQuery
import xyz.yophon.gopan.graphql.AiProviderModelsQuery
import xyz.yophon.gopan.graphql.AiProvidersQuery
import xyz.yophon.gopan.graphql.MarkAiModelsReviewedMutation
import xyz.yophon.gopan.graphql.SyncAiModelsMutation
import xyz.yophon.gopan.graphql.UpdateAiModelsMutation
import xyz.yophon.gopan.graphql.fragment.AiConversationUsageFields
import xyz.yophon.gopan.graphql.fragment.AiModelRowFields
import xyz.yophon.gopan.graphql.type.AiModelChange
import xyz.yophon.gopan.graphql.type.AiModelSource
import xyz.yophon.gopan.graphql.AssistantAccessQuery
import xyz.yophon.gopan.graphql.CreateAiProviderMutation
import xyz.yophon.gopan.graphql.DeleteAiConversationMutation
import xyz.yophon.gopan.graphql.DeleteAiProviderMutation
import xyz.yophon.gopan.graphql.SetAiFavoritesMutation
import xyz.yophon.gopan.graphql.SetAiProviderStateMutation
import xyz.yophon.gopan.graphql.SetAssistantAccessMutation
import xyz.yophon.gopan.graphql.UpdateAiProviderMutation
import xyz.yophon.gopan.graphql.type.AiProviderInput
import xyz.yophon.gopan.graphql.type.AiProviderKind
import xyz.yophon.gopan.graphql.type.AssistantGroupInput
import xyz.yophon.gopan.graphql.type.AssistantPermission
import javax.inject.Inject
import javax.inject.Singleton

/** 模型服务(doc/33 三):[site] 是站点提供的,只能经服务器转发 */
@Immutable
data class AiProvider(
    val id: String,
    val name: String,
    /** GraphQL 的写法:OPENAI / ANTHROPIC / GOOGLE / OPENAI_RESPONSES */
    val kind: String,
    val baseUrl: String,
    val models: List<String>,
    val hasKey: Boolean,
    val site: Boolean,
    val dailyTokens: Long,
    val usedTokens: Long,
    /** ON / OFF(手动停用)/ AUTO_OFF(自动停用,doc/40);停用的站点服务服务端不给,自己的停了也在列表里 */
    val state: String = "ON",
    /** 停用的原因(自动停用时是上游回了什么) */
    val stateReason: String = "",
    /** 启用的模型和资料(doc/40),和 [models] 同序 */
    val modelInfos: List<AiModelInfo> = emptyList(),
    /** 查得到余额(doc/41,能管的人才有;自己的服务):不知道的为 false */
    val hasBalance: Boolean = false,
    /** 余额低于多少提醒(生效的:自己设的或按币种默认);null = 不提醒 */
    val balanceAlert: Double? = null,
    val balanceCurrency: String? = null,
) {
    fun info(model: String): AiModelInfo? = modelInfos.firstOrNull { it.id == model }
}

/** 一个模型的资料(doc/40):生效值(手改的盖在自动得来的上面),不知道的为 null */
@Immutable
data class AiModelInfo(
    val id: String,
    /** 显示名;没设就是 id */
    val name: String = id,
    val vision: Boolean? = null,
    val tools: Boolean? = null,
    /** 思考档位;null = 不知道,空 = 没有思考 */
    val reasoning: List<String>? = null,
    val contextWindow: Int? = null,
    val maxOutput: Int? = null,
    /** 默认思考档位(tau 的写法),手改的才有 */
    val thinking: String? = null,
)

/** 自己的服务的模型页里的一行(doc/40):启停、显示名,上游新出现的 / 上游没了的 */
@Immutable
data class AiModelRow(
    val id: String,
    val name: String,
    val enabled: Boolean,
    val isNew: Boolean,
    val missing: Boolean,
    /** 手填的(不是从上游拉来的) */
    val manual: Boolean,
)

/** 选模型(doc/40):站点默认模型(没设或已不可用为 null)、收藏(「服务 id|模型」,跟账号走) */
@Immutable
data class AiPickerPrefs(val default: Pair<String, String>?, val favorites: List<String>)

/** [runner] 是 DEVICE / SERVER;[runStatus] 是服务器上没跑完的这一轮(QUEUED / RUNNING / WAITING),没有为 null */
@Immutable
data class AiConversationRow(
    val id: String,
    val title: String,
    val providerId: String?,
    val model: String,
    val updatedAt: String,
    val runner: String = "DEVICE",
    val runStatus: String? = null,
    val usage: AiConversationUsage = AiConversationUsage(),
    /** 定时任务起的(doc/37 二);任务删了为 null */
    val scheduleId: String? = null,
)

/** 一笔钱(doc/41):按币种分开,不换算 */
@Immutable
data class AiMoney(val amount: Double, val currency: String)

/** 一段对话经服务器转发的用量和花费(doc/41);输入含缓存命中的部分。[direct]:用过直连,那部分没算进来 */
@Immutable
data class AiConversationUsage(
    val inputTokens: Long = 0,
    val outputTokens: Long = 0,
    val cachedTokens: Long = 0,
    val cost: List<AiMoney> = emptyList(),
    val direct: Boolean = false,
)

/** 图片识字的进度(doc/37 三);个人的是自己的文件 */
@Immutable
data class AiVisionStats(val recognized: Int = 0, val queued: Int = 0, val today: Int = 0, val failed: Int = 0)

/** 识别我的图片里的字:[siteEnabled] 管理员打开了站点的识字,[enabled] 自己打开了 */
@Immutable
data class AiVisionMine(val siteEnabled: Boolean, val enabled: Boolean, val stats: AiVisionStats = AiVisionStats())

/** 定时任务的规则(doc/37 二):[kind] DAILY / WEEKLY / MONTHLY;[time]「08:00」;[weekdays] 1–7(周一到周日);[day] 1–31 */
@Immutable
data class AiScheduleRule(val kind: String, val time: String, val weekdays: List<Int> = emptyList(), val day: Int? = null)

/**
 * 一个定时任务。[lastStatus]:QUEUED / RUNNING / WAITING / DONE / FAILED / STOPPED / SKIPPED,没跑过为 null;
 * 时间是服务端的 RFC 3339 字符串。
 */
@Immutable
data class AiSchedule(
    val id: String,
    val title: String,
    val prompt: String,
    val providerId: String?,
    val model: String,
    val rule: AiScheduleRule,
    val tz: String,
    val enabled: Boolean,
    val nextRunAt: String? = null,
    val lastRunAt: String? = null,
    val lastStatus: String? = null,
    val lastError: String = "",
    val lastConversationId: String? = null,
    val lastCost: List<AiMoney> = emptyList(),
)

/** 新建 / 修改定时任务;[tz] 用设备的时区 */
data class AiScheduleDraft(
    val title: String,
    val prompt: String,
    val providerId: String,
    val model: String,
    val rule: AiScheduleRule,
    val tz: String,
    val enabled: Boolean = true,
)

/** 服务器上跑的一轮(doc/34);[status] 小写(queued / running / waiting / done / failed / stopped),[approval] 是确认卡的 JSON */
@Immutable
data class AiRun(val id: String, val conversationId: String, val status: String, val approval: String?, val error: String)

/** 回答里引用的文件(doc/35 六);[kind] 是 FILE / FOLDER,[previewKind] 是 IMAGE / VIDEO / …,缩略图地址是预签名的 */
@Immutable
data class RefNode(
    val id: String,
    val name: String,
    val kind: String,
    val size: Long?,
    val path: String?,
    val previewKind: String,
    val thumbUrl: String?,
    val largeUrl: String?,
) {
    val folder: Boolean get() = kind == "FOLDER"
    val visual: Boolean get() = previewKind == "IMAGE" || previewKind == "VIDEO"
}

/** 助手权限表的一行;[permission] 是 ALLOW / ASK / DENY */
@Immutable
data class AssistantGroup(val key: String, val label: String, val permission: String, val outbound: Boolean)

@Immutable
data class AssistantAccess(val disabled: Boolean, val groups: List<AssistantGroup>)

/** 系统提示词按账号保存。工具说明由服务端提供,和实际发给模型的原文一致。 */
@Immutable
data class AiPrompt(val content: String, val toolGuideEnabled: Boolean, val toolGuide: String)

/** 新建 / 修改模型服务;[key] 为 null 时修改不动 key */
/** [models]:新建时是手填的模型(都启用);修改时为 null,模型在模型页里管 */
/** [balanceAlert]:余额低于多少提醒(doc/41);null = 不变,0 = 不提醒 */
data class AiProviderDraft(
    val name: String,
    val kind: String,
    val baseUrl: String,
    val models: List<String>?,
    val key: String?,
    val balanceAlert: Double? = null,
)

interface AssistantRepository {
    suspend fun providers(): List<AiProvider>
    suspend fun pickerPrefs(): AiPickerPrefs
    suspend fun setFavorites(keys: List<String>): List<String>
    suspend fun setProviderState(id: String, on: Boolean)

    // 自己的服务的模型页(doc/40):全部模型行;拉取、手动添加、启停都返回改完的全部行
    suspend fun providerModels(id: String): List<AiModelRow>
    suspend fun syncModels(id: String): List<AiModelRow>
    suspend fun addModels(providerId: String, ids: List<String>): List<AiModelRow>
    suspend fun setModelEnabled(providerId: String, model: String, enabled: Boolean): List<AiModelRow>
    suspend fun markModelsReviewed(providerId: String)
    suspend fun createProvider(draft: AiProviderDraft)
    suspend fun updateProvider(id: String, draft: AiProviderDraft)
    suspend fun deleteProvider(id: String)
    suspend fun conversations(): List<AiConversationRow>
    suspend fun conversationUsage(id: String): AiConversationUsage
    suspend fun deleteConversation(id: String)
    suspend fun access(): AssistantAccess
    suspend fun setAccess(disabled: Boolean, changes: Map<String, String>): AssistantAccess

    // 服务器上运行(doc/34)
    suspend fun runAvailable(): Boolean
    suspend fun currentRun(conversationId: String): AiRun?
    suspend fun startRun(conversationId: String?, text: String, context: String, providerId: String, model: String, images: List<String> = emptyList()): AiRun
    suspend fun answerRun(runId: String, answer: String)
    suspend fun stopRun(runId: String)
    suspend fun setRunner(conversationId: String, server: Boolean)
    suspend fun runner(conversationId: String): String

    /** 按 id 查几个节点;查不到、没权限的不在结果里 */
    suspend fun nodesByIds(ids: List<String>): List<RefNode>

    /** 按网盘路径查(引用里写的是路径时) */
    suspend fun nodesByPaths(paths: List<String>): List<RefNode>

    suspend fun prompt(): AiPrompt
    suspend fun setPrompt(content: String, toolGuideEnabled: Boolean)

    // 长期记忆(doc/38):一份 Markdown,助手自己记,这里看、改、清空
    suspend fun memory(): String
    suspend fun setMemory(content: String)

    // 图片识字(doc/37 三):自己的开关
    suspend fun visionMine(): AiVisionMine
    suspend fun setVisionMine(enabled: Boolean): AiVisionMine

    // 定时任务(doc/37 二):改完返回改完的那一个
    suspend fun schedules(): List<AiSchedule>
    suspend fun createSchedule(draft: AiScheduleDraft): AiSchedule
    suspend fun updateSchedule(id: String, draft: AiScheduleDraft): AiSchedule
    suspend fun setScheduleEnabled(id: String, enabled: Boolean): AiSchedule
    suspend fun deleteSchedule(id: String)
    suspend fun runScheduleNow(id: String): AiSchedule
}

@Singleton
class ApolloAssistantRepository @Inject constructor(private val apollo: ApolloClient) : AssistantRepository {
    override suspend fun providers(): List<AiProvider> = apollo.query(AiProvidersQuery()).execute().requireData().aiProviders.map {
        AiProvider(
            it.id, it.name, it.kind.rawValue, it.baseUrl, it.models, it.hasKey, it.site, it.dailyTokens, it.usedTokens, it.state.rawValue,
            stateReason = it.stateReason,
            modelInfos = it.modelList.map { m -> AiModelInfo(m.id, m.name, m.vision, m.tools, m.reasoning, m.contextWindow, m.maxOutput, m.thinking) },
            hasBalance = it.balance != null,
            balanceAlert = it.balance?.alert,
            balanceCurrency = it.balance?.currency,
        )
    }

    private fun List<AiModelRowFields>.rows() = map {
        AiModelRow(it.id, it.name, it.enabled, it.isNew, it.missing, manual = it.source == AiModelSource.MANUAL)
    }

    override suspend fun providerModels(id: String): List<AiModelRow> =
        apollo.query(AiProviderModelsQuery(id)).execute().requireData().aiProvider.modelList.map { it.aiModelRowFields }.rows()

    override suspend fun syncModels(id: String): List<AiModelRow> =
        apollo.mutation(SyncAiModelsMutation(id)).execute().requireData().syncAiModels.modelList.map { it.aiModelRowFields }.rows()

    override suspend fun addModels(providerId: String, ids: List<String>): List<AiModelRow> =
        apollo.mutation(AddAiModelsMutation(providerId, ids)).execute().requireData().addAiModels.modelList.map { it.aiModelRowFields }.rows()

    override suspend fun setModelEnabled(providerId: String, model: String, enabled: Boolean): List<AiModelRow> =
        apollo.mutation(UpdateAiModelsMutation(providerId, listOf(AiModelChange(id = model, enabled = Optional.present(enabled)))))
            .execute().requireData().updateAiModels.modelList.map { it.aiModelRowFields }.rows()

    override suspend fun markModelsReviewed(providerId: String) {
        apollo.mutation(MarkAiModelsReviewedMutation(providerId)).execute().requireData()
    }

    override suspend fun pickerPrefs(): AiPickerPrefs = apollo.query(AiPickerPrefsQuery()).execute().requireData().let { d ->
        AiPickerPrefs(d.aiDefaultModel?.let { it.providerId to it.model }, d.aiFavorites)
    }

    override suspend fun setFavorites(keys: List<String>): List<String> =
        apollo.mutation(SetAiFavoritesMutation(keys)).execute().requireData().setAiFavorites

    override suspend fun setProviderState(id: String, on: Boolean) {
        apollo.mutation(SetAiProviderStateMutation(id, on)).execute().requireData()
    }

    private fun AiProviderDraft.input() = AiProviderInput(
        name = name,
        kind = AiProviderKind.safeValueOf(kind),
        baseUrl = baseUrl,
        // 修改时不带:模型在模型页里管,带了会把没列的都停掉
        models = Optional.presentIfNotNull(models),
        key = Optional.presentIfNotNull(key),
        balanceAlert = Optional.presentIfNotNull(balanceAlert),
    )

    override suspend fun createProvider(draft: AiProviderDraft) {
        val id = apollo.mutation(CreateAiProviderMutation(draft.input())).execute().requireData().createAiProvider.id
        // 顺手从上游拉一次:其余模型作为新的存下(不启用),补上资料;拉不到不碍事
        runCatching { syncModels(id) }
    }

    override suspend fun updateProvider(id: String, draft: AiProviderDraft) {
        apollo.mutation(UpdateAiProviderMutation(id, draft.input())).execute().requireData()
    }

    override suspend fun deleteProvider(id: String) {
        apollo.mutation(DeleteAiProviderMutation(id)).execute().requireData()
    }

    override suspend fun conversations(): List<AiConversationRow> =
        apollo.query(AiConversationsQuery(limit = Optional.present(100))).execute().requireData().aiConversations.map {
            AiConversationRow(it.id, it.title, it.providerId, it.model, it.updatedAt, it.runner.rawValue, it.runStatus?.rawValue, it.aiConversationUsageFields.usage(), it.scheduleId)
        }

    override suspend fun conversationUsage(id: String): AiConversationUsage =
        apollo.query(AiConversationUsageQuery(id)).execute().requireData().aiConversation.aiConversationUsageFields.usage()

    private fun AiConversationUsageFields.usage() =
        AiConversationUsage(inputTokens, outputTokens, cachedTokens, cost.map { AiMoney(it.amount, it.currency) }, direct)

    override suspend fun deleteConversation(id: String) {
        apollo.mutation(DeleteAiConversationMutation(id)).execute().requireData()
    }

    override suspend fun access(): AssistantAccess = apollo.query(AssistantAccessQuery()).execute().requireData().assistantAccess.let { a ->
        AssistantAccess(a.disabled, a.groups.map { AssistantGroup(it.key, it.label, it.permission.rawValue, it.outbound) })
    }

    override suspend fun runAvailable(): Boolean = apollo.query(AiRunAvailableQuery()).execute().requireData().aiRunAvailable

    override suspend fun currentRun(conversationId: String): AiRun? =
        apollo.query(AiRunQuery(conversationId)).execute().requireData().aiRun?.let {
            AiRun(it.id, it.conversationId, it.status.rawValue.lowercase(), it.approval, it.error)
        }

    override suspend fun startRun(conversationId: String?, text: String, context: String, providerId: String, model: String, images: List<String>): AiRun {
        val r = apollo.mutation(
            StartAiRunMutation(
                Optional.presentIfNotNull(conversationId),
                text,
                Optional.present(context),
                providerId,
                Optional.present(model),
                if (images.isEmpty()) Optional.absent() else Optional.present(images),
            ),
        ).execute().requireData().startAiRun
        return AiRun(r.id, r.conversationId, r.status.rawValue.lowercase(), r.approval, r.error)
    }

    override suspend fun answerRun(runId: String, answer: String) {
        apollo.mutation(AnswerAiRunMutation(runId, answer)).execute().requireData()
    }

    override suspend fun stopRun(runId: String) {
        apollo.mutation(StopAiRunMutation(runId)).execute().requireData()
    }

    override suspend fun setRunner(conversationId: String, server: Boolean) {
        apollo.mutation(SetAiConversationRunnerMutation(conversationId, if (server) AiRunner.SERVER else AiRunner.DEVICE)).execute().requireData()
    }

    override suspend fun runner(conversationId: String): String =
        apollo.query(AiConversationRunnerQuery(conversationId)).execute().requireData().aiConversation.runner.rawValue

    override suspend fun nodesByIds(ids: List<String>): List<RefNode> =
        apollo.query(NodesByIdsQuery(ids)).execute().requireData().nodesByIds.map {
            RefNode(it.id, it.name, it.kind.rawValue, it.size, it.path, it.preview.kind.rawValue, it.preview.thumbUrl, it.preview.largeUrl)
        }

    override suspend fun prompt(): AiPrompt = apollo.query(AiPromptQuery()).execute().requireData().aiPrompt.let {
        AiPrompt(it.content, it.toolGuideEnabled, it.toolGuide)
    }

    override suspend fun setPrompt(content: String, toolGuideEnabled: Boolean) {
        check(apollo.mutation(SetAiPromptMutation(content, toolGuideEnabled)).execute().requireData().setAiPrompt)
    }

    override suspend fun memory(): String = apollo.query(AiMemoryQuery()).execute().requireData().aiMemory

    override suspend fun setMemory(content: String) {
        apollo.mutation(SetAiMemoryMutation(content)).execute().requireData()
    }

    private fun AiVisionMineFields.mine() = AiVisionMine(
        siteEnabled,
        enabled,
        AiVisionStats(stats.recognized, stats.queued, stats.today, stats.failed),
    )

    override suspend fun visionMine(): AiVisionMine =
        apollo.query(AiVisionMineQuery()).execute().requireData().aiVisionMine.aiVisionMineFields.mine()

    override suspend fun setVisionMine(enabled: Boolean): AiVisionMine =
        apollo.mutation(SetAiVisionMineMutation(enabled)).execute().requireData().setAiVisionMine.aiVisionMineFields.mine()

    private fun AiScheduleFields.schedule() = AiSchedule(
        id = id,
        title = title,
        prompt = prompt,
        providerId = providerId,
        model = model,
        rule = AiScheduleRule(rule.kind.rawValue, rule.time, rule.weekdays, rule.day),
        tz = tz,
        enabled = enabled,
        nextRunAt = nextRunAt,
        lastRunAt = lastRunAt,
        lastStatus = lastStatus,
        lastError = lastError,
        lastConversationId = lastConversationId,
        lastCost = lastCost.map { AiMoney(it.amount, it.currency) },
    )

    private fun AiScheduleDraft.input() = AiScheduleInput(
        title = title,
        prompt = prompt,
        providerId = providerId,
        model = model,
        rule = AiScheduleRuleInput(
            kind = AiScheduleKind.safeValueOf(rule.kind),
            time = rule.time,
            weekdays = if (rule.kind == "WEEKLY") Optional.present(rule.weekdays) else Optional.absent(),
            day = if (rule.kind == "MONTHLY") Optional.presentIfNotNull(rule.day) else Optional.absent(),
        ),
        tz = tz,
        enabled = Optional.present(enabled),
    )

    override suspend fun schedules(): List<AiSchedule> =
        apollo.query(AiSchedulesQuery()).execute().requireData().aiSchedules.map { it.aiScheduleFields.schedule() }

    override suspend fun createSchedule(draft: AiScheduleDraft): AiSchedule =
        apollo.mutation(CreateAiScheduleMutation(draft.input())).execute().requireData().createAiSchedule.aiScheduleFields.schedule()

    override suspend fun updateSchedule(id: String, draft: AiScheduleDraft): AiSchedule =
        apollo.mutation(UpdateAiScheduleMutation(id, draft.input())).execute().requireData().updateAiSchedule.aiScheduleFields.schedule()

    override suspend fun setScheduleEnabled(id: String, enabled: Boolean): AiSchedule =
        apollo.mutation(SetAiScheduleEnabledMutation(id, enabled)).execute().requireData().setAiScheduleEnabled.aiScheduleFields.schedule()

    override suspend fun deleteSchedule(id: String) {
        apollo.mutation(DeleteAiScheduleMutation(id)).execute().requireData()
    }

    override suspend fun runScheduleNow(id: String): AiSchedule =
        apollo.mutation(RunAiScheduleNowMutation(id)).execute().requireData().runAiScheduleNow.aiScheduleFields.schedule()

    override suspend fun nodesByPaths(paths: List<String>): List<RefNode> =
        apollo.query(NodesByPathsQuery(paths)).execute().requireData().nodesByPaths.map {
            RefNode(it.id, it.name, it.kind.rawValue, it.size, it.path, it.preview.kind.rawValue, it.preview.thumbUrl, it.preview.largeUrl)
        }

    override suspend fun setAccess(disabled: Boolean, changes: Map<String, String>): AssistantAccess {
        val groups = changes.map { (k, v) -> AssistantGroupInput(key = k, permission = AssistantPermission.safeValueOf(v)) }
        val a = apollo.mutation(SetAssistantAccessMutation(disabled, groups)).execute().requireData().setAssistantAccess
        return AssistantAccess(a.disabled, a.groups.map { AssistantGroup(it.key, it.label, it.permission.rawValue, it.outbound) })
    }
}
