-- +goose Up
-- 模型服务的启停和排序、选模型的收藏、站点默认模型(doc/40,3.29.0)。

-- state:on / off(手动停用)/ auto_off(自动停用,doc/40 一,3.31.0 才用);停用的站点服务大家看不到,转发也拒绝
ALTER TABLE ai_providers
    ADD COLUMN state        text NOT NULL DEFAULT 'on' CHECK (state IN ('on', 'off', 'auto_off')),
    ADD COLUMN state_reason text NOT NULL DEFAULT '',
    ADD COLUMN state_at     timestamptz,
    ADD COLUMN sort         integer NOT NULL DEFAULT 0;

-- 原来按建的先后排;站点的、每人自己的各排各的
UPDATE ai_providers p SET sort = s.n
FROM (SELECT id, (row_number() OVER (PARTITION BY owner_id ORDER BY created_at) - 1)::int AS n FROM ai_providers) s
WHERE p.id = s.id;

-- 选模型的收藏,跟账号走:「服务 id|模型 id」
CREATE TABLE ai_prefs (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    favorites  text[] NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 站点默认模型:没选过的设备用它。原来的默认是第一个站点服务的第一个模型,照搬
INSERT INTO instance_state (key, value)
SELECT 'ai.default', jsonb_build_object('provider', id::text, 'model', models[1])
FROM ai_providers
WHERE owner_id IS NULL AND cardinality(models) > 0
ORDER BY created_at
LIMIT 1
ON CONFLICT (key) DO NOTHING;

-- +goose Down
DELETE FROM instance_state WHERE key = 'ai.default';
DROP TABLE ai_prefs;
ALTER TABLE ai_providers DROP COLUMN sort, DROP COLUMN state_at, DROP COLUMN state_reason, DROP COLUMN state;
