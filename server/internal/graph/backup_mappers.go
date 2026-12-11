package graph

// This file will not be regenerated automatically.
//
// 管理页的备份状态(doc/42)。

import (
	"context"

	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
)

func (r *queryResolver) adminBackup(ctx context.Context) (*AdminBackup, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	v, err := r.Admin.BackupStatus(ctx, ident.UserID)
	if err != nil {
		return nil, err
	}
	return gqlAdminBackup(v), nil
}

func gqlAdminBackup(v *service.BackupStatusView) *AdminBackup {
	out := &AdminBackup{
		LastOkAt:     v.LastOKAt,
		Stale:        v.Stale,
		Problem:      optStr(v.Problem),
		ProblemLevel: optStr(v.ProblemLevel),
	}
	if run := v.LastRun; run != nil {
		out.LastRun = &AdminBackupRun{
			StartedAt: run.StartedAt, FinishedAt: run.FinishedAt, Ok: run.OK, Error: optStr(run.Error),
			Mode: run.Mode, LocalBytes: run.LocalBytes, DbBytes: run.DBBytes,
		}
		if o := run.Offsite; o != nil {
			out.LastRun.Offsite = &AdminBackupOffsite{
				Target: o.Target, Ok: o.OK, Error: optStr(o.Error), LastOkAt: o.LastOKAt,
				FreeBytes: o.FreeBytes, TotalBytes: o.TotalBytes, UsedBytes: o.UsedBytes,
				Snapshots: o.Snapshots, Oldest: optStr(o.Oldest), Newest: optStr(o.Newest),
			}
		}
	}
	return out
}
