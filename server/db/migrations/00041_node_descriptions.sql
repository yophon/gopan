-- +goose Up
-- 文件描述(doc/51):属主私有,一个文件 / 文件夹最多一条。只有属主本人用登录凭证看得到、改得了;
-- 分享访客、MCP / 助手工具、管理员接口都不读这张表。彻底删除随节点一起删;复制出来的新节点不带。
--
-- source:manual 手写(含确认保存的 AI 草稿,ai_model 记生成它的模型);ai 自动整理按规则只填空白时写的。
CREATE TABLE node_descriptions (
    node_id    uuid PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
    owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text       text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
    source     text NOT NULL CHECK (source IN ('manual', 'ai')),
    ai_model   text,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_node_descriptions_owner ON node_descriptions (owner_id);
-- 属主自己的统一搜索按描述找(ILIKE '%关键词%'),与 idx_nodes_name_trgm 同理
CREATE INDEX idx_node_descriptions_text_trgm ON node_descriptions USING gin (text gin_trgm_ops);

-- 用量多一种用途:describe(AI 写文件描述)
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_purpose_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_purpose_check CHECK (purpose IN ('chat', 'test', 'vision_text', 'describe'));

-- +goose Down
DELETE FROM ai_usage WHERE purpose = 'describe';
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_purpose_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_purpose_check CHECK (purpose IN ('chat', 'test', 'vision_text'));
DROP TABLE node_descriptions;
