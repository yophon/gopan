package service

// 分账号能力与站点总开关(doc/52)。
//
// AUTO_RENAME:自动规则按模板改名。站点总开关(默认关)+ 管理员允许这个账号(默认允许)+ 本人打开(默认关),
// 三样都在才生效;任何一样关掉,已经开着的规则、排队中的执行都在后端拦下(只是不改名,归档照做),规则不删,
// 已经改过的不补改、不回退。手动改名、上传撞名自动避让不受影响。
// AI_DESCRIBE:用 AI 写文件描述(doc/51)。站点总开关(默认开)+ 管理员允许这个账号(默认允许)。

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/store"
)

type Capability string

const (
	CapAutoRename Capability = "auto_rename"
	CapAIDescribe Capability = "ai_describe"
)

// Capabilities 固定顺序(界面按这个列)
var Capabilities = []Capability{CapAutoRename, CapAIDescribe}

var capabilityLabels = map[Capability]string{
	CapAutoRename: "自动改名",
	CapAIDescribe: "AI 描述",
}

// capabilityNeedsSelf 要本人再打开一次的能力
var capabilityNeedsSelf = map[Capability]bool{CapAutoRename: true}

func ValidCapability(c Capability) bool { _, ok := capabilityLabels[c]; return ok }

const sitePolicyKey = "site.policy"

type SiteSettings struct {
	AutoRename bool `json:"auto_rename"`
	AIDescribe bool `json:"ai_describe"`
}

var defaultSiteSettings = SiteSettings{AutoRename: false, AIDescribe: true}

type CapabilityState struct {
	Key            Capability
	Label          string
	SiteEnabled    bool
	AccountAllowed bool
	// 不需要本人打开的为 nil
	SelfEnabled *bool
	Effective   bool
	// 不生效的原因;生效为空串
	Reason string
}

// ErrCapabilityOff 能力没生效;Message 是原因
func capabilityOff(st CapabilityState) *Error {
	return &Error{Code: "CAPABILITY_OFF", Message: st.Reason}
}

type Policy struct {
	pool *pgxpool.Pool
}

func NewPolicy(pool *pgxpool.Pool) *Policy { return &Policy{pool: pool} }

func (p *Policy) site(ctx context.Context, db store.DBTX) (SiteSettings, error) {
	s := defaultSiteSettings
	var raw []byte
	err := db.QueryRow(ctx, `SELECT value FROM instance_state WHERE key = $1`, sitePolicyKey).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	if err := json.Unmarshal(raw, &s); err != nil {
		return defaultSiteSettings, nil
	}
	return s, nil
}

// Site 站点总开关
func (p *Policy) Site(ctx context.Context) (SiteSettings, error) { return p.site(ctx, p.pool) }

func (s SiteSettings) enabled(c Capability) bool {
	switch c {
	case CapAutoRename:
		return s.AutoRename
	case CapAIDescribe:
		return s.AIDescribe
	}
	return false
}

// StateTx 在给定的连接 / 事务里算一个账号的一种能力(自动规则在执行事务里用它,和改名看到的是同一时刻)。
func (p *Policy) StateTx(ctx context.Context, db store.DBTX, user uuid.UUID, c Capability) (CapabilityState, error) {
	st := CapabilityState{Key: c, Label: capabilityLabels[c], AccountAllowed: true}
	if !ValidCapability(c) {
		return st, errf("INVALID_INPUT", "不认识的能力 %q", c)
	}
	site, err := p.site(ctx, db)
	if err != nil {
		return st, err
	}
	st.SiteEnabled = site.enabled(c)
	self := false
	var disabled bool
	err = db.QueryRow(ctx, `SELECT u.disabled_at IS NOT NULL, COALESCE(c.admin_allowed, true), COALESCE(c.self_enabled, false)
		FROM users u LEFT JOIN user_capabilities c ON c.user_id = u.id AND c.capability = $2
		WHERE u.id = $1`, user, string(c)).Scan(&disabled, &st.AccountAllowed, &self)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, ErrNotFound
	}
	if err != nil {
		return st, err
	}
	if capabilityNeedsSelf[c] {
		st.SelfEnabled = &self
	}
	switch {
	case disabled:
		st.Reason = "账号已停用"
	case !st.SiteEnabled:
		st.Reason = "站点没开「" + st.Label + "」"
	case !st.AccountAllowed:
		st.Reason = "管理员没允许这个账号用「" + st.Label + "」"
	case st.SelfEnabled != nil && !*st.SelfEnabled:
		st.Reason = "账号本人没打开「" + st.Label + "」"
	default:
		st.Effective = true
	}
	return st, nil
}

func (p *Policy) State(ctx context.Context, user uuid.UUID, c Capability) (CapabilityState, error) {
	return p.StateTx(ctx, p.pool, user, c)
}

// States 一个账号的全部能力,按 Capabilities 的顺序
func (p *Policy) States(ctx context.Context, user uuid.UUID) ([]CapabilityState, error) {
	out := make([]CapabilityState, 0, len(Capabilities))
	for _, c := range Capabilities {
		st, err := p.State(ctx, user, c)
		if err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, nil
}

// Check 能力没生效返回 CAPABILITY_OFF(Message 是原因)
func (p *Policy) Check(ctx context.Context, user uuid.UUID, c Capability) error {
	st, err := p.State(ctx, user, c)
	if err != nil {
		return err
	}
	if !st.Effective {
		return capabilityOff(st)
	}
	return nil
}
