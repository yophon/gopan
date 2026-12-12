-- +goose Up
-- 自动规则:新上传的文件按规则改名、归档、交给助手(doc/49)。00039 留给名称历史(doc/45)。
--
-- 触发靠动态:上传定稿时同一个事务写的 activities(action = upload)就是事件,worker 每 5 秒扫一次。
-- enabled_at:这次打开(或开着时最后一次修改)的时刻,早于它传进来的不处理;scanned_until:扫到哪了。
CREATE TABLE auto_rules (
    id                uuid PRIMARY KEY,
    owner_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name              text NOT NULL,
    enabled           boolean NOT NULL DEFAULT false,
    folder_id         uuid REFERENCES nodes(id) ON DELETE SET NULL,
    extensions        text[] NOT NULL DEFAULT '{}',
    name_pattern      text NOT NULL DEFAULT '',
    rename_template   text NOT NULL DEFAULT '',
    archive_folder_id uuid REFERENCES nodes(id) ON DELETE SET NULL,
    archive_by_type   boolean NOT NULL DEFAULT false,
    ai_provider_id    uuid REFERENCES ai_providers(id) ON DELETE SET NULL,
    ai_model          text NOT NULL DEFAULT '',
    ai_prompt         text NOT NULL DEFAULT '',
    enabled_at        timestamptz,
    scanned_until     timestamptz,
    last_run_at       timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_auto_rules_owner ON auto_rules (owner_id, created_at);
CREATE INDEX idx_auto_rules_enabled ON auto_rules (id) WHERE enabled;

-- 执行记录。同一个文件对同一条规则只认领一次(UNIQUE):多个服务、撤回后文件回到原处都不会再做。
-- node_id 不设外键:文件彻底删除后记录还要能看。batch_id:改名 / 移动记进动态的批次,撤回按它。
-- 撤回不落状态:batch 里的动态都已撤回就算 UNDONE(动态页直接撤也一样)。
CREATE TABLE auto_rule_runs (
    id                 uuid PRIMARY KEY,
    rule_id            uuid NOT NULL REFERENCES auto_rules(id) ON DELETE CASCADE,
    owner_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    node_id            uuid NOT NULL,
    activity_id        bigint NOT NULL,
    actor_kind         text NOT NULL DEFAULT '',
    status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed', 'skipped')),
    attempts           int NOT NULL DEFAULT 0,
    original_name      text NOT NULL,
    final_name         text NOT NULL DEFAULT '',
    from_path          text NOT NULL DEFAULT '',
    to_path            text NOT NULL DEFAULT '',
    batch_id           uuid,
    error              text NOT NULL DEFAULT '',
    ai_conversation_id uuid REFERENCES ai_conversations(id) ON DELETE SET NULL,
    ai_run_id          uuid REFERENCES ai_runs(id) ON DELETE SET NULL,
    ai_error           text NOT NULL DEFAULT '',
    -- 交给助手的时刻(每条规则 24 小时最多交 20 次按它数;对话删了也还在)
    ai_at              timestamptz,
    created_at         timestamptz NOT NULL DEFAULT now(),
    finished_at        timestamptz,
    UNIQUE (rule_id, node_id)
);
CREATE INDEX idx_auto_rule_runs_owner ON auto_rule_runs (owner_id, id DESC);
CREATE INDEX idx_auto_rule_runs_rule ON auto_rule_runs (rule_id, id DESC);
CREATE INDEX idx_auto_rule_runs_pending ON auto_rule_runs (created_at) WHERE status = 'pending';
CREATE INDEX idx_auto_rule_runs_created ON auto_rule_runs (created_at);

-- +goose Down
DROP TABLE auto_rule_runs;
DROP TABLE auto_rules;
