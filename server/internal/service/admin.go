package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/yophon/gopan/server/internal/fulltext"
	"github.com/yophon/gopan/server/internal/store"
)

// Admin 管理端操作。每个方法第一步 require:调用者必须是未禁用的 admin,
// 否则一律 FORBIDDEN——不区分"不是 admin"和"目标不存在",不暴露信息。
type Admin struct {
	q *store.Queries
	// pool 管理员角色、停用这类要防锁死的改动在事务里做;记管理记录(doc/52)
	pool         *pgxpool.Pool
	defaultQuota int64
	contentIndex bool // 只用来在概览里显示开没开
}

func NewAdmin(q *store.Queries, defaultQuota int64) *Admin {
	return &Admin{q: q, defaultQuota: defaultQuota, contentIndex: true}
}

// SetPool 接上连接池(main、MCP 管理端都要接):防锁死的事务、管理记录要用。
func (a *Admin) SetPool(pool *pgxpool.Pool) *Admin { a.pool = pool; return a }

// SetContentIndex 由 main 按 GOPAN_CONTENT_INDEX 注入。
func (a *Admin) SetContentIndex(v bool) { a.contentIndex = v }

// Require 调用者必须是没被停用的管理员(给别的服务的管理端接口用)。
func (a *Admin) Require(ctx context.Context, callerID uuid.UUID) error {
	return a.require(ctx, callerID)
}

func (a *Admin) require(ctx context.Context, callerID uuid.UUID) error {
	u, err := a.q.GetUserByID(ctx, callerID)
	if err != nil || !u.IsAdmin || u.DisabledAt.Valid {
		return ErrForbidden
	}
	return nil
}

func (a *Admin) ListUsers(ctx context.Context, callerID uuid.UUID) ([]store.User, error) {
	if err := a.require(ctx, callerID); err != nil {
		return nil, err
	}
	return a.q.AdminListUsers(ctx)
}

// CreateUser 管理员建号,不受注册开关限制。quota 为 nil 时用实例默认配额。
func (a *Admin) CreateUser(ctx context.Context, callerID uuid.UUID, username, password string, quota *int64) (store.User, error) {
	if err := a.require(ctx, callerID); err != nil {
		return store.User{}, err
	}
	username = strings.TrimSpace(username)
	if len(username) < 2 || len(username) > 32 {
		return store.User{}, errf("INVALID_INPUT", "用户名长度需在 2~32 之间")
	}
	if len(password) < 8 || len(password) > 72 {
		return store.User{}, errf("INVALID_INPUT", "密码长度需在 8~72 之间")
	}
	q := a.defaultQuota
	if quota != nil {
		if *quota < 0 {
			return store.User{}, errf("INVALID_INPUT", "配额不能为负")
		}
		q = *quota
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return store.User{}, err
	}
	u, err := a.q.CreateUser(ctx, store.CreateUserParams{
		ID: uuid.Must(uuid.NewV7()), Username: username,
		PasswordHash: string(hash), QuotaBytes: q,
	})
	if err != nil {
		if isUniqueViolation(err) {
			return store.User{}, errf("USERNAME_TAKEN", "用户名已被占用")
		}
		return store.User{}, err
	}
	a.auditAfter(ctx, AuditEvent{Actor: &callerID, Action: AuditUserCreate, TargetID: &u.ID,
		Changes: map[string]AuditChange{"quotaBytes": {From: nil, To: q}, "password": {}},
		Summary: "建了账号「" + u.Username + "」,配额 " + quotaText(q)})
	return u, nil
}

func (a *Admin) SetQuota(ctx context.Context, callerID, target uuid.UUID, quota int64) (store.User, error) {
	if err := a.require(ctx, callerID); err != nil {
		return store.User{}, err
	}
	if quota < 0 {
		return store.User{}, errf("INVALID_INPUT", "配额不能为负")
	}
	before, err := a.q.GetUserByID(ctx, target)
	if err != nil {
		return store.User{}, ErrNotFound
	}
	u, err := a.q.AdminSetUserQuota(ctx, store.AdminSetUserQuotaParams{ID: target, QuotaBytes: quota})
	if err != nil {
		return store.User{}, ErrNotFound
	}
	if before.QuotaBytes != quota {
		a.auditAfter(ctx, AuditEvent{Actor: &callerID, Action: AuditUserQuota, TargetID: &target,
			Changes: map[string]AuditChange{"quotaBytes": {From: before.QuotaBytes, To: quota}},
			Summary: "把「" + u.Username + "」的配额从 " + quotaText(before.QuotaBytes) + " 改成 " + quotaText(quota)})
	}
	return u, nil
}

// SetDisabled 禁用即吊销全部会话;分享连带失效在 share 校验层按 disabled_at 判断。
// 不允许禁用自己:单管理员实例一旦自锁,只剩上服务器改库一条路。和授予 / 撤销管理员排着来(doc/52):
// 两个管理员同时互相停用,后一个在锁里发现自己已经被停用,FORBIDDEN;停用后站点至少还有一个可用的管理员。
func (a *Admin) SetDisabled(ctx context.Context, callerID, target uuid.UUID, disabled bool) (store.User, error) {
	if err := a.require(ctx, callerID); err != nil {
		return store.User{}, err
	}
	if disabled && callerID == target {
		return store.User{}, errf("INVALID_INPUT", "不能禁用自己")
	}
	var u store.User
	if a.pool == nil { // 没接连接池(老的测试装配):不加锁、不记
		var err error
		if u, err = a.q.AdminSetUserDisabled(ctx, store.AdminSetUserDisabledParams{ID: target, Disabled: disabled}); err != nil {
			return store.User{}, ErrNotFound
		}
	} else if err := a.inTx(ctx, func(tx pgx.Tx) error {
		if err := requireTx(ctx, tx, callerID); err != nil {
			return err
		}
		qtx := a.q.WithTx(tx)
		before, err := qtx.GetUserByID(ctx, target)
		if err != nil {
			return ErrNotFound
		}
		if before.DisabledAt.Valid == disabled {
			u = before
			return nil
		}
		if disabled && before.IsAdmin {
			if n, err := activeAdminsExcept(ctx, tx, target); err != nil {
				return err
			} else if n == 0 {
				return errLastAdmin
			}
		}
		if u, err = qtx.AdminSetUserDisabled(ctx, store.AdminSetUserDisabledParams{ID: target, Disabled: disabled}); err != nil {
			return ErrNotFound
		}
		action, summary := AuditUserEnable, "启用了「"+u.Username+"」"
		if disabled {
			action, summary = AuditUserDisable, "停用了「"+u.Username+"」(全部登录设备下线)"
		}
		return a.audit(ctx, tx, AuditEvent{Actor: &callerID, Action: action, TargetID: &target,
			Changes: map[string]AuditChange{"disabled": {From: before.DisabledAt.Valid, To: disabled}}, Summary: summary})
	}); err != nil {
		return store.User{}, err
	}
	if disabled {
		if err := a.q.RevokeAllUserFamilies(ctx, target); err != nil {
			return store.User{}, err
		}
		// 设备列表也要标失效,否则界面上还显示着"在线"。
		if err := a.q.RevokeAllSessions(ctx, target); err != nil {
			return store.User{}, err
		}
	}
	return u, nil
}

// ResetPassword 生成随机新密码,明文仅此一次返回;吊销该用户全部会话。
func (a *Admin) ResetPassword(ctx context.Context, callerID, target uuid.UUID) (string, error) {
	if err := a.require(ctx, callerID); err != nil {
		return "", err
	}
	tu, err := a.q.GetUserByID(ctx, target)
	if err != nil {
		return "", ErrNotFound
	}
	raw := make([]byte, 12)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	plain := base64.RawURLEncoding.EncodeToString(raw) // 16 字符
	hash, err := bcrypt.GenerateFromPassword([]byte(plain), 12)
	if err != nil {
		return "", err
	}
	if err := a.q.UpdateUserPassword(ctx, store.UpdateUserPasswordParams{ID: target, PasswordHash: string(hash)}); err != nil {
		return "", err
	}
	if err := a.q.RevokeAllUserFamilies(ctx, target); err != nil {
		return "", err
	}
	if err := a.q.RevokeAllSessions(ctx, target); err != nil {
		return "", err
	}
	a.auditAfter(ctx, AuditEvent{Actor: &callerID, Action: AuditUserPasswordReset, TargetID: &target,
		Changes: map[string]AuditChange{"password": {}}, Summary: "重置了「" + tu.Username + "」的密码(全部登录设备下线)"})
	return plain, nil
}

type OverviewView struct {
	UserCount      int64
	TotalUsedBytes int64
	BlobCount      int64
	BlobBytes      int64
	TaskCounts     []store.CountTasksByStatusRow
	ContentIndex   ContentIndexView
}

type ContentIndexView struct {
	Enabled                                     bool
	Done, Empty, Truncated, Unsupported, Failed int64
	Pending                                     int64
	TextBytes                                   int64
}

func (a *Admin) Overview(ctx context.Context, callerID uuid.UUID) (*OverviewView, error) {
	if err := a.require(ctx, callerID); err != nil {
		return nil, err
	}
	us, err := a.q.AdminOverviewUsers(ctx)
	if err != nil {
		return nil, err
	}
	bs, err := a.q.AdminOverviewBlobs(ctx)
	if err != nil {
		return nil, err
	}
	ts, err := a.q.CountTasksByStatus(ctx)
	if err != nil {
		return nil, err
	}
	ci, err := a.contentIndexStats(ctx)
	if err != nil {
		return nil, err
	}
	return &OverviewView{
		UserCount: us.UserCount, TotalUsedBytes: us.TotalUsed,
		BlobCount: bs.BlobCount, BlobBytes: bs.BlobBytes,
		TaskCounts: ts, ContentIndex: ci,
	}, nil
}

func (a *Admin) contentIndexStats(ctx context.Context) (ContentIndexView, error) {
	v := ContentIndexView{Enabled: a.contentIndex}
	rows, err := a.q.ContentIndexStats(ctx)
	if err != nil {
		return v, err
	}
	for _, r := range rows {
		v.TextBytes += r.Bytes
		switch r.Status {
		case "done":
			v.Done = r.Count
		case "empty":
			v.Empty = r.Count
		case "truncated":
			v.Truncated = r.Count
		case "unsupported":
			v.Unsupported = r.Count
		case "failed":
			v.Failed = r.Count
		}
	}
	v.Pending, err = a.q.CountBlobsNeedingText(ctx, fulltext.Version)
	return v, err
}

// RetryFailedTasks 失败任务清零重排。worker 有 30 秒兜底轮询,无需显式唤醒。
func (a *Admin) RetryFailedTasks(ctx context.Context, callerID uuid.UUID) (int64, error) {
	if err := a.require(ctx, callerID); err != nil {
		return 0, err
	}
	n, err := a.q.RetryFailedTasks(ctx)
	if err != nil || n == 0 {
		return n, err
	}
	a.auditAfter(ctx, AuditEvent{Actor: &callerID, Action: AuditTasksRetry, TargetKind: "tasks", TargetName: "后台任务",
		Changes: map[string]AuditChange{"count": {From: nil, To: n}}, Summary: fmt.Sprintf("重排了 %d 个失败的后台任务", n)})
	return n, nil
}
