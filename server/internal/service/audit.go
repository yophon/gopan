package service

// 管理记录(doc/52):管理员做的事(建号、停用、配额、重置密码、授予 / 撤销管理员、能力、吊销设备、站点设置、
// 模型服务、识字设置、外链、任务)和本人的账号操作(改密码、吊销设备、能力开关)。
//
// 只记「谁、对谁、什么时候、改了什么」:字段的前后值;密码、key、token 一律只写「已更改」;IP 存之前就打码。
// 管理员看全部;本人只看以自己为目标的,别人(管理员)的 IP 不给。

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/store"
)

const (
	AuditUserCreate        = "USER_CREATE"
	AuditUserDisable       = "USER_DISABLE"
	AuditUserEnable        = "USER_ENABLE"
	AuditUserQuota         = "USER_QUOTA"
	AuditUserPasswordReset = "USER_PASSWORD_RESET"
	AuditAdminGrant        = "ADMIN_GRANT"
	AuditAdminRevoke       = "ADMIN_REVOKE"
	AuditCapabilitySet     = "CAPABILITY_SET"
	AuditSessionRevoke     = "SESSION_REVOKE"
	AuditSessionRevokeAll  = "SESSION_REVOKE_ALL"
	AuditSiteSettings      = "SITE_SETTINGS"
	AuditAIProvider        = "AI_PROVIDER"
	AuditAISiteSettings    = "AI_SITE_SETTINGS"
	AuditLinkAdmin         = "LINK_ADMIN"
	AuditTasksRetry        = "TASKS_RETRY"
	AuditSelfCapability    = "SELF_CAPABILITY"
	AuditSelfPassword      = "SELF_PASSWORD_CHANGE"
	AuditSelfSessionRevoke = "SELF_SESSION_REVOKE"
)

var auditActions = map[string]bool{
	AuditUserCreate: true, AuditUserDisable: true, AuditUserEnable: true, AuditUserQuota: true, AuditUserPasswordReset: true,
	AuditAdminGrant: true, AuditAdminRevoke: true, AuditCapabilitySet: true, AuditSessionRevoke: true, AuditSessionRevokeAll: true,
	AuditSiteSettings: true, AuditAIProvider: true, AuditAISiteSettings: true, AuditLinkAdmin: true, AuditTasksRetry: true,
	AuditSelfCapability: true, AuditSelfPassword: true, AuditSelfSessionRevoke: true,
}

// ---- 来源 ----

type auditViaKey struct{}

// WithAuditVia 标记这次请求从哪来:mcp / cli / system;不标时有客户端信息(GraphQL)算 web,否则 system。
func WithAuditVia(ctx context.Context, via string) context.Context {
	return context.WithValue(ctx, auditViaKey{}, via)
}

func auditOrigin(ctx context.Context) (string, string) {
	m := ClientMetaFrom(ctx)
	via, _ := ctx.Value(auditViaKey{}).(string)
	switch {
	case via == "mcp" || via == "cli" || via == "system" || via == "web":
	case m.IP != "":
		via = "web"
	default:
		via = "system"
	}
	return via, MaskIP(m.IP)
}

// MaskIP 末段打码:1.2.3.x、2001:db8:1::x;认不出的不留
func MaskIP(ip string) string {
	p := net.ParseIP(strings.TrimSpace(ip))
	if p == nil {
		return ""
	}
	if v4 := p.To4(); v4 != nil {
		return strconv.Itoa(int(v4[0])) + "." + strconv.Itoa(int(v4[1])) + "." + strconv.Itoa(int(v4[2])) + ".x"
	}
	parts := strings.Split(p.String(), ":")
	keep := []string{}
	for _, s := range parts {
		if s == "" || len(keep) == 3 {
			break
		}
		keep = append(keep, s)
	}
	return strings.Join(keep, ":") + "::x"
}

// ---- 写 ----

type AuditChange struct {
	From any `json:"from"`
	To   any `json:"to"`
}

type AuditEvent struct {
	Actor      *uuid.UUID
	Action     string
	TargetKind string // user(默认)/ site / ai_provider / link / tasks
	TargetID   *uuid.UUID
	// 空:目标是账号时用它现在的用户名
	TargetName string
	Changes    map[string]AuditChange
	Summary    string
}

var sensitiveAuditKeys = []string{"password", "key", "token", "secret"}

// sanitizeChanges 密码、key、token 这类只留「已更改」
func sanitizeChanges(in map[string]AuditChange) map[string]AuditChange {
	out := make(map[string]AuditChange, len(in))
	for k, v := range in {
		lk := strings.ToLower(k)
		for _, s := range sensitiveAuditKeys {
			if strings.Contains(lk, s) {
				v = AuditChange{From: nil, To: "已更改"}
				break
			}
		}
		out[k] = v
	}
	return out
}

func recordAudit(ctx context.Context, db store.DBTX, e AuditEvent) error {
	if !auditActions[e.Action] {
		return errf("INTERNAL", "不认识的管理记录 %q", e.Action)
	}
	if e.TargetKind == "" {
		e.TargetKind = "user"
	}
	changes, err := json.Marshal(sanitizeChanges(e.Changes))
	if err != nil {
		return err
	}
	via, ip := auditOrigin(ctx)
	_, err = db.Exec(ctx, `INSERT INTO account_audit (actor_id, actor_name, via, action, target_kind, target_id, target_name, changes, summary, ip)
		VALUES ($1, COALESCE((SELECT username FROM users WHERE id = $1), ''), $2, $3, $4, $5,
			COALESCE(NULLIF($6::text, ''), CASE WHEN $4 = 'user' THEN (SELECT username FROM users WHERE id = $5) END, ''),
			$7, $8, $9)`,
		e.Actor, via, e.Action, e.TargetKind, e.TargetID, e.TargetName, changes, e.Summary, ip)
	return err
}

type Audit struct {
	pool *pgxpool.Pool
}

func NewAudit(pool *pgxpool.Pool) *Audit { return &Audit{pool: pool} }

// Record 记一条(别的服务里的管理操作做成之后调;记失败不回滚已经做成的事,由调用方决定怎么处理错误)
func (a *Audit) Record(ctx context.Context, e AuditEvent) error { return recordAudit(ctx, a.pool, e) }

// ---- 读 ----

type AuditEntry struct {
	ID         int64
	At         time.Time
	ActorID    *uuid.UUID
	ActorName  string
	Via        string
	Action     string
	TargetKind string
	TargetID   *uuid.UUID
	TargetName string
	Changes    string
	Summary    string
	IP         string
}

type AuditFilter struct {
	ActorID  *uuid.UUID
	TargetID *uuid.UUID
	Actions  []string
	After    *time.Time
	Before   *time.Time
	Q        string
}

func auditCursor(c *string) *int64 {
	if c == nil || *c == "" {
		return nil
	}
	s, ok := strings.CutPrefix(decodeB64(*c), "audit:")
	if !ok {
		return nil
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n <= 0 {
		return nil
	}
	return &n
}

func listAudit(ctx context.Context, db store.DBTX, f AuditFilter, cursor *string, limit int) ([]AuditEntry, *string, error) {
	limit = clampLimit(limit, 50, 200)
	for _, a := range f.Actions {
		if !auditActions[a] {
			return nil, nil, errf("INVALID_INPUT", "不认识的动作 %q", a)
		}
	}
	var actions []string
	if len(f.Actions) > 0 {
		actions = f.Actions
	}
	q := strings.TrimSpace(f.Q)
	rows, err := db.Query(ctx, `SELECT id, at, actor_id, actor_name, via, action, target_kind, target_id, target_name, changes::text, summary, ip
		FROM account_audit
		WHERE ($1::uuid IS NULL OR actor_id = $1)
		  AND ($2::uuid IS NULL OR target_id = $2)
		  AND ($3::text[] IS NULL OR action = ANY($3))
		  AND ($4::timestamptz IS NULL OR at >= $4)
		  AND ($5::timestamptz IS NULL OR at < $5)
		  AND ($6::text = '' OR actor_name ILIKE '%' || $6 || '%' OR target_name ILIKE '%' || $6 || '%')
		  AND ($7::bigint IS NULL OR id < $7)
		ORDER BY id DESC LIMIT $8`,
		f.ActorID, f.TargetID, actions, optTime(f.After), optTime(f.Before), escapeLike(q), auditCursor(cursor), limit)
	if err != nil {
		return nil, nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (AuditEntry, error) {
		var e AuditEntry
		var at pgtype.Timestamptz
		err := r.Scan(&e.ID, &at, &e.ActorID, &e.ActorName, &e.Via, &e.Action, &e.TargetKind, &e.TargetID, &e.TargetName, &e.Changes, &e.Summary, &e.IP)
		e.At = at.Time
		return e, err
	})
	if err != nil {
		return nil, nil, err
	}
	var next *string
	if len(out) == limit {
		s := encodeB64("audit:" + strconv.FormatInt(out[len(out)-1].ID, 10))
		next = &s
	}
	return out, next, nil
}

// Mine 和自己账号有关的记录(管理员对我做的、我自己的账号操作);别人的 IP 不给。
func (a *Audit) Mine(ctx context.Context, user uuid.UUID, cursor *string, limit int) ([]AuditEntry, *string, error) {
	items, next, err := listAudit(ctx, a.pool, AuditFilter{TargetID: &user}, cursor, limit)
	for i := range items {
		if items[i].ActorID == nil || *items[i].ActorID != user {
			items[i].IP = ""
		}
	}
	return items, next, err
}

var errNoAdminPool = errors.New("admin: pool not set")
