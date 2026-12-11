package service_test

// 备份状态(doc/42):脚本报上来 → 管理页读出来。要 TEST_DB_URL。

import (
	"testing"

	"github.com/yophon/gopan/server/internal/fetcher"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func TestBackupReportRoundTrip(t *testing.T) {
	pool := setup(t)
	ctx := t.Context()
	auth := newAuth(pool)
	adminUser, err := auth.Register(ctx, "backup_admin", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	plain, err := auth.Register(ctx, "backup_plain", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, adminUser.User.ID); err != nil {
		t.Fatal(err)
	}
	admin := service.NewAdmin(store.New(pool), 1<<30)
	n := service.NewNotifier(pool, fetcher.Guard{}, "")

	if _, err := admin.BackupStatus(ctx, plain.User.ID); err == nil {
		t.Fatal("普通用户不该看到备份状态")
	}
	v, err := admin.BackupStatus(ctx, adminUser.User.ID)
	if err != nil || v.LastOKAt != nil || v.LastRun != nil || v.Problem != "" {
		t.Fatalf("从没报过:%+v %v", v, err)
	}

	// 本地成功、异地失败:报平安,挂异地失败的提醒
	r, err := service.ParseBackupReport([]byte(`{"startedAt":"2026-12-10T04:00:00Z","ok":true,"mode":"sync","localBytes":2048,"dbBytes":1024,
		"offsite":{"target":"yuyun:/srv/gopan-backup","ok":false,"error":"异地空间不足"}}`))
	if err != nil {
		t.Fatal(err)
	}
	if err := n.SaveBackupReport(ctx, r); err != nil {
		t.Fatal(err)
	}
	v, err = admin.BackupStatus(ctx, adminUser.User.ID)
	if err != nil || v.LastOKAt == nil || v.Stale || v.LastRun == nil || v.LastRun.Offsite == nil || v.ProblemLevel != service.LvWarn {
		t.Fatalf("异地失败:%+v %v", v, err)
	}

	// 本地失败:不刷新平安时间,挂严重提醒
	if _, err := pool.Exec(ctx, `UPDATE instance_state SET updated_at = now() - interval '2 hours' WHERE key = 'heartbeat:backup'`); err != nil {
		t.Fatal(err)
	}
	before := *v.LastOKAt
	r, _ = service.ParseBackupReport([]byte(`{"startedAt":"2026-12-11T04:00:00Z","ok":false,"mode":"sync","error":"pg_dump 退出码 1"}`))
	if err := n.SaveBackupReport(ctx, r); err != nil {
		t.Fatal(err)
	}
	v, err = admin.BackupStatus(ctx, adminUser.User.ID)
	if err != nil || v.LastOKAt == nil || !v.LastOKAt.Before(before) || v.ProblemLevel != service.LvAlert || v.LastRun.OK {
		t.Fatalf("本地失败:%+v %v", v, err)
	}
}
