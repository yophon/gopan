package graph

// This file will not be regenerated automatically.
//
// 名称历史(doc/45)。resolver 里只调这里的方法。

import (
	"context"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
)

// nodeNameHistory 只给登录的属主:分享访客、收集访客等身份 FORBIDDEN,别人的、不存在的 NOT_FOUND。
func (r *Resolver) nodeNameHistory(ctx context.Context, nodeID string) ([]*NodeNameEntry, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	id, err := uuid.Parse(nodeID)
	if err != nil {
		return nil, service.ErrNotFound
	}
	rows, err := r.Nodes.NameHistory(ctx, ident.UserID, id)
	if err != nil {
		return nil, err
	}
	out := make([]*NodeNameEntry, len(rows))
	for i, row := range rows {
		out[i] = &NodeNameEntry{Name: row.Name, At: row.At.Time, Kind: row.Kind}
	}
	return out, nil
}
