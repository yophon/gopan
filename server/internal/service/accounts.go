package service

// 账号管理(doc/52):用户筛选与详情、授予 / 撤销管理员(防锁死)、分账号能力、站点总开关、用量。
// 管理员看得到账号的资料、用量、能力、登录设备和管理记录,看不到账号里的文件、描述、对话。

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/yophon/gopan/server/internal/store"
)

// 授予 / 撤销管理员、停用账号排着来:两个管理员同时互相撤销 / 停用也不会把站点弄得一个可用的管理员都没有
const adminRolesLock = "gopan-admin-roles"

var (
	errCannotRevokeSelf = &Error{Code: "CANNOT_REVOKE_SELF", Message: "不能撤销自己的管理员,请另一位管理员来做"}
	errLastAdmin        = &Error{Code: "LAST_ADMIN", Message: "这是最后一个可用的管理员,先把别的账号设成管理员"}
	errUserDisabled     = &Error{Code: "USER_DISABLED", Message: "账号已停用,先启用再授予管理员"}
)

// requireTx 在事务里(拿着锁)再确认一次调用者还是没停用的管理员
func requireTx(ctx context.Context, db store.DBTX, caller uuid.UUID) error {
	var ok bool
	err := db.QueryRow(ctx, `SELECT is_admin AND disabled_at IS NULL FROM users WHERE id = $1`, caller).Scan(&ok)
	if err != nil || !ok {
		return ErrForbidden
	}
	return nil
}

func (a *Admin) inTx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	if a.pool == nil {
		return errNoAdminPool
	}
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, adminRolesLock); err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (a *Admin) audit(ctx context.Context, db store.DBTX, e AuditEvent) error {
	if db == nil {
		if a.pool == nil {
			return nil // 没接连接池(老的测试装配):不记
		}
		db = a.pool
	}
	return recordAudit(ctx, db, e)
}

// auditAfter 操作已经做成以后补记:记不进去只打日志(不能让做成的事看起来失败了,客户端一重试就重复建号)
func (a *Admin) auditAfter(ctx context.Context, e AuditEvent) {
	if err := a.audit(ctx, nil, e); err != nil {
		slog.Warn("audit: record", "action", e.Action, "err", err)
	}
}

// activeAdminsExcept 除了 except 以外还有几个没停用的管理员
func activeAdminsExcept(ctx context.Context, db store.DBTX, except uuid.UUID) (int, error) {
	var n int
	err := db.QueryRow(ctx, `SELECT count(*) FROM users WHERE is_admin AND disabled_at IS NULL AND id <> $1`, except).Scan(&n)
	return n, err
}

// ---- 用户列表与详情 ----

type AdminUserView struct {
	ID             uuid.UUID
	Username       string
	IsAdmin        bool
	Disabled       bool
	QuotaBytes     int64
	UsedBytes      int64
	CreatedAt      time.Time
	LastSeenAt     *time.Time
	FileCount      int64
	ActiveSessions int64
	AITokensToday  int64
}

type AdminUserFilter struct {
	Q string
	// "" / ADMIN / USER
	Role string
	// "" / ACTIVE / DISABLED
	Status string
	// CREATED(默认)/ USERNAME / USED / LAST_SEEN / AI_TOKENS
	Order string
}

const adminUserCols = `u.id, u.username, u.is_admin, u.disabled_at IS NOT NULL AS disabled, u.quota_bytes, u.used_bytes, u.created_at,
	(SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at,
	(SELECT count(*) FROM nodes n WHERE n.owner_id = u.id AND n.kind = 'file' AND n.deleted_at IS NULL) AS file_count,
	(SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL
		AND EXISTS (SELECT 1 FROM refresh_tokens r WHERE r.family_id = s.family_id AND r.revoked_at IS NULL AND r.expires_at > now())) AS active_sessions,
	COALESCE((SELECT sum(a.input_tokens + a.output_tokens) FROM ai_usage a JOIN ai_providers p ON p.id = a.provider_id AND p.owner_id IS NULL
		WHERE a.user_id = u.id AND a.day = current_date AND a.purpose = 'chat'), 0)::bigint AS ai_today`

func scanAdminUser(r pgx.CollectableRow) (AdminUserView, error) {
	var v AdminUserView
	var created, seen pgtype.Timestamptz
	err := r.Scan(&v.ID, &v.Username, &v.IsAdmin, &v.Disabled, &v.QuotaBytes, &v.UsedBytes, &created, &seen,
		&v.FileCount, &v.ActiveSessions, &v.AITokensToday)
	v.CreatedAt = created.Time
	if seen.Valid {
		t := seen.Time
		v.LastSeenAt = &t
	}
	return v, err
}

func (a *Admin) db() store.DBTX {
	if a.pool == nil {
		return nil
	}
	return a.pool
}

// UserViews 按 id 取几个账号(给返回 AdminUser 的地方补上统计);顺序同 ids,不存在的跳过
func (a *Admin) UserViews(ctx context.Context, ids []uuid.UUID) ([]AdminUserView, error) {
	if a.pool == nil {
		return nil, errNoAdminPool
	}
	rows, err := a.pool.Query(ctx, `SELECT `+adminUserCols+` FROM users u WHERE u.id = ANY($1)`, ids)
	if err != nil {
		return nil, err
	}
	got, err := pgx.CollectRows(rows, scanAdminUser)
	if err != nil {
		return nil, err
	}
	by := map[uuid.UUID]AdminUserView{}
	for _, v := range got {
		by[v.ID] = v
	}
	out := make([]AdminUserView, 0, len(ids))
	for _, id := range ids {
		if v, ok := by[id]; ok {
			out = append(out, v)
		}
	}
	return out, nil
}

func (a *Admin) userView(ctx context.Context, id uuid.UUID) (AdminUserView, error) {
	vs, err := a.UserViews(ctx, []uuid.UUID{id})
	if err != nil {
		return AdminUserView{}, err
	}
	if len(vs) == 0 {
		return AdminUserView{}, ErrNotFound
	}
	return vs[0], nil
}

// UserList 筛选、排序、翻页(偏移;账号不会多到需要键集)
func (a *Admin) UserList(ctx context.Context, caller uuid.UUID, f AdminUserFilter, cursor *string, limit int) ([]AdminUserView, int64, *string, error) {
	if err := a.require(ctx, caller); err != nil {
		return nil, 0, nil, err
	}
	if a.pool == nil {
		return nil, 0, nil, errNoAdminPool
	}
	limit = clampLimit(limit, 50, 200)
	order := map[string]string{
		"": "created_at DESC, id", "CREATED": "created_at DESC, id",
		"USERNAME":  "lower(username), id",
		"USED":      "used_bytes DESC, id",
		"LAST_SEEN": "last_seen_at DESC NULLS LAST, id",
		"AI_TOKENS": "ai_today DESC, id",
	}[f.Order]
	if order == "" {
		return nil, 0, nil, errf("INVALID_INPUT", "不认识的排序 %q", f.Order)
	}
	var role, disabled *bool
	switch f.Role {
	case "":
	case "ADMIN", "USER":
		v := f.Role == "ADMIN"
		role = &v
	default:
		return nil, 0, nil, errf("INVALID_INPUT", "不认识的角色 %q", f.Role)
	}
	switch f.Status {
	case "":
	case "ACTIVE", "DISABLED":
		v := f.Status == "DISABLED"
		disabled = &v
	default:
		return nil, 0, nil, errf("INVALID_INPUT", "不认识的状态 %q", f.Status)
	}
	off := 0
	if c := decodeCursor(cursor, "ADMIN_USERS", false); c != nil && c.Off > 0 {
		off = c.Off
	}
	where := `($1::text = '' OR u.username ILIKE '%' || $1 || '%')
		AND ($2::bool IS NULL OR u.is_admin = $2)
		AND ($3::bool IS NULL OR (u.disabled_at IS NOT NULL) = $3)`
	q := escapeLike(strings.TrimSpace(f.Q))
	rows, err := a.pool.Query(ctx, `SELECT * FROM (SELECT `+adminUserCols+` FROM users u WHERE `+where+`) t
		ORDER BY `+order+` LIMIT $4 OFFSET $5`, q, role, disabled, limit, off)
	if err != nil {
		return nil, 0, nil, err
	}
	items, err := pgx.CollectRows(rows, scanAdminUser)
	if err != nil {
		return nil, 0, nil, err
	}
	var total int64
	if err := a.pool.QueryRow(ctx, `SELECT count(*) FROM users u WHERE `+where, q, role, disabled).Scan(&total); err != nil {
		return nil, 0, nil, err
	}
	var next *string
	if n := off + len(items); len(items) == limit && int64(n) < total {
		next = encodeCursor(cursorPayload{O: "ADMIN_USERS", Off: n})
	}
	return items, total, next, nil
}

type AdminUserDetailView struct {
	User         AdminUserView
	Usage        AccountUsageView
	Capabilities []CapabilityState
	Sessions     []AuthSession
	RecentAudit  []AuditEntry
	// 撤销管理员做不了的原因;能撤或本来不是管理员为 nil
	RevokeAdminBlocked *string
}

func (a *Admin) UserDetail(ctx context.Context, caller, target uuid.UUID) (*AdminUserDetailView, error) {
	if err := a.require(ctx, caller); err != nil {
		return nil, err
	}
	u, err := a.userView(ctx, target)
	if err != nil {
		return nil, err
	}
	out := &AdminUserDetailView{User: u}
	if out.Usage, err = accountUsage(ctx, a.pool, target, 30, true); err != nil {
		return nil, err
	}
	if out.Capabilities, err = NewPolicy(a.pool).States(ctx, target); err != nil {
		return nil, err
	}
	rows, err := a.q.ListSessions(ctx, target)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		s := AuthSession{FamilyID: r.FamilyID, UserAgent: r.UserAgent, IP: r.Ip,
			CreatedAt: r.CreatedAt.Time, LastSeenAt: r.LastSeenAt.Time, Active: r.Active}
		if r.RevokedAt.Valid {
			t := r.RevokedAt.Time
			s.RevokedAt = &t
		}
		out.Sessions = append(out.Sessions, s)
	}
	if out.RecentAudit, _, err = listAudit(ctx, a.pool, AuditFilter{TargetID: &target}, nil, 20); err != nil {
		return nil, err
	}
	if u.IsAdmin {
		var reason string
		switch n, err := activeAdminsExcept(ctx, a.pool, target); {
		case err != nil:
			return nil, err
		case target == caller:
			reason = errCannotRevokeSelf.Message
		case n == 0:
			reason = errLastAdmin.Message
		}
		if reason != "" {
			out.RevokeAdminBlocked = &reason
		}
	}
	return out, nil
}

// ---- 授予 / 撤销管理员、停用 ----

// SetAdmin 授予 / 撤销管理员。不能撤自己;不能让站点没有可用的管理员;停用的账号不能授予。没变化不记。
func (a *Admin) SetAdmin(ctx context.Context, caller, target uuid.UUID, admin bool) (AdminUserView, error) {
	if err := a.require(ctx, caller); err != nil {
		return AdminUserView{}, err
	}
	err := a.inTx(ctx, func(tx pgx.Tx) error {
		if err := requireTx(ctx, tx, caller); err != nil {
			return err
		}
		var isAdmin, disabled bool
		var name string
		err := tx.QueryRow(ctx, `SELECT is_admin, disabled_at IS NOT NULL, username FROM users WHERE id = $1 FOR UPDATE`, target).
			Scan(&isAdmin, &disabled, &name)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if isAdmin == admin {
			return nil
		}
		action, summary := AuditAdminGrant, "授予「"+name+"」管理员"
		if admin {
			if disabled {
				return errUserDisabled
			}
		} else {
			if target == caller {
				return errCannotRevokeSelf
			}
			if n, err := activeAdminsExcept(ctx, tx, target); err != nil {
				return err
			} else if n == 0 {
				return errLastAdmin
			}
			action, summary = AuditAdminRevoke, "撤销「"+name+"」的管理员"
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET is_admin = $2 WHERE id = $1`, target, admin); err != nil {
			return err
		}
		return a.audit(ctx, tx, AuditEvent{Actor: &caller, Action: action, TargetID: &target,
			Changes: map[string]AuditChange{"isAdmin": {From: isAdmin, To: admin}}, Summary: summary})
	})
	if err != nil {
		return AdminUserView{}, err
	}
	return a.userView(ctx, target)
}

// ---- 能力 ----

// SetCapability 管理员允许 / 不允许一个账号用某种能力
func (a *Admin) SetCapability(ctx context.Context, caller, target uuid.UUID, c Capability, allowed bool) (CapabilityState, error) {
	if err := a.require(ctx, caller); err != nil {
		return CapabilityState{}, err
	}
	if !ValidCapability(c) {
		return CapabilityState{}, errf("INVALID_INPUT", "不认识的能力 %q", c)
	}
	p := NewPolicy(a.pool)
	err := a.inTx(ctx, func(tx pgx.Tx) error {
		before, err := p.StateTx(ctx, tx, target, c)
		if err != nil {
			return err
		}
		if before.AccountAllowed == allowed {
			return nil
		}
		if _, err := tx.Exec(ctx, `INSERT INTO user_capabilities (user_id, capability, admin_allowed) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, capability) DO UPDATE SET admin_allowed = EXCLUDED.admin_allowed, updated_at = now()`,
			target, string(c), allowed); err != nil {
			return err
		}
		verb := "允许"
		if !allowed {
			verb = "不允许"
		}
		return a.audit(ctx, tx, AuditEvent{Actor: &caller, Action: AuditCapabilitySet, TargetID: &target,
			Changes: map[string]AuditChange{"capability": {To: before.Label}, "allowed": {From: before.AccountAllowed, To: allowed}},
			Summary: verb + "这个账号用「" + before.Label + "」"})
	})
	if err != nil {
		return CapabilityState{}, err
	}
	return p.State(ctx, target, c)
}

// SetSelfCapability 本人的开关(目前只有自动改名)
func (p *Policy) SetSelfCapability(ctx context.Context, user uuid.UUID, c Capability, enabled bool) (CapabilityState, error) {
	if !ValidCapability(c) || !capabilityNeedsSelf[c] {
		return CapabilityState{}, errf("INVALID_INPUT", "「%s」不需要自己打开", capabilityLabels[c])
	}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return CapabilityState{}, err
	}
	defer tx.Rollback(ctx)
	before, err := p.StateTx(ctx, tx, user, c)
	if err != nil {
		return CapabilityState{}, err
	}
	if *before.SelfEnabled != enabled {
		if _, err := tx.Exec(ctx, `INSERT INTO user_capabilities (user_id, capability, self_enabled) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, capability) DO UPDATE SET self_enabled = EXCLUDED.self_enabled, updated_at = now()`,
			user, string(c), enabled); err != nil {
			return CapabilityState{}, err
		}
		verb := "打开"
		if !enabled {
			verb = "关掉"
		}
		if err := recordAudit(ctx, tx, AuditEvent{Actor: &user, Action: AuditSelfCapability, TargetID: &user,
			Changes: map[string]AuditChange{"capability": {To: before.Label}, "self_enabled": {From: *before.SelfEnabled, To: enabled}},
			Summary: verb + "了自己的「" + before.Label + "」"}); err != nil {
			return CapabilityState{}, err
		}
	}
	st, err := p.StateTx(ctx, tx, user, c)
	if err != nil {
		return CapabilityState{}, err
	}
	return st, tx.Commit(ctx)
}

// ---- 站点总开关 ----

func (a *Admin) SiteSettings(ctx context.Context, caller uuid.UUID) (SiteSettings, error) {
	if err := a.require(ctx, caller); err != nil {
		return SiteSettings{}, err
	}
	if a.pool == nil {
		return SiteSettings{}, errNoAdminPool
	}
	return NewPolicy(a.pool).Site(ctx)
}

func onOff(b bool) string {
	if b {
		return "开"
	}
	return "关"
}

// SetSiteSettings nil 的项不动
func (a *Admin) SetSiteSettings(ctx context.Context, caller uuid.UUID, autoRename, aiDescribe *bool) (SiteSettings, error) {
	if err := a.require(ctx, caller); err != nil {
		return SiteSettings{}, err
	}
	var out SiteSettings
	err := a.inTx(ctx, func(tx pgx.Tx) error {
		p := NewPolicy(a.pool)
		before, err := p.site(ctx, tx)
		if err != nil {
			return err
		}
		out = before
		if autoRename != nil {
			out.AutoRename = *autoRename
		}
		if aiDescribe != nil {
			out.AIDescribe = *aiDescribe
		}
		if out == before {
			return nil
		}
		raw, _ := json.Marshal(out)
		if _, err := tx.Exec(ctx, `INSERT INTO instance_state (key, value, updated_at) VALUES ($1, $2, now())
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, sitePolicyKey, raw); err != nil {
			return err
		}
		changes := map[string]AuditChange{}
		var parts []string
		if out.AutoRename != before.AutoRename {
			changes["autoRename"] = AuditChange{From: before.AutoRename, To: out.AutoRename}
			parts = append(parts, "自动改名 "+onOff(before.AutoRename)+" → "+onOff(out.AutoRename))
		}
		if out.AIDescribe != before.AIDescribe {
			changes["aiDescribe"] = AuditChange{From: before.AIDescribe, To: out.AIDescribe}
			parts = append(parts, "AI 描述 "+onOff(before.AIDescribe)+" → "+onOff(out.AIDescribe))
		}
		return a.audit(ctx, tx, AuditEvent{Actor: &caller, Action: AuditSiteSettings, TargetKind: "site", TargetName: "站点设置",
			Changes: changes, Summary: "站点设置:" + strings.Join(parts, ";")})
	})
	return out, err
}

// AuditLog 管理员看全部管理记录
func (a *Admin) AuditLog(ctx context.Context, caller uuid.UUID, f AuditFilter, cursor *string, limit int) ([]AuditEntry, *string, error) {
	if err := a.require(ctx, caller); err != nil {
		return nil, nil, err
	}
	if a.pool == nil {
		return nil, nil, errNoAdminPool
	}
	return listAudit(ctx, a.pool, f, cursor, limit)
}

// ---- 用量 ----

type AIPurposeUsage struct {
	Purpose  string
	Requests int64
	Input    int64
	Output   int64
	Cost     map[string]float64
}

type AccountUsageView struct {
	QuotaBytes    int64
	UsedBytes     int64
	FileCount     int64
	FolderCount   int64
	TrashCount    int64
	TrashBytes    int64
	ShareCount    int64
	LinkCount     int64
	AIDays        int
	AIRequests    int64
	AIInput       int64
	AIOutput      int64
	AICost        map[string]float64
	AITokensToday int64
	AIByPurpose   []AIPurposeUsage
}

func clampDays(days int) int {
	if days < 1 {
		return 30
	}
	if days > 90 {
		return 90
	}
	return days
}

// aiUsageSummary 按用途汇总;user 为 nil = 全站;siteOnly 只算站点提供的模型服务
func aiUsageSummary(ctx context.Context, db store.DBTX, user *uuid.UUID, days int, siteOnly bool) ([]AIPurposeUsage, error) {
	rows, err := db.Query(ctx, `SELECT a.purpose, sum(a.requests)::bigint, sum(a.input_tokens)::bigint, sum(a.output_tokens)::bigint,
			COALESCE(a.currency, ''), COALESCE(sum(a.cost), 0)::float8
		FROM ai_usage a JOIN ai_providers p ON p.id = a.provider_id
		WHERE ($1::uuid IS NULL OR a.user_id = $1) AND a.day > current_date - $2::int
		  AND (NOT $3::bool OR p.owner_id IS NULL)
		GROUP BY a.purpose, a.currency ORDER BY a.purpose`, user, days, siteOnly)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	by := map[string]*AIPurposeUsage{}
	var order []string
	for rows.Next() {
		var purpose, cur string
		var req, in, out int64
		var cost float64
		if err := rows.Scan(&purpose, &req, &in, &out, &cur, &cost); err != nil {
			return nil, err
		}
		u := by[purpose]
		if u == nil {
			u = &AIPurposeUsage{Purpose: purpose, Cost: map[string]float64{}}
			by[purpose] = u
			order = append(order, purpose)
		}
		u.Requests += req
		u.Input += in
		u.Output += out
		if cur != "" && cost != 0 {
			u.Cost[cur] += cost
		}
	}
	out := make([]AIPurposeUsage, 0, len(order))
	for _, p := range order {
		out = append(out, *by[p])
	}
	return out, rows.Err()
}

func sumAI(v *AccountUsageView, by []AIPurposeUsage) {
	v.AICost = map[string]float64{}
	for _, u := range by {
		v.AIRequests += u.Requests
		v.AIInput += u.Input
		v.AIOutput += u.Output
		for c, x := range u.Cost {
			v.AICost[c] += x
		}
	}
	v.AIByPurpose = by
}

// accountUsage 一个账号的用量;siteOnly 时 AI 只算站点提供的模型服务(管理员看别人只能看这部分)
func accountUsage(ctx context.Context, db store.DBTX, user uuid.UUID, days int, siteOnly bool) (AccountUsageView, error) {
	v := AccountUsageView{AIDays: clampDays(days)}
	if db == nil {
		return v, errNoAdminPool
	}
	err := db.QueryRow(ctx, `SELECT u.quota_bytes, u.used_bytes,
			(SELECT count(*) FROM nodes n WHERE n.owner_id = u.id AND n.kind = 'file' AND n.deleted_at IS NULL),
			(SELECT count(*) FROM nodes n WHERE n.owner_id = u.id AND n.kind = 'folder' AND n.deleted_at IS NULL),
			(SELECT count(*) FROM nodes n WHERE n.owner_id = u.id AND n.kind = 'file' AND n.deleted_at IS NOT NULL),
			(SELECT COALESCE(sum(b.size), 0)::bigint FROM nodes n JOIN blobs b ON b.id = n.blob_id
				WHERE n.owner_id = u.id AND n.kind = 'file' AND n.deleted_at IS NOT NULL),
			(SELECT count(*) FROM shares s WHERE s.created_by = u.id AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > now())),
			(SELECT count(*) FROM links l WHERE l.owner_id = u.id AND l.revoked_at IS NULL)
		FROM users u WHERE u.id = $1`, user).Scan(&v.QuotaBytes, &v.UsedBytes, &v.FileCount, &v.FolderCount,
		&v.TrashCount, &v.TrashBytes, &v.ShareCount, &v.LinkCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, ErrNotFound
	}
	if err != nil {
		return v, err
	}
	by, err := aiUsageSummary(ctx, db, &user, v.AIDays, siteOnly)
	if err != nil {
		return v, err
	}
	sumAI(&v, by)
	err = db.QueryRow(ctx, `SELECT COALESCE(sum(a.input_tokens + a.output_tokens), 0)::bigint
		FROM ai_usage a JOIN ai_providers p ON p.id = a.provider_id
		WHERE a.user_id = $1 AND a.day = current_date AND (NOT $2::bool OR p.owner_id IS NULL)`, user, siteOnly).Scan(&v.AITokensToday)
	return v, err
}

// MyUsage 本人看自己的(AI 含自己加的服务)
func (p *Policy) MyUsage(ctx context.Context, user uuid.UUID, days int) (AccountUsageView, error) {
	return accountUsage(ctx, p.pool, user, days, false)
}

type UserAIUsage struct {
	User     AdminUserView
	Requests int64
	Input    int64
	Output   int64
	Cost     map[string]float64
}

type SiteUsageView struct {
	UserCount, DisabledCount, AdminCount int64
	QuotaBytes, UsedBytes, BlobBytes     int64
	FileCount, FolderCount               int64
	AIDays                               int
	AIRequests, AIInput, AIOutput        int64
	AICost                               map[string]float64
	AIByPurpose                          []AIPurposeUsage
	TopStorage                           []AdminUserView
	TopAI                                []UserAIUsage
}

// SiteUsage 站点用量;AI 只含站点提供的模型服务
func (a *Admin) SiteUsage(ctx context.Context, caller uuid.UUID, days int) (*SiteUsageView, error) {
	if err := a.require(ctx, caller); err != nil {
		return nil, err
	}
	if a.pool == nil {
		return nil, errNoAdminPool
	}
	v := &SiteUsageView{AIDays: clampDays(days)}
	err := a.pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE disabled_at IS NOT NULL),
			count(*) FILTER (WHERE is_admin AND disabled_at IS NULL),
			COALESCE(sum(quota_bytes), 0)::bigint, COALESCE(sum(used_bytes), 0)::bigint,
			(SELECT COALESCE(sum(size), 0)::bigint FROM blobs),
			(SELECT count(*) FROM nodes WHERE kind = 'file' AND deleted_at IS NULL),
			(SELECT count(*) FROM nodes WHERE kind = 'folder' AND deleted_at IS NULL)
		FROM users`).Scan(&v.UserCount, &v.DisabledCount, &v.AdminCount, &v.QuotaBytes, &v.UsedBytes, &v.BlobBytes, &v.FileCount, &v.FolderCount)
	if err != nil {
		return nil, err
	}
	by, err := aiUsageSummary(ctx, a.pool, nil, v.AIDays, true)
	if err != nil {
		return nil, err
	}
	var acc AccountUsageView
	sumAI(&acc, by)
	v.AIRequests, v.AIInput, v.AIOutput, v.AICost, v.AIByPurpose = acc.AIRequests, acc.AIInput, acc.AIOutput, acc.AICost, acc.AIByPurpose

	var topIDs []uuid.UUID
	rows, err := a.pool.Query(ctx, `SELECT id FROM users ORDER BY used_bytes DESC, id LIMIT 10`)
	if err != nil {
		return nil, err
	}
	if topIDs, err = pgx.CollectRows(rows, pgx.RowTo[uuid.UUID]); err != nil {
		return nil, err
	}
	if v.TopStorage, err = a.UserViews(ctx, topIDs); err != nil {
		return nil, err
	}

	rows, err = a.pool.Query(ctx, `SELECT a.user_id, sum(a.requests)::bigint, sum(a.input_tokens)::bigint, sum(a.output_tokens)::bigint,
			COALESCE(jsonb_object_agg(c.currency, c.cost) FILTER (WHERE c.currency IS NOT NULL), '{}')::text
		FROM ai_usage a JOIN ai_providers p ON p.id = a.provider_id AND p.owner_id IS NULL
		LEFT JOIN LATERAL (
			SELECT x.currency, sum(x.cost)::float8 AS cost FROM ai_usage x JOIN ai_providers xp ON xp.id = x.provider_id AND xp.owner_id IS NULL
			WHERE x.user_id = a.user_id AND x.day > current_date - $1::int AND x.currency IS NOT NULL AND x.cost IS NOT NULL
			GROUP BY x.currency
		) c ON true
		WHERE a.day > current_date - $1::int
		GROUP BY a.user_id
		ORDER BY sum(a.input_tokens + a.output_tokens) DESC, a.user_id LIMIT 10`, v.AIDays)
	if err != nil {
		return nil, err
	}
	type aiRow struct {
		id           uuid.UUID
		req, in, out int64
		cost         string
	}
	ai, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (aiRow, error) {
		var x aiRow
		err := r.Scan(&x.id, &x.req, &x.in, &x.out, &x.cost)
		return x, err
	})
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, 0, len(ai))
	for _, x := range ai {
		ids = append(ids, x.id)
	}
	users, err := a.UserViews(ctx, ids)
	if err != nil {
		return nil, err
	}
	byID := map[uuid.UUID]AdminUserView{}
	for _, u := range users {
		byID[u.ID] = u
	}
	for _, x := range ai {
		u, ok := byID[x.id]
		if !ok {
			continue
		}
		cost := map[string]float64{}
		_ = json.Unmarshal([]byte(x.cost), &cost)
		v.TopAI = append(v.TopAI, UserAIUsage{User: u, Requests: x.req, Input: x.in, Output: x.out, Cost: cost})
	}
	return v, nil
}

// ---- 给人看的数量 ----

func quotaText(n int64) string {
	if n <= 0 {
		return "0"
	}
	return humanBytes(n)
}
