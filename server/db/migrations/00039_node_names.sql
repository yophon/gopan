-- +goose Up
-- 名称历史(doc/45):每个节点叫过的名字。节点级,跟着节点走:移动不记(名字没变),
-- 复制出来的新节点从自己的起点记起(不带源的历史),硬删时随节点一起删。
-- 写入全在触发器里,与改名同一个事务:不管从哪条路改名(网页、批量、WebDAV、撤回、还原避重、Agent),都记得上。
--
-- kind:upload  上传时的原名(撞名自动改名之前),由上传定稿在建节点的同一事务里把起点改过来;
--       initial 其他起点:新建、复制、离线下载、解压等落下来时的名字,或本迁移之前就有的节点在那时的名字;
--       rename  改成的名字。
-- xact:写这一行的事务。同一事务里的连续改名只留最终结果(批量改名会先挪到临时名,别人看不到这一步)。
-- 顺序以 id 为准(同一节点的行按发生先后递增);at 不早于上一行。
CREATE TABLE node_names (
    id      bigserial PRIMARY KEY,
    node_id uuid NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    name    text NOT NULL,
    kind    text NOT NULL CHECK (kind IN ('upload', 'initial', 'rename')),
    at      timestamptz NOT NULL DEFAULT now(),
    xact    xid8 NOT NULL DEFAULT pg_current_xact_id()
);
CREATE INDEX idx_node_names_node ON node_names (node_id, id);
-- 属主自己的文件名搜索也认曾用名(ILIKE '%关键词%'),与 idx_nodes_name_trgm 同理
CREATE INDEX idx_node_names_name_trgm ON node_names USING gin (name gin_trgm_ops);

-- 已有的节点:不知道当初叫什么,也不知道是不是上传的,只记「现在这个名字」这一个起点。
-- 时刻取 updated_at:改名会刷新它,所以至少从那一刻起就叫这个名字(没改过的就是建的时刻)。
INSERT INTO node_names (node_id, name, kind, at)
SELECT id, name, 'initial', updated_at FROM nodes;

-- +goose StatementBegin
CREATE FUNCTION gopan_node_names_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO node_names (node_id, name, kind, at) VALUES (NEW.id, NEW.name, 'initial', NEW.created_at);
    RETURN NULL;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION gopan_node_names_rename() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    last node_names%ROWTYPE;
    prev text;
BEGIN
    SELECT * INTO last FROM node_names WHERE node_id = NEW.id ORDER BY id DESC LIMIT 1;
    IF NOT FOUND THEN
        -- 没有任何记录(不该有,比如关着触发器导进来的行):先把改名前的名字补成起点
        INSERT INTO node_names (node_id, name, kind, at)
        VALUES (NEW.id, OLD.name, 'initial', least(OLD.updated_at, now()))
        RETURNING * INTO last;
    END IF;
    IF last.kind = 'rename' AND last.xact = pg_current_xact_id() THEN
        -- 同一事务里又改了一次:合并成一条;改回了事务开始前的名字就当没改
        SELECT name INTO prev FROM node_names WHERE node_id = NEW.id AND id < last.id ORDER BY id DESC LIMIT 1;
        IF FOUND AND prev = NEW.name THEN
            DELETE FROM node_names WHERE id = last.id;
        ELSE
            UPDATE node_names SET name = NEW.name WHERE id = last.id;
        END IF;
    ELSE
        INSERT INTO node_names (node_id, name, kind, at)
        VALUES (NEW.id, NEW.name, 'rename', greatest(now(), last.at));
    END IF;
    RETURN NULL;
END
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_node_names_insert AFTER INSERT ON nodes
    FOR EACH ROW EXECUTE FUNCTION gopan_node_names_insert();
CREATE TRIGGER trg_node_names_rename AFTER UPDATE OF name ON nodes
    FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name) EXECUTE FUNCTION gopan_node_names_rename();

-- 上传会话记下上传原名(自动改名之前);定稿建节点时写进名称历史。
-- 为空:收集 / 分享访客的会话(target_name 就是原名,落库时才挑不撞的名字),或本迁移之前开的会话(不知道原名)。
ALTER TABLE upload_sessions ADD COLUMN upload_name text;
ALTER TABLE transfer_sessions ADD COLUMN upload_name text;

-- +goose Down
ALTER TABLE transfer_sessions DROP COLUMN upload_name;
ALTER TABLE upload_sessions DROP COLUMN upload_name;
DROP TRIGGER trg_node_names_rename ON nodes;
DROP TRIGGER trg_node_names_insert ON nodes;
DROP FUNCTION gopan_node_names_rename();
DROP FUNCTION gopan_node_names_insert();
DROP TABLE node_names;
