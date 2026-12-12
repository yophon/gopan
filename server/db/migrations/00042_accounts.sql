-- +goose Up
-- 账号、权限、用量与管理记录(doc/52)。
--
-- 分账号能力:没有行 = 管理员允许、本人没打开。站点总开关在 instance_state 'site.policy'
-- ({"auto_rename": false, "ai_describe": true},没有这行按这个默认)。
CREATE TABLE user_capabilities (
    user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    capability    text NOT NULL CHECK (capability IN ('auto_rename', 'ai_describe')),
    admin_allowed boolean NOT NULL DEFAULT true,
    self_enabled  boolean NOT NULL DEFAULT false,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, capability)
);

-- 管理记录:管理员做的(建号、停用、配额、重置密码、授予 / 撤销管理员、能力、吊销设备、站点设置、模型服务……)
-- 和本人的账号操作(改密码、吊销设备、能力开关)。目标不设外键:账号删了记录还在。
-- changes 只记字段的前后值,密码、key、token 只写「已更改」;ip 存的时候就打了码。
CREATE TABLE account_audit (
    id          bigserial PRIMARY KEY,
    at          timestamptz NOT NULL DEFAULT now(),
    actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
    actor_name  text NOT NULL DEFAULT '',
    via         text NOT NULL DEFAULT 'web' CHECK (via IN ('web', 'mcp', 'cli', 'system')),
    action      text NOT NULL,
    target_kind text NOT NULL DEFAULT 'user',
    target_id   uuid,
    target_name text NOT NULL DEFAULT '',
    changes     jsonb NOT NULL DEFAULT '{}',
    -- 给人看的一句话(记的时候按当时的名字写好)
    summary     text NOT NULL DEFAULT '',
    ip          text NOT NULL DEFAULT ''
);
CREATE INDEX idx_account_audit_target ON account_audit (target_id, id DESC);
CREATE INDEX idx_account_audit_actor ON account_audit (actor_id, id DESC);
CREATE INDEX idx_account_audit_action ON account_audit (action, id DESC);

-- 自动规则(doc/49)写 AI 描述(doc/51):配了模型就在整理完给文件写描述,只填空白
ALTER TABLE auto_rules
    ADD COLUMN describe_provider_id uuid REFERENCES ai_providers(id) ON DELETE SET NULL,
    ADD COLUMN describe_model       text NOT NULL DEFAULT '';
-- rename_note:有改名模板却没改名的原因(自动改名没生效);describe_*:写描述那一步
ALTER TABLE auto_rule_runs
    ADD COLUMN rename_note     text NOT NULL DEFAULT '',
    ADD COLUMN describe_status text CHECK (describe_status IN ('done', 'skipped', 'failed')),
    ADD COLUMN describe_note   text NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE auto_rule_runs DROP COLUMN describe_note, DROP COLUMN describe_status, DROP COLUMN rename_note;
ALTER TABLE auto_rules DROP COLUMN describe_model, DROP COLUMN describe_provider_id;
DROP TABLE account_audit;
DROP TABLE user_capabilities;
DELETE FROM instance_state WHERE key = 'site.policy';
