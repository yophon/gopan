-- 名称历史(doc/45)。行由 nodes 上的触发器写(见迁移 00039),这里只读,外加上传定稿时标一下原名。

-- name: ListNodeNames :many
-- 新的在前,第一行就是现在的名字。属主校验与读历史在同一条语句里(同一快照,不会读到一半被改名)
SELECT h.name, h.kind, h.at
FROM node_names h
JOIN nodes n ON n.id = h.node_id
WHERE h.node_id = @node_id AND n.owner_id = @owner_id
ORDER BY h.id DESC;

-- name: MarkNodeUploadName :exec
-- 刚建好的上传文件:把触发器记下的起点(initial)改成上传原名(upload);
-- 落下来的名字和原名不同(撞名自动改名等),再补一条改后名,与起点同一时刻。
-- 只认「只有一条 initial」的节点(刚建的),已有历史的不动
WITH first AS (
    UPDATE node_names h SET kind = 'upload', name = @upload_name::text
    WHERE h.node_id = @node_id AND h.kind = 'initial'
      AND NOT EXISTS (SELECT 1 FROM node_names o WHERE o.node_id = @node_id AND o.id <> h.id)
    RETURNING h.node_id, h.at
)
INSERT INTO node_names (node_id, name, kind, at)
SELECT n.id, n.name, 'rename', f.at
FROM first f JOIN nodes n ON n.id = f.node_id
WHERE n.name <> @upload_name::text;
