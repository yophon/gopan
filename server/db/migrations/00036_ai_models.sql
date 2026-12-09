-- +goose Up
-- 逐个管模型、模型资料、健康、余额、按模型记用量(doc/40,3.30.0)。

-- 每个模型一行。model 是上游的模型 id(对话里存的也是它);meta 是自动得来的资料(上游列表自带 / models.dev),
-- 每次拉取覆盖;override 是管理员手改的,永不被覆盖。生效值 = override 盖在 meta 上。
CREATE TABLE ai_models (
    provider_id   uuid NOT NULL REFERENCES ai_providers(id) ON DELETE CASCADE,
    model         text NOT NULL,
    display_name  text NOT NULL DEFAULT '',
    enabled       boolean NOT NULL DEFAULT false,
    sort          integer NOT NULL DEFAULT 0,
    source        text NOT NULL DEFAULT 'manual' CHECK (source IN ('upstream', 'manual')),
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    missing_since timestamptz,              -- 上次拉取时上游列表里没有它
    meta          jsonb NOT NULL DEFAULT '{}',
    meta_src      text NOT NULL DEFAULT '', -- upstream / models.dev / ''
    override      jsonb NOT NULL DEFAULT '{}',
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider_id, model)
);
CREATE INDEX idx_ai_models_order ON ai_models (provider_id, sort, model);

-- 原来手填的模型列表:照顺序展开成启用的行
INSERT INTO ai_models (provider_id, model, enabled, sort, source, first_seen_at)
SELECT p.id, m.model, true, (m.ord - 1)::int, 'manual', p.created_at
FROM ai_providers p, unnest(p.models) WITH ORDINALITY AS m(model, ord)
ON CONFLICT DO NOTHING;
ALTER TABLE ai_providers DROP COLUMN models;

-- 拉取、看过、健康(转发时顺手记)、余额(免费查询接口)
ALTER TABLE ai_providers
    ADD COLUMN synced_at     timestamptz,
    ADD COLUMN reviewed_at   timestamptz,
    ADD COLUMN last_ok_at    timestamptz,
    ADD COLUMN last_error_at timestamptz,
    ADD COLUMN last_error    text NOT NULL DEFAULT '',
    ADD COLUMN latency_ms    integer,
    ADD COLUMN balance       jsonb;

-- 用量按模型记;原来的行模型记成空串
ALTER TABLE ai_usage ADD COLUMN model text NOT NULL DEFAULT '';
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_pkey;
ALTER TABLE ai_usage ADD PRIMARY KEY (user_id, provider_id, day, model);

-- models.dev 的资料(每天最多更新一次,整表替换);host 是 api 地址的主机名,按域名匹配用
CREATE TABLE ai_catalog_providers (
    id   text PRIMARY KEY,
    name text NOT NULL DEFAULT '',
    api  text NOT NULL DEFAULT '',
    host text NOT NULL DEFAULT ''
);
CREATE INDEX idx_ai_catalog_providers_host ON ai_catalog_providers (host);
CREATE TABLE ai_catalog_models (
    provider text NOT NULL,
    model    text NOT NULL,
    data     jsonb NOT NULL,
    PRIMARY KEY (provider, model)
);
CREATE INDEX idx_ai_catalog_models_model ON ai_catalog_models (model);

-- 新的通知类型「模型服务自动停用」:已有的推送渠道默认也推(和 note_reminder 那次一样)
UPDATE notify_channels SET events = array_append(events, 'assistant_provider_off')
WHERE NOT ('assistant_provider_off' = ANY (events));

-- +goose Down
UPDATE notify_channels SET events = array_remove(events, 'assistant_provider_off');
DROP TABLE ai_catalog_models;
DROP TABLE ai_catalog_providers;
-- 合并回每天一行(按模型拆开的加起来)
CREATE TEMP TABLE ai_usage_down AS
SELECT user_id, provider_id, day, sum(requests)::int AS requests, sum(input_tokens)::bigint AS input_tokens, sum(output_tokens)::bigint AS output_tokens
FROM ai_usage GROUP BY user_id, provider_id, day;
DELETE FROM ai_usage;
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_pkey;
ALTER TABLE ai_usage DROP COLUMN model;
INSERT INTO ai_usage (user_id, provider_id, day, requests, input_tokens, output_tokens)
SELECT user_id, provider_id, day, requests, input_tokens, output_tokens FROM ai_usage_down;
DROP TABLE ai_usage_down;
ALTER TABLE ai_usage ADD PRIMARY KEY (user_id, provider_id, day);
ALTER TABLE ai_providers
    DROP COLUMN balance, DROP COLUMN latency_ms, DROP COLUMN last_error, DROP COLUMN last_error_at,
    DROP COLUMN last_ok_at, DROP COLUMN reviewed_at, DROP COLUMN synced_at;
ALTER TABLE ai_providers ADD COLUMN models text[] NOT NULL DEFAULT '{}';
UPDATE ai_providers p SET models = COALESCE(
    (SELECT array_agg(m.model ORDER BY m.sort, m.model) FROM ai_models m WHERE m.provider_id = p.id AND m.enabled), '{}');
DROP TABLE ai_models;
