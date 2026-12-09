-- +goose Up
-- 助手的花费与余额提醒(doc/41,3.31.0):用量按用途分、记缓存和当时的花费,每段对话累计,余额快用完提醒。

-- 用途:chat(聊天,含服务器上运行)/ test(试一下)/ vision_text(图片识字,doc/37)。每日额度只算 chat。
-- input_tokens 含缓存命中的部分;cost 是记账那一刻按当时价格算的,旧记录没有(报表里按现价估)。
ALTER TABLE ai_usage
    ADD COLUMN purpose            text NOT NULL DEFAULT 'chat' CHECK (purpose IN ('chat', 'test', 'vision_text')),
    ADD COLUMN cached_tokens      bigint NOT NULL DEFAULT 0,
    ADD COLUMN cache_write_tokens bigint NOT NULL DEFAULT 0,
    ADD COLUMN cost               numeric,
    ADD COLUMN currency           text;
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_pkey;
ALTER TABLE ai_usage ADD PRIMARY KEY (user_id, provider_id, day, model, purpose);

-- 每段对话经服务器转发的用量;cost 按币种累计({"USD":0.012}),direct = 用过直连(那部分算不到)
ALTER TABLE ai_conversations
    ADD COLUMN input_tokens  bigint NOT NULL DEFAULT 0,
    ADD COLUMN output_tokens bigint NOT NULL DEFAULT 0,
    ADD COLUMN cached_tokens bigint NOT NULL DEFAULT 0,
    ADD COLUMN cost          jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN direct        boolean NOT NULL DEFAULT false;

-- 余额提醒:balance_alert 空 = 按币种默认(CNY 10、USD 2),0 = 不提醒;balance_alerted_at = 提醒过、还没回到线上。
-- balance_checked_at:上次试着查余额的时间(查不了的服务也记,免得每小时都去碰一次)
ALTER TABLE ai_providers
    ADD COLUMN balance_alert      numeric,
    ADD COLUMN balance_alerted_at timestamptz,
    ADD COLUMN balance_checked_at timestamptz;

-- 新的通知类型「模型服务余额不足」:已有的推送渠道默认也推(和 assistant_provider_off 一样)
UPDATE notify_channels SET events = array_append(events, 'assistant_balance_low')
WHERE NOT ('assistant_balance_low' = ANY (events));

-- models.dev 目录多存一项缓存写入价:清掉刷新记录(时间和 ETag),下次维护整份重下重解析;目录表在那之前照常用
DELETE FROM instance_state WHERE key = 'ai.catalog';

-- +goose Down
UPDATE notify_channels SET events = array_remove(events, 'assistant_balance_low');
ALTER TABLE ai_providers DROP COLUMN balance_checked_at, DROP COLUMN balance_alerted_at, DROP COLUMN balance_alert;
ALTER TABLE ai_conversations DROP COLUMN direct, DROP COLUMN cost, DROP COLUMN cached_tokens, DROP COLUMN output_tokens, DROP COLUMN input_tokens;
CREATE TEMP TABLE ai_usage_down AS
SELECT user_id, provider_id, day, model, sum(requests)::int AS requests, sum(input_tokens)::bigint AS input_tokens,
       sum(output_tokens)::bigint AS output_tokens
FROM ai_usage GROUP BY user_id, provider_id, day, model;
DELETE FROM ai_usage;
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_pkey;
ALTER TABLE ai_usage DROP COLUMN currency, DROP COLUMN cost, DROP COLUMN cache_write_tokens, DROP COLUMN cached_tokens, DROP COLUMN purpose;
INSERT INTO ai_usage (user_id, provider_id, day, model, requests, input_tokens, output_tokens)
SELECT user_id, provider_id, day, model, requests, input_tokens, output_tokens FROM ai_usage_down;
DROP TABLE ai_usage_down;
ALTER TABLE ai_usage ADD PRIMARY KEY (user_id, provider_id, day, model);
