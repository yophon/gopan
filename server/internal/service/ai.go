package service

// 助手的模型服务(doc/33 三):站点提供的(owner_id 为空,管理员配)与个人自己的,key 加密存库。
//
// key 只写不读:列表里从不带 key;直连时 ProviderKey 只把自己的 key 给自己,站点的一律不给(给了家里每个人
// 都能把管理员的 key 拿走),站点的只能经服务器转发(ProxyTarget)。转发的用量按天记进 ai_usage,
// 站点额度按它判。

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/fetcher"
)

const (
	maxAIProviders = 20   // 每人自己的模型服务
	maxAIModelRows = 1000 // 每家服务的模型行(OpenRouter 这类一拉几百个)
	maxAIEnabled   = 200  // 每家服务启用的模型
)

var (
	errAIKeyBroken = &Error{Code: "AI_KEY_BROKEN", Message: "这个模型服务的 key 解不开了(服务器密钥换过),请重填"}
	errAIQuota     = &Error{Code: "AI_QUOTA", Message: "今天的站点额度用完了,可以换自己的 key"}
	errAISiteKey   = &Error{Code: "FORBIDDEN", Message: "站点提供的模型服务只能经服务器转发"}
	errAIOff       = &Error{Code: "AI_PROVIDER_OFF", Message: "这个模型服务已停用"}
	errAIModelOff  = &Error{Code: "AI_MODEL_OFF", Message: "这个模型没启用"}
)

var aiKinds = map[string]bool{"openai": true, "anthropic": true, "google": true, "openai-responses": true}

type AIProvider struct {
	ID      uuid.UUID
	OwnerID *uuid.UUID
	Name    string
	Kind    string
	BaseURL string
	// Models 启用的模型,按顺序(doc/40:从 ai_models 来)
	Models      []string
	HasKey      bool
	DailyTokens int64
	// State on / off(手动停用)/ auto_off(自动停用,doc/40)
	State       string
	StateReason string
	StateAt     *time.Time
	Sort        int32
	// ModelCount 模型行总数;NewModels 上游有、还没看过的
	ModelCount int32
	NewModels  int32
	SyncedAt   *time.Time
	ReviewedAt *time.Time
	Health     AIHealth
	Balance    *AIBalance
	// BalanceAlert 余额低于多少提醒(doc/41):nil = 按币种默认,0 = 不提醒;BalanceAlertedAt = 提醒过、还没回到线上
	BalanceAlert     *float64
	BalanceAlertedAt *time.Time
	CreatedAt        time.Time
	UpdatedAt        time.Time
}

// AIHealth 转发时顺手记的(doc/40 三)。
type AIHealth struct {
	LastOKAt    *time.Time
	LastErrorAt *time.Time
	LastError   string
	LatencyMs   *int32
}

// AIBalance 余额(免费查询接口查来的,doc/40 三)。Used 有值时是中转站的「已用」。
type AIBalance struct {
	Amount    *float64  `json:"amount,omitempty"`
	Used      *float64  `json:"used,omitempty"`
	Currency  string    `json:"currency"`
	Unlimited bool      `json:"unlimited,omitempty"`
	At        time.Time `json:"at"`
}

func (p *AIProvider) Site() bool { return p.OwnerID == nil }

func (p *AIProvider) On() bool { return p.State == "on" }

type AIProviderInput struct {
	Name    string
	Kind    string
	BaseURL string
	// Models 新建时必填(启用这些);修改时 nil = 不动模型,给了就是「这些启用、按这个顺序,其余停用」
	Models      []string
	Key         *string // nil = 不变;"" = 清掉
	DailyTokens int64
	// BalanceAlert 余额提醒线(doc/41):nil = 不变,0 = 不提醒,< 0 = 恢复按币种默认
	BalanceAlert *float64
}

type AIUsageItem struct {
	ProviderID   uuid.UUID
	Requests     int32
	InputTokens  int64
	OutputTokens int64
}

// AIProxyTarget 转发一次请求要的东西:真地址、真 key、额度。
type AIProxyTarget struct {
	Provider AIProvider
	Key      string
}

type AI struct {
	pool  *pgxpool.Pool
	admin *Admin
	aead  cipher.AEAD
	// 出站请求(拉模型列表、检查连接、试一下、余额、models.dev):站点的不挡地址,自己的挡内网(和转发一样)
	openClient  *http.Client
	guardClient *http.Client
	notify      *Notifier
	// models.dev 目录同一时间只刷一次
	catalogMu sync.Mutex
	// 测试里换成假的 models.dev
	catalogURL string
}

func NewAI(pool *pgxpool.Pool, admin *Admin, jwtSecret []byte) *AI {
	key, err := hkdf.Key(sha256.New, jwtSecret, nil, "gopan-ai-key", 32)
	if err != nil {
		panic(err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		panic(err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		panic(err)
	}
	a := &AI{pool: pool, admin: admin, aead: aead, catalogURL: modelsDevURL}
	a.SetNetwork(fetcher.Guard{})
	return a
}

// SetNetwork 出站请求用的客户端:站点的服务不挡地址(管理员可以接本机的 Ollama),自己的拨号过 guard。
func (a *AI) SetNetwork(guard fetcher.Guard) {
	noRedirect := func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	plain := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	tr := func(dial func(ctx context.Context, network, addr string) (net.Conn, error), proxy func(*http.Request) (*url.URL, error)) *http.Transport {
		return &http.Transport{Proxy: proxy, DialContext: dial, ForceAttemptHTTP2: true, TLSHandshakeTimeout: 10 * time.Second,
			ResponseHeaderTimeout: 60 * time.Second, MaxIdleConns: 8, IdleConnTimeout: 60 * time.Second}
	}
	a.openClient = &http.Client{Transport: tr(plain.DialContext, http.ProxyFromEnvironment), CheckRedirect: noRedirect, Timeout: 2 * time.Minute}
	a.guardClient = &http.Client{Transport: tr(guard.Dialer().DialContext, nil), CheckRedirect: noRedirect, Timeout: 2 * time.Minute}
}

// SetNotifier 自动停用时发通知(doc/40)。
func (a *AI) SetNotifier(n *Notifier) { a.notify = n }

func (a *AI) clientFor(p *AIProvider) *http.Client {
	if p.Site() {
		return a.openClient
	}
	return a.guardClient
}

func (a *AI) seal(plain string) []byte {
	nonce := make([]byte, a.aead.NonceSize())
	_, _ = rand.Read(nonce)
	return a.aead.Seal(nonce, nonce, []byte(plain), []byte("ai_providers.key"))
}

func (a *AI) open(sealed []byte) (string, error) {
	n := a.aead.NonceSize()
	if len(sealed) < n {
		return "", errAIKeyBroken
	}
	plain, err := a.aead.Open(nil, sealed[:n], sealed[n:], []byte("ai_providers.key"))
	if err != nil {
		return "", errAIKeyBroken
	}
	return string(plain), nil
}

// aiProviderCols 查服务时的列;表的别名要是 p。模型从 ai_models 聚出来。
const aiProviderCols = `p.id, p.owner_id, p.name, p.kind, p.base_url,
	COALESCE((SELECT array_agg(m.model ORDER BY m.sort, m.model) FROM ai_models m WHERE m.provider_id = p.id AND m.enabled), '{}'),
	p.key_enc IS NOT NULL, p.daily_tokens, p.state, p.state_reason, p.state_at, p.sort,
	(SELECT count(*) FROM ai_models m WHERE m.provider_id = p.id)::int,
	(SELECT count(*) FROM ai_models m WHERE m.provider_id = p.id AND m.source = 'upstream' AND NOT m.enabled
		AND m.first_seen_at > COALESCE(p.reviewed_at, '-infinity'))::int,
	p.synced_at, p.reviewed_at, p.last_ok_at, p.last_error_at, p.last_error, p.latency_ms, p.balance,
	p.balance_alert::float8, p.balance_alerted_at, p.created_at, p.updated_at`

func scanAIProvider(row pgx.Row) (AIProvider, error) {
	var p AIProvider
	err := row.Scan(&p.ID, &p.OwnerID, &p.Name, &p.Kind, &p.BaseURL, &p.Models, &p.HasKey, &p.DailyTokens,
		&p.State, &p.StateReason, &p.StateAt, &p.Sort, &p.ModelCount, &p.NewModels,
		&p.SyncedAt, &p.ReviewedAt, &p.Health.LastOKAt, &p.Health.LastErrorAt, &p.Health.LastError, &p.Health.LatencyMs, &p.Balance,
		&p.BalanceAlert, &p.BalanceAlertedAt, &p.CreatedAt, &p.UpdatedAt)
	return p, err
}

// getProvider 按 id 取一家(不判权限)。
func (a *AI) getProvider(ctx context.Context, q pgxQuerier, id uuid.UUID) (AIProvider, error) {
	p, err := scanAIProvider(q.QueryRow(ctx, `SELECT `+aiProviderCols+` FROM ai_providers p WHERE p.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return p, ErrNotFound
	}
	return p, err
}

// pgxQuerier 连接池或事务都行。
type pgxQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

func (a *AI) queryProviders(ctx context.Context, sql string, args ...any) ([]AIProvider, error) {
	rows, err := a.pool.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AIProvider
	for rows.Next() {
		p, err := scanAIProvider(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// Providers 站点提供的(只有启用的)+ 自己的(停用的也给,设置里要能再打开);站点的在前,各按排好的顺序。
func (a *AI) Providers(ctx context.Context, user uuid.UUID) ([]AIProvider, error) {
	return a.queryProviders(ctx, `SELECT `+aiProviderCols+` FROM ai_providers p
		WHERE p.owner_id = $1 OR (p.owner_id IS NULL AND p.state = 'on') ORDER BY p.owner_id NULLS FIRST, p.sort, p.created_at`, user)
}

// SiteProviders 管理员看的站点提供列表,停用的也在。
func (a *AI) SiteProviders(ctx context.Context, caller uuid.UUID) ([]AIProvider, error) {
	if err := a.admin.Require(ctx, caller); err != nil {
		return nil, err
	}
	return a.queryProviders(ctx, `SELECT `+aiProviderCols+` FROM ai_providers p WHERE p.owner_id IS NULL ORDER BY p.sort, p.created_at`)
}

// Provider 一家服务:自己的、启用着的站点服务,或管理员看任意站点服务。manage = caller 能管它。
func (a *AI) Provider(ctx context.Context, caller, id uuid.UUID) (p AIProvider, manage bool, err error) {
	if p, err = a.getProvider(ctx, a.pool, id); err != nil {
		return p, false, err
	}
	if !p.Site() {
		if *p.OwnerID != caller {
			return AIProvider{}, false, ErrNotFound
		}
		return p, true, nil
	}
	if a.admin.Require(ctx, caller) == nil {
		return p, true, nil
	}
	if !p.On() {
		return AIProvider{}, false, ErrNotFound
	}
	return p, false, nil
}

// CanManage caller 能不能管这家(自己的;站点的要管理员)。列表转换时用,不报错。
func (a *AI) CanManage(ctx context.Context, caller uuid.UUID, p *AIProvider) bool {
	if !p.Site() {
		return *p.OwnerID == caller
	}
	return a.admin.Require(ctx, caller) == nil
}

func normalizeAIInput(in *AIProviderInput, site bool) error {
	in.Name = strings.TrimSpace(in.Name)
	in.BaseURL = strings.TrimRight(strings.TrimSpace(in.BaseURL), "/")
	if in.Name == "" || len([]rune(in.Name)) > 60 {
		return errf("INVALID_INPUT", "名字要 1–60 个字")
	}
	if !aiKinds[in.Kind] {
		return errf("INVALID_INPUT", "不认识的服务类型")
	}
	u, err := url.Parse(in.BaseURL)
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return errf("INVALID_INPUT", "地址要是 http(s):// 开头的完整地址")
	}
	// 自己的服务经服务器转发时只走 https(连接时还会挡内网地址);站点的由管理员配,可以接本机的服务
	if !site && u.Scheme != "https" {
		return errf("INVALID_INPUT", "自己的模型服务地址要用 https")
	}
	if in.Models != nil {
		models, err := cleanModelIDs(in.Models)
		if err != nil {
			return err
		}
		if len(models) == 0 {
			return errf("INVALID_INPUT", "至少填一个模型")
		}
		if len(models) > maxAIEnabled {
			return errf("INVALID_INPUT", "启用的模型最多 %d 个", maxAIEnabled)
		}
		in.Models = models
	}
	if in.Key != nil {
		k := strings.TrimSpace(*in.Key)
		if len(k) > 4096 {
			return errf("INVALID_INPUT", "key 太长")
		}
		in.Key = &k
	}
	if in.DailyTokens < 0 {
		return errf("INVALID_INPUT", "每日额度不能是负数")
	}
	if in.BalanceAlert != nil && *in.BalanceAlert > 1e9 {
		return errf("INVALID_INPUT", "余额提醒线太大了")
	}
	if !site {
		in.DailyTokens = 0
	}
	return nil
}

func (a *AI) keyArg(key *string) any {
	if key == nil || *key == "" {
		return nil
	}
	return a.seal(*key)
}

// CreateProvider site 为 true 时建站点提供的(要管理员)。
func (a *AI) CreateProvider(ctx context.Context, caller uuid.UUID, site bool, in AIProviderInput) (AIProvider, error) {
	if site {
		if err := a.admin.Require(ctx, caller); err != nil {
			return AIProvider{}, err
		}
	}
	if err := normalizeAIInput(&in, site); err != nil {
		return AIProvider{}, err
	}
	if in.Models == nil {
		return AIProvider{}, errf("INVALID_INPUT", "至少填一个模型")
	}
	var owner *uuid.UUID
	if !site {
		owner = &caller
		var n int
		if err := a.pool.QueryRow(ctx, `SELECT count(*) FROM ai_providers WHERE owner_id = $1`, caller).Scan(&n); err != nil {
			return AIProvider{}, err
		}
		if n >= maxAIProviders {
			return AIProvider{}, errf("INVALID_INPUT", "最多 20 个模型服务")
		}
	}
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return AIProvider{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	id := uuid.Must(uuid.NewV7())
	// 新的排在最后
	_, alert := balanceAlertArg(in.BalanceAlert)
	if _, err := tx.Exec(ctx, `INSERT INTO ai_providers (id, owner_id, name, kind, base_url, key_enc, daily_tokens, balance_alert, sort)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
			(SELECT COALESCE(max(sort) + 1, 0) FROM ai_providers WHERE owner_id IS NOT DISTINCT FROM $2))`,
		id, owner, in.Name, in.Kind, in.BaseURL, a.keyArg(in.Key), in.DailyTokens, alert); err != nil {
		return AIProvider{}, err
	}
	if err := a.setEnabledModels(ctx, tx, id, in.BaseURL, in.Models); err != nil {
		return AIProvider{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return AIProvider{}, err
	}
	return a.getProvider(ctx, a.pool, id)
}

// editable 拿到 caller 能改的那一行:自己的,或者 caller 是管理员时站点的。
func (a *AI) editable(ctx context.Context, caller, id uuid.UUID) (AIProvider, error) {
	p, err := a.getProvider(ctx, a.pool, id)
	if err != nil {
		return p, err
	}
	if p.Site() {
		if err := a.admin.Require(ctx, caller); err != nil {
			return p, err
		}
	} else if *p.OwnerID != caller {
		return p, ErrNotFound
	}
	return p, nil
}

func (a *AI) UpdateProvider(ctx context.Context, caller, id uuid.UUID, in AIProviderInput) (AIProvider, error) {
	cur, err := a.editable(ctx, caller, id)
	if err != nil {
		return cur, err
	}
	if err := normalizeAIInput(&in, cur.Site()); err != nil {
		return cur, err
	}
	if in.Models != nil {
		if def, err := a.storedDefault(ctx); err != nil {
			return cur, err
		} else if def != nil && def.ProviderID == id && !slices.Contains(in.Models, def.Model) {
			return cur, errDefaultInUse(def.Model)
		}
	}
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return cur, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// key 留空(nil)就是不变
	setAlert, alert := balanceAlertArg(in.BalanceAlert)
	if _, err := tx.Exec(ctx, `UPDATE ai_providers SET name = $2, kind = $3, base_url = $4,
		key_enc = CASE WHEN $5 THEN $6 ELSE key_enc END, daily_tokens = $7,
		balance_alert = CASE WHEN $8 THEN $9::numeric ELSE balance_alert END, updated_at = now()
		WHERE id = $1`,
		id, in.Name, in.Kind, in.BaseURL, in.Key != nil, a.keyArg(in.Key), in.DailyTokens, setAlert, alert); err != nil {
		return cur, err
	}
	if in.Models != nil {
		if err := a.setEnabledModels(ctx, tx, id, in.BaseURL, in.Models); err != nil {
			return cur, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return cur, err
	}
	// 提醒线改了:按存着的余额马上重判一次(不去查余额)
	if setAlert {
		if p, err := a.getProvider(ctx, a.pool, id); err == nil {
			a.checkBalanceAlert(ctx, &p)
		}
	}
	return a.getProvider(ctx, a.pool, id)
}

// balanceAlertArg 提醒线怎么存:nil = 不改;< 0 = 恢复默认(存空);否则存这个数(0 = 不提醒)。
func balanceAlertArg(v *float64) (set bool, arg any) {
	if v == nil {
		return false, nil
	}
	if *v < 0 {
		return true, nil
	}
	return true, *v
}

func (a *AI) DeleteProvider(ctx context.Context, caller, id uuid.UUID) error {
	if _, err := a.editable(ctx, caller, id); err != nil {
		return err
	}
	if def, err := a.storedDefault(ctx); err != nil {
		return err
	} else if def != nil && def.ProviderID == id {
		return errDefaultInUse(def.Model)
	}
	_, err := a.pool.Exec(ctx, `DELETE FROM ai_providers WHERE id = $1`, id)
	return err
}

// SetProviderState 启用 / 停用;停用的站点服务大家的选模型面板里没有,转发也拒绝。
func (a *AI) SetProviderState(ctx context.Context, caller, id uuid.UUID, on bool) (AIProvider, error) {
	if _, err := a.editable(ctx, caller, id); err != nil {
		return AIProvider{}, err
	}
	state := "on"
	if !on {
		state = "off"
		if def, err := a.storedDefault(ctx); err != nil {
			return AIProvider{}, err
		} else if def != nil && def.ProviderID == id {
			return AIProvider{}, errDefaultInUse(def.Model)
		}
	}
	if _, err := a.pool.Exec(ctx, `UPDATE ai_providers SET state = $2, state_reason = '', state_at = now(), updated_at = now()
		WHERE id = $1`, id, state); err != nil {
		return AIProvider{}, err
	}
	return a.getProvider(ctx, a.pool, id)
}

const maxAIReorder = 100

// ReorderProviders 按给的顺序排;每个都要是 caller 能改的(站点的要管理员)。站点的、自己的各排各的,相对顺序照给的。
func (a *AI) ReorderProviders(ctx context.Context, caller uuid.UUID, ids []uuid.UUID) error {
	if len(ids) > maxAIReorder {
		return errf("INVALID_INPUT", "一次最多排 100 个")
	}
	for _, id := range ids {
		if _, err := a.editable(ctx, caller, id); err != nil {
			return err
		}
	}
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	for i, id := range ids {
		if _, err := tx.Exec(ctx, `UPDATE ai_providers SET sort = $2 WHERE id = $1`, id, i); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// ---------- 站点默认模型(doc/40):没选过模型的设备用它 ----------

// AIModelRef 一个服务里的一个模型。
type AIModelRef struct {
	ProviderID uuid.UUID
	Model      string
}

const aiDefaultKey = "ai.default"

// aiDefaultUsable 能当站点默认:启用着的站点服务里启用着的模型
const aiDefaultUsable = `SELECT EXISTS (SELECT 1 FROM ai_providers p JOIN ai_models m ON m.provider_id = p.id
	WHERE p.id = $1 AND p.owner_id IS NULL AND p.state = 'on' AND m.model = $2 AND m.enabled)`

func errDefaultInUse(model string) error {
	return errf("INVALID_INPUT", "站点默认模型是这里的「%s」,先换一个默认", model)
}

// storedDefault 存着的那个,不管还在不在。
func (a *AI) storedDefault(ctx context.Context) (*AIModelRef, error) {
	var raw struct {
		Provider string `json:"provider"`
		Model    string `json:"model"`
	}
	err := a.pool.QueryRow(ctx, `SELECT value FROM instance_state WHERE key = $1`, aiDefaultKey).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	id, err := uuid.Parse(raw.Provider)
	if err != nil || raw.Model == "" {
		return nil, nil
	}
	return &AIModelRef{ProviderID: id, Model: raw.Model}, nil
}

// DefaultModel 站点默认模型;服务停了、删了或模型不在列表里了就是没有(客户端退回第一个)。
func (a *AI) DefaultModel(ctx context.Context) (*AIModelRef, error) {
	def, err := a.storedDefault(ctx)
	if err != nil || def == nil {
		return nil, err
	}
	var ok bool
	err = a.pool.QueryRow(ctx, aiDefaultUsable, def.ProviderID, def.Model).Scan(&ok)
	if err != nil || !ok {
		return nil, err
	}
	return def, nil
}

// SetDefaultModel 管理员设站点默认:要是启用着的站点服务里的模型。
func (a *AI) SetDefaultModel(ctx context.Context, caller, provider uuid.UUID, model string) (AIModelRef, error) {
	if err := a.admin.Require(ctx, caller); err != nil {
		return AIModelRef{}, err
	}
	model = strings.TrimSpace(model)
	var ok bool
	if err := a.pool.QueryRow(ctx, aiDefaultUsable, provider, model).Scan(&ok); err != nil {
		return AIModelRef{}, err
	}
	if !ok {
		return AIModelRef{}, errf("INVALID_INPUT", "要选启用着的站点服务里的模型")
	}
	raw, _ := json.Marshal(map[string]string{"provider": provider.String(), "model": model})
	if _, err := a.pool.Exec(ctx, `INSERT INTO instance_state (key, value, updated_at) VALUES ($1, $2, now())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, aiDefaultKey, raw); err != nil {
		return AIModelRef{}, err
	}
	return AIModelRef{ProviderID: provider, Model: model}, nil
}

// ---------- 收藏(doc/40):选模型面板里置顶,跟账号走 ----------

const maxAIFavorites = 30

// Favorites 「服务 id|模型 id」;服务删了、停了的也留着,客户端只显示还能选的。
func (a *AI) Favorites(ctx context.Context, user uuid.UUID) ([]string, error) {
	var out []string
	err := a.pool.QueryRow(ctx, `SELECT favorites FROM ai_prefs WHERE user_id = $1`, user).Scan(&out)
	if errors.Is(err, pgx.ErrNoRows) {
		return []string{}, nil
	}
	return out, err
}

func (a *AI) SetFavorites(ctx context.Context, user uuid.UUID, keys []string) ([]string, error) {
	out := make([]string, 0, len(keys))
	seen := map[string]bool{}
	for _, k := range keys {
		id, model, ok := strings.Cut(strings.TrimSpace(k), "|")
		if !ok {
			return nil, errf("INVALID_INPUT", "收藏的格式是「服务 id|模型 id」")
		}
		pid, err := uuid.Parse(id)
		model = strings.TrimSpace(model)
		if err != nil || model == "" || len(model) > 200 {
			return nil, errf("INVALID_INPUT", "收藏的格式是「服务 id|模型 id」")
		}
		k = pid.String() + "|" + model
		if !seen[k] {
			seen[k] = true
			out = append(out, k)
		}
	}
	if len(out) > maxAIFavorites {
		return nil, errf("INVALID_INPUT", "最多收藏 30 个模型")
	}
	if _, err := a.pool.Exec(ctx, `INSERT INTO ai_prefs (user_id, favorites, updated_at) VALUES ($1, $2, now())
		ON CONFLICT (user_id) DO UPDATE SET favorites = EXCLUDED.favorites, updated_at = now()`, user, out); err != nil {
		return nil, err
	}
	return out, nil
}

// ProviderKey 直连用:只给自己的 key。
func (a *AI) ProviderKey(ctx context.Context, user, id uuid.UUID) (string, error) {
	var owner *uuid.UUID
	var sealed []byte
	var state string
	err := a.pool.QueryRow(ctx, `SELECT owner_id, key_enc, state FROM ai_providers WHERE id = $1`, id).Scan(&owner, &sealed, &state)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if owner == nil {
		return "", errAISiteKey
	}
	if *owner != user {
		return "", ErrNotFound
	}
	if state != "on" {
		return "", errAIOff
	}
	if sealed == nil {
		return "", nil
	}
	return a.open(sealed)
}

// ProxyTarget 转发前:服务对这个用户可见、key 解得开、站点额度没用完。
func (a *AI) ProxyTarget(ctx context.Context, user, id uuid.UUID) (*AIProxyTarget, error) {
	var sealed []byte
	p, err := scanAIProvider(a.pool.QueryRow(ctx, `SELECT `+aiProviderCols+` FROM ai_providers p
		WHERE p.id = $1 AND (p.owner_id = $2 OR p.owner_id IS NULL)`, id, user))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := a.pool.QueryRow(ctx, `SELECT key_enc FROM ai_providers WHERE id = $1`, id).Scan(&sealed); err != nil {
		return nil, err
	}
	if !p.On() {
		return nil, errAIOff
	}
	t := &AIProxyTarget{Provider: p}
	if sealed != nil {
		if t.Key, err = a.open(sealed); err != nil {
			return nil, err
		}
	}
	if p.Site() && p.DailyTokens > 0 {
		// 每日额度只算聊天(doc/41):试一下、图片识字不占
		var used int64
		if err := a.pool.QueryRow(ctx, `SELECT COALESCE(sum(input_tokens + output_tokens), 0) FROM ai_usage
			WHERE user_id = $1 AND provider_id = $2 AND day = current_date AND purpose = 'chat'`, user, id).Scan(&used); err != nil {
			return nil, err
		}
		if used >= p.DailyTokens {
			return nil, errAIQuota
		}
	}
	return t, nil
}

// Usage 今天聊天的用量,按服务(和每日额度一个口径)。
func (a *AI) Usage(ctx context.Context, user uuid.UUID) ([]AIUsageItem, error) {
	rows, err := a.pool.Query(ctx, `SELECT provider_id, sum(requests)::int, sum(input_tokens)::bigint, sum(output_tokens)::bigint FROM ai_usage
		WHERE user_id = $1 AND day = current_date AND purpose = 'chat' GROUP BY provider_id ORDER BY provider_id`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AIUsageItem
	for rows.Next() {
		var u AIUsageItem
		if err := rows.Scan(&u.ProviderID, &u.Requests, &u.InputTokens, &u.OutputTokens); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// UsageByUser 管理员看:每个用户今天经站点服务聊天用了多少 token。
func (a *AI) UsageByUser(ctx context.Context, caller uuid.UUID) (map[uuid.UUID]int64, error) {
	if err := a.admin.Require(ctx, caller); err != nil {
		return nil, err
	}
	rows, err := a.pool.Query(ctx, `SELECT u.user_id, sum(u.input_tokens + u.output_tokens) FROM ai_usage u
		JOIN ai_providers p ON p.id = u.provider_id AND p.owner_id IS NULL
		WHERE u.day = current_date AND u.purpose = 'chat' GROUP BY u.user_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[uuid.UUID]int64{}
	for rows.Next() {
		var id uuid.UUID
		var n int64
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}
