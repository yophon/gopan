package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/yophon/gopan/server/internal/store"
)

// 备份状态(doc/42):宿主机上的 scripts/backup.sh 每次跑完,把这一次的结果
// 用 `gopan admin backup-report` 报上来,存在 instance_state 'backup:status'。
// 管理页读它,再加上心跳('heartbeat:backup',本地备份成功才刷新)算出要不要在顶上挂提醒。

const (
	backupStatusKey = "backup:status"
	// 超过这么久没有一次成功的本地备份,就算「停了」。和 CheckHeartbeats 的提醒同一个线
	backupStaleAfter = 36 * time.Hour
	// 异地剩余空间低于总量的这个比例(或低于 backupOffsiteMinFree)就提醒,
	// 赶在写满之前(2026-11 那次就是盘慢慢写满、之后天天失败)
	backupOffsiteLowRatio = 0.10
	backupOffsiteMinFree  = 1 << 30
	backupErrMax          = 500
)

// BackupReport 脚本报上来的一次运行。字段由 scripts/backup.sh 拼 JSON 写入,改这里要同步改脚本。
type BackupReport struct {
	StartedAt  time.Time  `json:"startedAt"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
	// 本地那份(数据库导出,tar 模式下还有对象打包)做完了
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
	// sync:对象增量同步到异地;tar:每天在本机打全量包
	Mode       string `json:"mode"`
	LocalBytes int64  `json:"localBytes"`
	DBBytes    int64  `json:"dbBytes"`
	// 没配异地时为 nil
	Offsite *BackupOffsiteReport `json:"offsite,omitempty"`
}

type BackupOffsiteReport struct {
	Target   string     `json:"target"`
	OK       bool       `json:"ok"`
	Error    string     `json:"error,omitempty"`
	LastOKAt *time.Time `json:"lastOkAt,omitempty"`
	// 异地盘的剩余与总量;备份目录自己占了多少(硬链接只算一次)。拿不到时为 0
	FreeBytes  int64 `json:"freeBytes"`
	TotalBytes int64 `json:"totalBytes"`
	UsedBytes  int64 `json:"usedBytes"`
	// 对象快照有几份、最早和最新是哪天(YYYY-MM-DD)
	Snapshots int    `json:"snapshots"`
	Oldest    string `json:"oldest,omitempty"`
	Newest    string `json:"newest,omitempty"`
}

// ParseBackupReport 解析并整理脚本报上来的 JSON。多出来的字段忽略(脚本比服务新也能报)。
func ParseBackupReport(raw []byte) (*BackupReport, error) {
	var r BackupReport
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil, fmt.Errorf("备份报告不是合法的 JSON:%w", err)
	}
	if r.StartedAt.IsZero() {
		return nil, errors.New("备份报告缺 startedAt")
	}
	switch r.Mode {
	case "sync", "tar":
	default:
		return nil, fmt.Errorf("备份报告的 mode 只能是 sync / tar,收到 %q", r.Mode)
	}
	r.Error = clipRunes(strings.TrimSpace(r.Error), backupErrMax)
	if o := r.Offsite; o != nil {
		o.Error = clipRunes(strings.TrimSpace(o.Error), backupErrMax)
		o.Target = clipRunes(strings.TrimSpace(o.Target), 200)
	}
	return &r, nil
}

func clipRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

// SaveBackupReport 存下这一次的结果;本地成功时顺带报平安(和老脚本的 --heartbeat backup 一样)。
func (n *Notifier) SaveBackupReport(ctx context.Context, r *BackupReport) error {
	v, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if err := n.q.SetInstanceState(ctx, store.SetInstanceStateParams{Key: backupStatusKey, Value: v}); err != nil {
		return err
	}
	if r.OK {
		return n.Heartbeat(ctx, "backup")
	}
	return nil
}

// BackupStatusView 管理页「备份」那一块。
type BackupStatusView struct {
	// 上次本地备份成功的时间(心跳);从没报过平安为 nil
	LastOKAt *time.Time
	Stale    bool
	// 要管理员处理的事,一句话;没有为空。ProblemLevel 为 warn / alert
	Problem      string
	ProblemLevel string
	// 最近一次运行;3.34.0 之前的脚本只报平安,没有这个
	LastRun *BackupReport
}

func (a *Admin) BackupStatus(ctx context.Context, callerID uuid.UUID) (*BackupStatusView, error) {
	if err := a.require(ctx, callerID); err != nil {
		return nil, err
	}
	v := &BackupStatusView{}
	hb, err := a.q.GetInstanceState(ctx, backupHeartbeatKey)
	switch {
	case err == nil:
		t := hb.UpdatedAt.Time
		v.LastOKAt = &t
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, err
	}
	st, err := a.q.GetInstanceState(ctx, backupStatusKey)
	switch {
	case err == nil:
		r, perr := ParseBackupReport(st.Value)
		if perr != nil {
			return nil, perr
		}
		v.LastRun = r
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, err
	}
	v.Stale, v.Problem, v.ProblemLevel = backupProblem(v.LastOKAt, v.LastRun, time.Now())
	return v, nil
}

// backupProblem 按轻重挑一件最要紧的说。从没报过平安的实例(没装备份)不提醒,和 CheckHeartbeats 一致。
func backupProblem(lastOK *time.Time, run *BackupReport, now time.Time) (stale bool, problem, level string) {
	if lastOK == nil && run == nil {
		return false, "", ""
	}
	stale = lastOK == nil || now.Sub(*lastOK) >= backupStaleAfter
	if run != nil && !run.OK {
		msg := "上次备份失败(" + backupClock(run.StartedAt) + ")"
		if run.Error != "" {
			msg += ":" + run.Error
		}
		if lastOK != nil {
			msg += "。上次成功是 " + backupClock(*lastOK)
		}
		return stale, msg, LvAlert
	}
	if stale {
		msg := "超过 36 小时没有备份成功"
		if lastOK != nil {
			msg += ",上次是 " + backupClock(*lastOK)
		}
		return stale, msg + "。看一下宿主机上的 cron 与 /var/log/gopan-backup.log。", LvAlert
	}
	if run == nil || run.Offsite == nil {
		return false, "", ""
	}
	o := run.Offsite
	if !o.OK {
		msg := "异地备份失败"
		if o.Error != "" {
			msg += ":" + o.Error
		}
		if o.LastOKAt != nil {
			msg += "。上次异地成功是 " + backupClock(*o.LastOKAt)
		} else {
			msg += "。异地还没成功过"
		}
		return false, msg, LvWarn
	}
	if o.TotalBytes > 0 && (o.FreeBytes < backupOffsiteMinFree || float64(o.FreeBytes) < float64(o.TotalBytes)*backupOffsiteLowRatio) {
		return false, fmt.Sprintf("异地备份盘快满了:只剩 %s(共 %s)。写满以后每天的异地备份都会失败,清一清备份机或调小保留天数。",
			humanBytes(o.FreeBytes), humanBytes(o.TotalBytes)), LvWarn
	}
	return false, "", ""
}

func backupClock(t time.Time) string { return t.Local().Format("01-02 15:04") }
