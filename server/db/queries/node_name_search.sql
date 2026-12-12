-- 属主自己的文件名搜索也认曾用名(doc/45、doc/47)和文件描述(doc/51):现在的名字命中,或名称历史里任何一个名字
-- (上传原名、起点、改过的名字)命中,或自己写的描述命中,都算搜到。只给登录用户自己的 searchNodes 用;
-- 分享访客(SearchNodesInSubtree)、MCP(SearchNodes)照旧只认现在的名字,别人的历史、描述不会漏出去。
--
-- 分组 name_rank:0 = 现在的名字命中,1 = 只有曾用名或描述命中;先排 0 组再排 1 组,组内照旧排序。
-- 曾用名 former_name:只在 name_rank = 1 时给出最近那个(id 最大的)命中的曾用名,其余为空串。
-- 描述 description_text:只在 name_rank = 1 且描述命中时给出整段描述(片段在 Go 里截),其余为空串。
-- 关键词为空(只按筛选找)时全部算 0 组,不查历史和描述。

-- name: SearchOwnNodes :many
-- 不带筛选:键集翻页 (name_rank, updated_at DESC, id);首页 c_rank 传 NULL。
SELECT n.*, b.size AS blob_size, b.mime AS blob_mime, b.sha256 AS blob_sha256,
       (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN 0 ELSE 1 END)::int AS name_rank,
       (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN ''
             ELSE COALESCE((SELECT h.name FROM node_names h
                            WHERE h.node_id = n.id AND h.name ILIKE '%' || sqlc.arg(q)::text || '%'
                            ORDER BY h.id DESC LIMIT 1), '') END)::text AS former_name,
       (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN ''
             ELSE COALESCE((SELECT dd.text FROM node_descriptions dd
                            WHERE dd.node_id = n.id AND dd.text ILIKE '%' || sqlc.arg(q)::text || '%'), '') END)::text AS description_text
FROM nodes n
LEFT JOIN blobs b ON b.id = n.blob_id
WHERE n.owner_id = sqlc.arg(owner_id) AND n.deleted_at IS NULL
  AND (n.name ILIKE '%' || sqlc.arg(q)::text || '%'
       OR (sqlc.arg(q)::text <> ''
           AND (n.id IN (SELECT h.node_id FROM node_names h WHERE h.name ILIKE '%' || sqlc.arg(q)::text || '%')
                OR n.id IN (SELECT dd.node_id FROM node_descriptions dd
                            WHERE dd.owner_id = sqlc.arg(owner_id) AND dd.text ILIKE '%' || sqlc.arg(q)::text || '%'))))
  AND (sqlc.narg(c_rank)::int IS NULL
       OR (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN 0 ELSE 1 END) > sqlc.narg(c_rank)::int
       OR ((CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN 0 ELSE 1 END) = sqlc.narg(c_rank)::int
           AND (n.updated_at < sqlc.narg(c_updated)::timestamptz
                OR (n.updated_at = sqlc.narg(c_updated)::timestamptz AND n.id > sqlc.narg(c_id)::uuid))))
ORDER BY name_rank, n.updated_at DESC, n.id
LIMIT sqlc.arg(lim);

-- name: SearchOwnNodesFiltered :many
-- 带筛选(doc/30):条件、排序与 SearchNodesFiltered 相同,只是先按 name_rank 分组;偏移翻页。
WITH RECURSIVE sub AS (
    SELECT r.id FROM nodes r
    WHERE r.id = sqlc.narg(root)::uuid AND r.owner_id = sqlc.arg(owner_id) AND r.deleted_at IS NULL
    UNION ALL
    SELECT c.id FROM nodes c JOIN sub s ON c.parent_id = s.id
    WHERE c.deleted_at IS NULL
)
SELECT n.*, b.size AS blob_size, b.mime AS blob_mime, b.sha256 AS blob_sha256,
       (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN 0 ELSE 1 END)::int AS name_rank,
       (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN ''
             ELSE COALESCE((SELECT h.name FROM node_names h
                            WHERE h.node_id = n.id AND h.name ILIKE '%' || sqlc.arg(q)::text || '%'
                            ORDER BY h.id DESC LIMIT 1), '') END)::text AS former_name,
       (CASE WHEN n.name ILIKE '%' || sqlc.arg(q)::text || '%' THEN ''
             ELSE COALESCE((SELECT dd.text FROM node_descriptions dd
                            WHERE dd.node_id = n.id AND dd.text ILIKE '%' || sqlc.arg(q)::text || '%'), '') END)::text AS description_text
FROM nodes n
LEFT JOIN blobs b ON b.id = n.blob_id
WHERE n.owner_id = sqlc.arg(owner_id) AND n.deleted_at IS NULL
  AND (n.name ILIKE '%' || sqlc.arg(q)::text || '%'
       OR (sqlc.arg(q)::text <> ''
           AND (n.id IN (SELECT h.node_id FROM node_names h WHERE h.name ILIKE '%' || sqlc.arg(q)::text || '%')
                OR n.id IN (SELECT dd.node_id FROM node_descriptions dd
                            WHERE dd.owner_id = sqlc.arg(owner_id) AND dd.text ILIKE '%' || sqlc.arg(q)::text || '%'))))
  AND (sqlc.narg(root)::uuid IS NULL OR (n.id <> sqlc.narg(root)::uuid AND n.id IN (SELECT s.id FROM sub s)))
  AND (sqlc.narg(types)::text[] IS NULL
       OR (n.kind = 'folder' AND 'folder' = ANY(sqlc.narg(types)::text[]))
       OR (n.kind = 'file' AND gopan_file_category(n.name, b.mime) = ANY(sqlc.narg(types)::text[])))
  AND (sqlc.narg(after)::timestamptz IS NULL OR n.updated_at >= sqlc.narg(after)::timestamptz)
  AND (sqlc.narg(before)::timestamptz IS NULL OR n.updated_at < sqlc.narg(before)::timestamptz)
  AND (sqlc.narg(min_size)::bigint IS NULL OR b.size >= sqlc.narg(min_size)::bigint)
  AND (sqlc.narg(max_size)::bigint IS NULL OR b.size <= sqlc.narg(max_size)::bigint)
ORDER BY
  name_rank,
  CASE WHEN sqlc.arg(sort)::text = 'NAME' THEN n.name COLLATE natural_sort END ASC,
  CASE WHEN sqlc.arg(sort)::text = 'SIZE' THEN b.size END DESC NULLS LAST,
  n.updated_at DESC, n.id
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountSearchOwnNodes :one
-- 两种搜索共用的总数(不带筛选时各筛选项传 NULL)。
WITH RECURSIVE sub AS (
    SELECT r.id FROM nodes r
    WHERE r.id = sqlc.narg(root)::uuid AND r.owner_id = sqlc.arg(owner_id) AND r.deleted_at IS NULL
    UNION ALL
    SELECT c.id FROM nodes c JOIN sub s ON c.parent_id = s.id
    WHERE c.deleted_at IS NULL
)
SELECT count(*) FROM nodes n
LEFT JOIN blobs b ON b.id = n.blob_id
WHERE n.owner_id = sqlc.arg(owner_id) AND n.deleted_at IS NULL
  AND (n.name ILIKE '%' || sqlc.arg(q)::text || '%'
       OR (sqlc.arg(q)::text <> ''
           AND (n.id IN (SELECT h.node_id FROM node_names h WHERE h.name ILIKE '%' || sqlc.arg(q)::text || '%')
                OR n.id IN (SELECT dd.node_id FROM node_descriptions dd
                            WHERE dd.owner_id = sqlc.arg(owner_id) AND dd.text ILIKE '%' || sqlc.arg(q)::text || '%'))))
  AND (sqlc.narg(root)::uuid IS NULL OR (n.id <> sqlc.narg(root)::uuid AND n.id IN (SELECT s.id FROM sub s)))
  AND (sqlc.narg(types)::text[] IS NULL
       OR (n.kind = 'folder' AND 'folder' = ANY(sqlc.narg(types)::text[]))
       OR (n.kind = 'file' AND gopan_file_category(n.name, b.mime) = ANY(sqlc.narg(types)::text[])))
  AND (sqlc.narg(after)::timestamptz IS NULL OR n.updated_at >= sqlc.narg(after)::timestamptz)
  AND (sqlc.narg(before)::timestamptz IS NULL OR n.updated_at < sqlc.narg(before)::timestamptz)
  AND (sqlc.narg(min_size)::bigint IS NULL OR b.size >= sqlc.narg(min_size)::bigint)
  AND (sqlc.narg(max_size)::bigint IS NULL OR b.size <= sqlc.narg(max_size)::bigint);
