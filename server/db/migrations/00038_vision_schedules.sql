-- +goose Up
-- 图片识字与助手的定时任务(doc/37 二、三,3.32.0)。

-- ---------- 图片识字 ----------
-- method:parse = 原来的文字提取;vision = 交给能看图的模型识别出来的(提取器升级时不覆盖、回填不挑)。
-- vision_attempts:模型识别连续失败几次,满 3 次不再试。
ALTER TABLE blob_texts
    ADD COLUMN method          text NOT NULL DEFAULT 'parse' CHECK (method IN ('parse', 'vision')),
    ADD COLUMN vision_attempts int  NOT NULL DEFAULT 0;

-- 新的后台任务种类 vision_text(不进通用 worker,由识字自己的单线程循环领)
ALTER TABLE tasks DROP CONSTRAINT tasks_kind_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check
    CHECK (kind IN ('verify_hash','thumb','video_cover','office_pdf','media_probe','extract_text','archive_index','vision_text'));

-- 个人开关:识别我的图片里的字(默认关:图片会发给模型服务)。站点设置在 instance_state 'ai.vision'。
ALTER TABLE ai_prefs ADD COLUMN vision boolean NOT NULL DEFAULT false;

-- ---------- 定时任务 ----------
-- rule:{"kind":"daily"|"weekly"|"monthly","time":"08:00","weekdays":[1,3],"day":1};tz:建的时候客户端给的 IANA 时区。
-- last_status:最近一次起的状态(queued / done / failed / stopped / skipped);正在跑、等确认按 last_run_id 的 ai_runs 实时看。
CREATE TABLE ai_schedules (
    id                   uuid PRIMARY KEY,
    user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title                text NOT NULL,
    prompt               text NOT NULL,
    provider_id          uuid REFERENCES ai_providers(id) ON DELETE SET NULL,
    model                text NOT NULL,
    rule                 jsonb NOT NULL,
    tz                   text NOT NULL,
    enabled              boolean NOT NULL DEFAULT true,
    next_run_at          timestamptz,
    last_run_at          timestamptz,
    last_run_id          uuid REFERENCES ai_runs(id) ON DELETE SET NULL,
    last_status          text,
    last_error           text NOT NULL DEFAULT '',
    last_conversation_id uuid REFERENCES ai_conversations(id) ON DELETE SET NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_schedules_user ON ai_schedules (user_id, created_at);
CREATE INDEX idx_ai_schedules_due ON ai_schedules (next_run_at) WHERE enabled;

-- 定时任务起的对话;删任务置空
ALTER TABLE ai_conversations ADD COLUMN schedule_id uuid REFERENCES ai_schedules(id) ON DELETE SET NULL;

-- 新通知类型「定时任务做完 / 出错」:已有的推送渠道默认也推(和 note_reminder、assistant_provider_off 一样)
UPDATE notify_channels SET events = array_append(events, 'assistant_schedule_done')
WHERE NOT ('assistant_schedule_done' = ANY (events));

-- +goose Down
UPDATE notify_channels SET events = array_remove(events, 'assistant_schedule_done');
ALTER TABLE ai_conversations DROP COLUMN schedule_id;
DROP TABLE ai_schedules;
ALTER TABLE ai_prefs DROP COLUMN vision;
DELETE FROM tasks WHERE kind = 'vision_text';
ALTER TABLE tasks DROP CONSTRAINT tasks_kind_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check
    CHECK (kind IN ('verify_hash','thumb','video_cover','office_pdf','media_probe','extract_text','archive_index'));
-- 识出来的字是额外得来的,回退时按 parse 的规矩清掉(图片回到「不支持」、扫描件回到「空」等提取器重提)
DELETE FROM blob_texts WHERE method = 'vision';
ALTER TABLE blob_texts DROP COLUMN vision_attempts, DROP COLUMN method;
DELETE FROM instance_state WHERE key = 'ai.vision';
