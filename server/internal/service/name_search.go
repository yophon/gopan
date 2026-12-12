package service

// 属主自己的文件名搜索也认曾用名(doc/45 名称历史接进 doc/47 统一搜索)和文件描述(doc/51)。
// 现在的名字命中的排前,只有曾用名(上传原名、起点、改过的名字)或描述命中的排后,组内照旧排序;
// 后一组带上最近那个命中的曾用名、描述里命中的那一段。只给登录用户自己的 searchNodes 用:分享访客走 SearchInSubtree,
// MCP 走 Search,都只认现在的名字。

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/store"
)

const (
	// 游标与 SEARCH / SEARCH_FILTERED 不通用:多了分组,拿旧游标来就从头开始
	orderSearchOwn         = "SEARCH_OWN"
	orderSearchOwnFiltered = "SEARCH_OWN_FILTERED"
)

// descriptionHitRunes 搜索结果里描述片段的长度(码点)
const descriptionHitRunes = 80

// NameHit 属主搜索的一行。FormerName 只在现在的名字没命中、靠曾用名搜到时才有;
// DescriptionHit 只在现在的名字没命中、描述命中时才有(描述里命中的那一段)。
type NameHit struct {
	store.SearchNodesRow
	FormerName     *string
	DescriptionHit *string
}

func nameHit(r store.SearchOwnNodesRow, kw string) NameHit {
	h := NameHit{SearchNodesRow: store.SearchNodesRow{
		ID: r.ID, OwnerID: r.OwnerID, ParentID: r.ParentID, Name: r.Name, Kind: r.Kind, BlobID: r.BlobID,
		DeletedAt: r.DeletedAt, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		SubtreeBytes: r.SubtreeBytes, SubtreeCount: r.SubtreeCount, StatsStale: r.StatsStale,
		StarredAt: r.StarredAt, OpenedAt: r.OpenedAt,
		BlobSize: r.BlobSize, BlobMime: r.BlobMime, BlobSha256: r.BlobSha256,
	}}
	if r.NameRank == 1 && r.FormerName != "" {
		f := r.FormerName
		h.FormerName = &f
	}
	if r.NameRank == 1 && r.DescriptionText != "" {
		d := descriptionSnippet(r.DescriptionText, kw, descriptionHitRunes)
		h.DescriptionHit = &d
	}
	return h
}

// SearchOwn 不带筛选的属主文件名搜索:键集翻页 (分组, 修改时间新到旧, id)。关键词为空不返回。
func (s *Nodes) SearchOwn(ctx context.Context, owner uuid.UUID, q string, cursor *string) (*Page[NameHit], error) {
	kw := strings.TrimSpace(q)
	if kw == "" {
		return &Page[NameHit]{}, nil
	}
	arg := store.SearchOwnNodesParams{Q: kw, OwnerID: owner, Lim: pageSize}
	if cur := decodeCursor(cursor, orderSearchOwn, true); cur != nil && (cur.R == 0 || cur.R == 1) {
		r := int32(cur.R)
		id := cur.ID
		arg.CRank, arg.CUpdated, arg.CID = &r, tstz(time.Unix(0, cur.T)), &id
	}
	rows, err := s.q.SearchOwnNodes(ctx, arg)
	if err != nil {
		return nil, err
	}
	total, err := s.q.CountSearchOwnNodes(ctx, store.CountSearchOwnNodesParams{OwnerID: owner, Q: kw})
	if err != nil {
		return nil, err
	}
	page := &Page[NameHit]{Items: mapSlice(rows, func(r store.SearchOwnNodesRow) NameHit { return nameHit(r, kw) }), Total: total}
	if len(rows) == pageSize {
		last := rows[len(rows)-1]
		page.NextCursor = encodeCursor(cursorPayload{
			O: orderSearchOwn, D: true, R: int(last.NameRank), T: last.UpdatedAt.Time.UnixNano(), ID: last.ID,
		})
	}
	return page, nil
}

// SearchOwnFiltered 带筛选的属主文件名搜索(条件与 SearchFiltered 相同);偏移翻页。
// 关键词为空时只按筛选找,不查历史,也不给曾用名。
func (s *Nodes) SearchOwnFiltered(ctx context.Context, owner uuid.UUID, q string, f SearchFilter, cursor *string) (*Page[NameHit], error) {
	if err := f.validate(); err != nil {
		return nil, err
	}
	kw := strings.TrimSpace(q)
	if kw == "" && !f.conditions() {
		return &Page[NameHit]{}, nil
	}
	off := 0
	if cur := decodeCursor(cursor, orderSearchOwnFiltered, false); cur != nil && cur.Off > 0 {
		off = cur.Off
	}
	order := f.Order
	if order == "" {
		order = "UPDATED"
	}
	types, after, before := optTypes(f.Types), optTime(f.After), optTime(f.Before)
	rows, err := s.q.SearchOwnNodesFiltered(ctx, store.SearchOwnNodesFilteredParams{
		Q: kw, OwnerID: owner, Root: f.Root, Types: types, After: after, Before: before,
		MinSize: f.MinSize, MaxSize: f.MaxSize, Sort: order, Off: int32(off), Lim: pageSize,
	})
	if err != nil {
		return nil, err
	}
	total, err := s.q.CountSearchOwnNodes(ctx, store.CountSearchOwnNodesParams{
		OwnerID: owner, Q: kw, Root: f.Root, Types: types, After: after, Before: before,
		MinSize: f.MinSize, MaxSize: f.MaxSize,
	})
	if err != nil {
		return nil, err
	}
	page := &Page[NameHit]{
		Items: mapSlice(rows, func(r store.SearchOwnNodesFilteredRow) NameHit { return nameHit(store.SearchOwnNodesRow(r), kw) }),
		Total: total,
	}
	if next := off + len(rows); len(rows) == pageSize && int64(next) < total && next < maxSearchOffset {
		page.NextCursor = encodeCursor(cursorPayload{O: orderSearchOwnFiltered, Off: next})
	}
	return page, nil
}
