package service

import (
	"strings"
	"testing"
	"time"
)

func TestParseBackupReport(t *testing.T) {
	r, err := ParseBackupReport([]byte(`{"startedAt":"2026-12-10T04:00:00+00:00","finishedAt":"2026-12-10T04:03:00+00:00",
		"ok":true,"mode":"sync","localBytes":123,"dbBytes":45,"future":"ignored",
		"offsite":{"target":" yuyun:/srv/gopan-backup ","ok":false,"error":"` + strings.Repeat("满", 600) + `",
		"lastOkAt":"2026-11-24T04:05:00+00:00","freeBytes":1,"totalBytes":2,"usedBytes":3,"snapshots":4,"oldest":"2026-11-18","newest":"2026-12-10"}}`))
	if err != nil {
		t.Fatal(err)
	}
	if r.Mode != "sync" || !r.OK || r.FinishedAt == nil || r.Offsite == nil || r.Offsite.Target != "yuyun:/srv/gopan-backup" {
		t.Fatalf("解析不对:%+v", r)
	}
	if n := len([]rune(r.Offsite.Error)); n != backupErrMax+1 {
		t.Fatalf("错误信息该截到 %d 字再加省略号,实际 %d", backupErrMax, n)
	}
	if r.Offsite.LastOKAt == nil || r.Offsite.LastOKAt.UTC().Day() != 24 {
		t.Fatalf("lastOkAt 没解析出来:%v", r.Offsite.LastOKAt)
	}
	for _, bad := range []string{`{`, `{"ok":true,"mode":"sync"}`, `{"startedAt":"2026-12-10T04:00:00Z","mode":"zip"}`} {
		if _, err := ParseBackupReport([]byte(bad)); err == nil {
			t.Fatalf("%s 应该报错", bad)
		}
	}
}

func TestBackupProblem(t *testing.T) {
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	ago := func(h int) *time.Time { t := now.Add(-time.Duration(h) * time.Hour); return &t }
	okRun := func(o *BackupOffsiteReport) *BackupReport {
		return &BackupReport{StartedAt: *ago(8), OK: true, Mode: "sync", Offsite: o}
	}
	cases := []struct {
		name   string
		lastOK *time.Time
		run    *BackupReport
		stale  bool
		level  string
		has    string
	}{
		{"从没报过", nil, nil, false, "", ""},
		{"老脚本只报平安,正常", ago(8), nil, false, "", ""},
		{"老脚本只报平安,停了", ago(40), nil, true, LvAlert, "超过 36 小时"},
		{"本地失败", ago(32), &BackupReport{StartedAt: *ago(8), Mode: "sync", Error: "pg_dump 失败"}, false, LvAlert, "pg_dump 失败"},
		{"本地失败又超时", ago(40), &BackupReport{StartedAt: *ago(8), Mode: "sync"}, true, LvAlert, "上次备份失败"},
		{"成功但停了", ago(40), okRun(nil), true, LvAlert, "超过 36 小时"},
		{"异地失败", ago(8), okRun(&BackupOffsiteReport{Target: "yuyun:/srv", Error: "No space left on device", LastOKAt: ago(400)}), false, LvWarn, "No space left"},
		{"异地从没成功", ago(8), okRun(&BackupOffsiteReport{Target: "yuyun:/srv"}), false, LvWarn, "还没成功过"},
		{"异地快满", ago(8), okRun(&BackupOffsiteReport{Target: "yuyun:/srv", OK: true, FreeBytes: 2 << 30, TotalBytes: 30 << 30}), false, LvWarn, "快满了"},
		{"异地剩不到 1G", ago(8), okRun(&BackupOffsiteReport{Target: "yuyun:/srv", OK: true, FreeBytes: 500 << 20, TotalBytes: 4 << 30}), false, LvWarn, "快满了"},
		{"异地正常", ago(8), okRun(&BackupOffsiteReport{Target: "yuyun:/srv", OK: true, FreeBytes: 12 << 30, TotalBytes: 30 << 30}), false, "", ""},
		{"拿不到异地空间不算满", ago(8), okRun(&BackupOffsiteReport{Target: "yuyun:/srv", OK: true}), false, "", ""},
	}
	for _, c := range cases {
		stale, problem, level := backupProblem(c.lastOK, c.run, now)
		if stale != c.stale || level != c.level || (c.has == "") != (problem == "") || !strings.Contains(problem, c.has) {
			t.Errorf("%s:stale=%v level=%q problem=%q", c.name, stale, level, problem)
		}
	}
}
