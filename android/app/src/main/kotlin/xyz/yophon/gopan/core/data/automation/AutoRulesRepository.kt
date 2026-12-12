package xyz.yophon.gopan.core.data.automation

import androidx.compose.runtime.Immutable
import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import xyz.yophon.gopan.core.network.requireData
import xyz.yophon.gopan.graphql.AutoRuleRunsQuery
import xyz.yophon.gopan.graphql.AutoRulesQuery
import xyz.yophon.gopan.graphql.CreateAutoRuleMutation
import xyz.yophon.gopan.graphql.DeleteAutoRuleMutation
import xyz.yophon.gopan.graphql.PreviewAutoRuleQuery
import xyz.yophon.gopan.graphql.SetAutoRuleEnabledMutation
import xyz.yophon.gopan.graphql.UndoAutoRuleRunMutation
import xyz.yophon.gopan.graphql.UpdateAutoRuleMutation
import xyz.yophon.gopan.graphql.fragment.AutoRuleFields
import xyz.yophon.gopan.graphql.fragment.AutoRuleRunFields
import xyz.yophon.gopan.graphql.type.AutoRuleAssistantInput
import xyz.yophon.gopan.graphql.type.AutoRuleDescribeInput
import xyz.yophon.gopan.graphql.type.AutoRuleInput
import javax.inject.Inject
import javax.inject.Singleton

/** 交给助手(doc/49 三):用哪家服务的哪个模型、要它做的事。[providerId] 为 null:那家服务删了 */
@Immutable
data class AutoRuleAssistant(val providerId: String?, val model: String, val prompt: String)

/** 整理完给文件写 AI 描述(doc/51),只填空白。[providerId] 为 null:那家服务删了 */
@Immutable
data class AutoRuleDescribe(val providerId: String?, val model: String)

/**
 * 一条自动规则(doc/49):盯着 [folderId] 这个文件夹,直接传进来的新文件满足条件就改名 / 归档 / 交给助手。
 * 新建的是停用的;[enabledAt] 是这次打开(或开着时最后一次修改)的时刻,只管这之后传进来的。
 */
@Immutable
data class AutoRule(
    val id: String,
    val name: String,
    val enabled: Boolean = false,
    /** 彻底删除后为 null;[folderPath] 在彻底删除或进了回收站时为 null */
    val folderId: String? = null,
    val folderPath: String? = null,
    /** 小写、不带点;空 = 不限 */
    val extensions: List<String> = emptyList(),
    /** 通配(* ?);空串 = 不限 */
    val namePattern: String = "",
    /** 空串 = 不改名 */
    val renameTemplate: String = "",
    /** null = 不挪;[archiveFolderPath] 规则同 [folderPath] */
    val archiveFolderId: String? = null,
    val archiveFolderPath: String? = null,
    val archiveByType: Boolean = false,
    /** null = 不交给助手 */
    val assistant: AutoRuleAssistant? = null,
    val enabledAt: String? = null,
    val lastRunAt: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    /** 自动改名现在不生效的原因(doc/52;有改名模板才看);生效或没有模板为 null。规则照样存着 */
    val renameBlocked: String? = null,
    /** null = 不写 AI 描述(默认) */
    val describe: AutoRuleDescribe? = null,
) {
    /** 盯着的文件夹彻底删了、或在回收站里:规则不会再动 */
    val folderUnavailable: Boolean get() = folderId == null || folderPath == null

    /** 设了归档,但那个文件夹彻底删了、或在回收站里 */
    val archiveUnavailable: Boolean get() = archiveFolderId != null && archiveFolderPath == null
}

/** 新建 / 修改提交的整条规则(服务端整条替换)。空串 / 空列表 = 不限或不做 */
@Immutable
data class AutoRuleForm(
    val name: String,
    val folderId: String,
    val extensions: List<String> = emptyList(),
    val namePattern: String = "",
    val renameTemplate: String = "",
    val archiveFolderId: String? = null,
    val archiveByType: Boolean = false,
    val assistant: AutoRuleAssistantForm? = null,
    /** 写 AI 描述(只填空白);null = 不写 */
    val describe: AutoRuleDescribeForm? = null,
)

@Immutable
data class AutoRuleAssistantForm(val providerId: String, val model: String, val prompt: String)

@Immutable
data class AutoRuleDescribeForm(val providerId: String, val model: String)

/** 执行状态;[UNKNOWN] 是新版服务端加的、这里还不认识的 */
enum class AutoRuleRunStatus {
    /** 认领了还没做完(出错重试中) */
    PENDING,
    DONE,
    FAILED,
    SKIPPED,

    /** 改名 / 移动已经撤回 */
    UNDONE,
    UNKNOWN,
    ;

    companion object {
        fun of(raw: String): AutoRuleRunStatus = entries.firstOrNull { it.name == raw } ?: UNKNOWN
    }
}

/** 一个文件被一条规则处理的记录 */
@Immutable
data class AutoRuleRun(
    val id: String,
    val ruleId: String,
    /** 规则现在的名字 */
    val ruleName: String,
    val nodeId: String,
    val status: AutoRuleRunStatus,
    /** 传进来时的名字 */
    val originalName: String,
    /** 整理后的名字;没改 / 没做成时同 [originalName] */
    val finalName: String,
    /** 整理前、后的完整路径 */
    val fromPath: String,
    val toPath: String,
    /** FAILED / SKIPPED 的原因;PENDING 时是上一次出错的原因 */
    val error: String? = null,
    val attempts: Int = 0,
    val batchId: String? = null,
    /** 交给助手的那段对话;没交为 null */
    val aiConversationId: String? = null,
    /** queued / running / waiting / done / failed / stopped;没交为 null */
    val aiStatus: String? = null,
    /** 配了助手却没交出去的原因 */
    val aiError: String? = null,
    val createdAt: String = "",
    val finishedAt: String? = null,
    /** DONE、有改动、没撤回过 */
    val undoable: Boolean = false,
    /** 有改名模板却没改名的原因(自动改名没开……);改了或没有模板为 null */
    val renameNote: String? = null,
    /** AI 描述那一步:DONE / SKIPPED / FAILED;没配为 null */
    val describeStatus: String? = null,
    val describeNote: String? = null,
) {
    val renamed: Boolean get() = finalName != originalName

    /** 文件夹变了(整理前后路径去掉文件名后不同) */
    val moved: Boolean get() = fromPath.substringBeforeLast('/') != toPath.substringBeforeLast('/')
}

@Immutable
data class AutoRuleRunPage(val items: List<AutoRuleRun>, val nextCursor: String?)

/** 试运行的结果:什么都没改 */
@Immutable
data class AutoRulePreview(
    val matched: Boolean,
    /** 不满足时说是哪条 */
    val reason: String? = null,
    /** 不在盯着的文件夹里:真传进去才会触发 */
    val inFolder: Boolean = true,
    val fromPath: String,
    /** 不改不挪时同 [fromPath] */
    val toPath: String,
    /** 会新建的类型子文件夹 */
    val newFolder: String? = null,
    val assistant: Boolean = false,
    /** 不会交给助手的原因 */
    val assistantNote: String? = null,
    /** 不会按模板改名的原因;会改或没有模板为 null */
    val renameNote: String? = null,
    /** 会不会写 AI 描述;不会的原因在 [describeNote] */
    val describe: Boolean = false,
    val describeNote: String? = null,
)

/** 撤回一次执行的结果;[reason] 是第一个没撤成的原因 */
@Immutable
data class AutoRuleUndo(val done: Int, val failed: Int, val reason: String? = null)

/** 自动规则(server/internal/service/auto_rules.go)。失败抛 GopanException。 */
interface AutoRulesRepository {
    /** 按建的先后 */
    suspend fun rules(): List<AutoRule>

    /** 执行记录,新的在前;[ruleId] 为 null = 全部规则 */
    suspend fun runs(ruleId: String?, cursor: String?): AutoRuleRunPage

    /** 试运行:[form] 非空按还没保存的表单算,否则按 [ruleId] 存着的 */
    suspend fun preview(nodeId: String, ruleId: String?, form: AutoRuleForm?): AutoRulePreview

    /** 新建的一律停用 */
    suspend fun create(form: AutoRuleForm): AutoRule

    suspend fun update(id: String, form: AutoRuleForm): AutoRule

    suspend fun setEnabled(id: String, enabled: Boolean): AutoRule

    /** 执行记录一并删;已经做了的改名 / 移动不退 */
    suspend fun delete(id: String)

    suspend fun undo(runId: String): AutoRuleUndo
}

@Singleton
class ApolloAutoRulesRepository @Inject constructor(private val apollo: ApolloClient) : AutoRulesRepository {

    override suspend fun rules(): List<AutoRule> =
        apollo.query(AutoRulesQuery()).execute().requireData().autoRules.map { it.autoRuleFields.toDomain() }

    override suspend fun runs(ruleId: String?, cursor: String?): AutoRuleRunPage {
        val page = apollo.query(
            AutoRuleRunsQuery(
                ruleId = Optional.presentIfNotNull(ruleId),
                cursor = Optional.presentIfNotNull(cursor),
                limit = Optional.present(PAGE_SIZE),
            ),
        ).execute().requireData().autoRuleRuns
        return AutoRuleRunPage(page.items.map { it.autoRuleRunFields.toDomain() }, page.nextCursor)
    }

    override suspend fun preview(nodeId: String, ruleId: String?, form: AutoRuleForm?): AutoRulePreview {
        val p = apollo.query(
            PreviewAutoRuleQuery(
                nodeId = nodeId,
                ruleId = Optional.presentIfNotNull(ruleId.takeIf { form == null }),
                input = Optional.presentIfNotNull(form?.toInput()),
            ),
        ).execute().requireData().previewAutoRule
        return AutoRulePreview(
            matched = p.matched,
            reason = p.reason,
            inFolder = p.inFolder,
            fromPath = p.fromPath,
            toPath = p.toPath,
            newFolder = p.newFolder,
            assistant = p.assistant,
            assistantNote = p.assistantNote,
            renameNote = p.renameNote,
            describe = p.describe,
            describeNote = p.describeNote,
        )
    }

    override suspend fun create(form: AutoRuleForm): AutoRule =
        apollo.mutation(CreateAutoRuleMutation(form.toInput())).execute().requireData().createAutoRule.autoRuleFields.toDomain()

    override suspend fun update(id: String, form: AutoRuleForm): AutoRule =
        apollo.mutation(UpdateAutoRuleMutation(id, form.toInput())).execute().requireData().updateAutoRule.autoRuleFields.toDomain()

    override suspend fun setEnabled(id: String, enabled: Boolean): AutoRule =
        apollo.mutation(SetAutoRuleEnabledMutation(id, enabled)).execute().requireData().setAutoRuleEnabled.autoRuleFields.toDomain()

    override suspend fun delete(id: String) {
        apollo.mutation(DeleteAutoRuleMutation(id)).execute().requireData()
    }

    override suspend fun undo(runId: String): AutoRuleUndo {
        val r = apollo.mutation(UndoAutoRuleRunMutation(runId)).execute().requireData().undoAutoRuleRun
        return AutoRuleUndo(r.done, r.failed, r.items.firstOrNull { !it.ok }?.reason)
    }

    private fun AutoRuleFields.toDomain() = AutoRule(
        id = id,
        name = name,
        enabled = enabled,
        folderId = folderId,
        folderPath = folderPath,
        extensions = extensions,
        namePattern = namePattern,
        renameTemplate = renameTemplate,
        archiveFolderId = archiveFolderId,
        archiveFolderPath = archiveFolderPath,
        archiveByType = archiveByType,
        assistant = assistant?.let { AutoRuleAssistant(it.providerId, it.model, it.prompt) },
        enabledAt = enabledAt,
        lastRunAt = lastRunAt,
        createdAt = createdAt,
        updatedAt = updatedAt,
        renameBlocked = renameBlocked,
        describe = describe?.let { AutoRuleDescribe(it.providerId, it.model) },
    )

    private fun AutoRuleRunFields.toDomain() = AutoRuleRun(
        id = id,
        ruleId = ruleId,
        ruleName = ruleName,
        nodeId = nodeId,
        status = AutoRuleRunStatus.of(status.rawValue),
        originalName = originalName,
        finalName = finalName,
        fromPath = fromPath,
        toPath = toPath,
        error = error,
        attempts = attempts,
        batchId = batchId,
        aiConversationId = aiConversationId,
        aiStatus = aiStatus,
        aiError = aiError,
        createdAt = createdAt,
        finishedAt = finishedAt,
        undoable = undoable,
        renameNote = renameNote,
        describeStatus = describeStatus,
        describeNote = describeNote,
    )

    companion object {
        const val PAGE_SIZE = 50

        /** 整条替换:每个字段都显式给出(空也发),没给的服务端当不限 / 不做 */
        fun AutoRuleForm.toInput() = AutoRuleInput(
            name = name,
            folderId = folderId,
            extensions = Optional.present(extensions),
            namePattern = Optional.present(namePattern),
            renameTemplate = Optional.present(renameTemplate),
            archiveFolderId = Optional.present(archiveFolderId),
            // 按类型分子文件夹要先有归档文件夹
            archiveByType = Optional.present(archiveByType && archiveFolderId != null),
            assistant = Optional.present(assistant?.let { AutoRuleAssistantInput(providerId = it.providerId, model = it.model, prompt = it.prompt) }),
            describe = Optional.present(describe?.let { AutoRuleDescribeInput(providerId = it.providerId, model = it.model) }),
        )
    }
}
