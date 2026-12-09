package service

// 逐个管模型(doc/40):每家服务的模型一行一行存在 ai_models。
//
// meta 是自动得来的资料(上游列表自带的 > models.dev),每次拉取覆盖;override 是管理员手改的,永不被覆盖;
// 生效值 = override 盖在 meta 上。不知道的项为 nil。

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// AIPrice 每百万 token 的价格。
type AIPrice struct {
	In    *float64 `json:"in,omitempty"`
	Out   *float64 `json:"out,omitempty"`
	Cache *float64 `json:"cache,omitempty"`
	// CacheWrite 缓存写入价(Anthropic 的 cache_creation;doc/41),没有按输入价算
	CacheWrite *float64 `json:"cache_write,omitempty"`
	Currency   string   `json:"currency,omitempty"`
}

// AIModelMeta 一个模型的资料;nil = 不知道。Reasoning 是思考档位(上游 / models.dev 的写法),空切片 = 没有思考。
// Thinking 是默认思考档位(tau 的写法),只在手改里有。
type AIModelMeta struct {
	Vision    *bool     `json:"vision,omitempty"`
	Tools     *bool     `json:"tools,omitempty"`
	Reasoning *[]string `json:"reasoning,omitempty"`
	Context   *int64    `json:"context,omitempty"`
	Output    *int64    `json:"output,omitempty"`
	Price     *AIPrice  `json:"price,omitempty"`
	Thinking  *string   `json:"thinking,omitempty"`
}

func (m AIModelMeta) empty() bool {
	return m.Vision == nil && m.Tools == nil && m.Reasoning == nil && m.Context == nil && m.Output == nil && m.Price == nil && m.Thinking == nil
}

// over 每一项:m 有就用 m 的,没有用 base 的。
func (m AIModelMeta) over(base AIModelMeta) AIModelMeta {
	out := base
	if m.Vision != nil {
		out.Vision = m.Vision
	}
	if m.Tools != nil {
		out.Tools = m.Tools
	}
	if m.Reasoning != nil {
		out.Reasoning = m.Reasoning
	}
	if m.Context != nil {
		out.Context = m.Context
	}
	if m.Output != nil {
		out.Output = m.Output
	}
	if m.Price != nil {
		out.Price = m.Price
	}
	if m.Thinking != nil {
		out.Thinking = m.Thinking
	}
	return out
}

// Keys 有值的项,用 GraphQL 的名字(overridden 字段用)。
func (m AIModelMeta) Keys() []string {
	out := []string{}
	if m.Vision != nil {
		out = append(out, "vision")
	}
	if m.Tools != nil {
		out = append(out, "tools")
	}
	if m.Reasoning != nil {
		out = append(out, "reasoning")
	}
	if m.Context != nil {
		out = append(out, "contextWindow")
	}
	if m.Output != nil {
		out = append(out, "maxOutput")
	}
	if m.Price != nil {
		out = append(out, "price")
	}
	if m.Thinking != nil {
		out = append(out, "thinking")
	}
	return out
}

// AIModel 一个模型。
type AIModel struct {
	ProviderID   uuid.UUID
	Model        string
	DisplayName  string
	Enabled      bool
	Sort         int32
	Source       string // upstream / manual
	FirstSeenAt  time.Time
	MissingSince *time.Time
	Meta         AIModelMeta
	MetaSrc      string // upstream / models.dev / ''
	Override     AIModelMeta
	IsNew        bool
}

// Effective 生效的资料:手改的盖在自动得来的上面。
func (m AIModel) Effective() AIModelMeta { return m.Override.over(m.Meta) }

// Name 显示名,没设就是 id。
func (m AIModel) Name() string {
	if m.DisplayName != "" {
		return m.DisplayName
	}
	return m.Model
}

// tau 的思考档位(kernel 的 ThinkingLevel)
var tauThinking = map[string]bool{"none": true, "minimal": true, "low": true, "medium": true, "high": true, "xhigh": true, "max": true}

const maxAIModelID = 200

// cleanModelIDs 去空白、去重;太长的报错。
func cleanModelIDs(ids []string) ([]string, error) {
	out := make([]string, 0, len(ids))
	seen := map[string]bool{}
	for _, m := range ids {
		m = strings.TrimSpace(m)
		if m == "" || seen[m] {
			continue
		}
		if len(m) > maxAIModelID {
			return nil, errf("INVALID_INPUT", "模型名太长")
		}
		seen[m] = true
		out = append(out, m)
	}
	return out, nil
}

const aiModelCols = `m.provider_id, m.model, m.display_name, m.enabled, m.sort, m.source, m.first_seen_at, m.missing_since,
	m.meta, m.meta_src, m.override,
	(m.source = 'upstream' AND NOT m.enabled AND m.first_seen_at > COALESCE(p.reviewed_at, '-infinity'))`

func scanAIModel(row pgx.Row) (AIModel, error) {
	var m AIModel
	err := row.Scan(&m.ProviderID, &m.Model, &m.DisplayName, &m.Enabled, &m.Sort, &m.Source, &m.FirstSeenAt, &m.MissingSince,
		&m.Meta, &m.MetaSrc, &m.Override, &m.IsNew)
	return m, err
}

// models 一家服务的模型,按顺序;all = false 只要启用的。
func (a *AI) models(ctx context.Context, q pgxQuerier, provider uuid.UUID, all bool) ([]AIModel, error) {
	rows, err := q.Query(ctx, `SELECT `+aiModelCols+` FROM ai_models m JOIN ai_providers p ON p.id = m.provider_id
		WHERE m.provider_id = $1 AND ($2 OR m.enabled) ORDER BY m.sort, m.model`, provider, all)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AIModel{}
	for rows.Next() {
		m, err := scanAIModel(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// ModelsFor 一家服务的模型(不判权限,调用方先确定 caller 能看这家);all = false 只要启用的。
func (a *AI) ModelsFor(ctx context.Context, provider uuid.UUID, all bool) ([]AIModel, error) {
	return a.models(ctx, a.pool, provider, all)
}

// countModels 行数和启用数。
func countModels(ctx context.Context, q pgxQuerier, provider uuid.UUID) (rows, enabled int, err error) {
	err = q.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE enabled) FROM ai_models WHERE provider_id = $1`, provider).Scan(&rows, &enabled)
	return
}

// setEnabledModels 「这些启用、按这个顺序,其余停用」:新的作为手填的插入(带 models.dev 的资料),不删行。
// 新建服务和老版本 App 改服务都走这里。
func (a *AI) setEnabledModels(ctx context.Context, tx pgx.Tx, provider uuid.UUID, baseURL string, ids []string) error {
	cat := a.catalogMeta(ctx, aiHostOf(baseURL), ids)
	for i, id := range ids {
		meta, src := AIModelMeta{}, ""
		if m, ok := cat[id]; ok {
			meta, src = m, "models.dev"
		}
		if _, err := tx.Exec(ctx, `INSERT INTO ai_models (provider_id, model, enabled, sort, source, meta, meta_src)
			VALUES ($1, $2, true, $3, 'manual', $4, $5)
			ON CONFLICT (provider_id, model) DO UPDATE SET enabled = true, sort = EXCLUDED.sort, updated_at = now()`,
			provider, id, i, meta, src); err != nil {
			return err
		}
	}
	// 其余的停用,排在后面(保持原来的先后)
	if _, err := tx.Exec(ctx, `UPDATE ai_models m SET enabled = false, sort = $3 + r.n, updated_at = now()
		FROM (SELECT model, row_number() OVER (ORDER BY sort, model)::int AS n FROM ai_models
			WHERE provider_id = $1 AND NOT (model = ANY($2))) r
		WHERE m.provider_id = $1 AND m.model = r.model`, provider, ids, len(ids)); err != nil {
		return err
	}
	rows, _, err := countModels(ctx, tx, provider)
	if err != nil {
		return err
	}
	if rows > maxAIModelRows {
		return errf("INVALID_INPUT", "每家服务最多 %d 个模型", maxAIModelRows)
	}
	return nil
}

// AddModels 手动添加(启用);已有的就启用它。
func (a *AI) AddModels(ctx context.Context, caller, provider uuid.UUID, ids []string) (AIProvider, error) {
	p, err := a.editable(ctx, caller, provider)
	if err != nil {
		return p, err
	}
	ids, err = cleanModelIDs(ids)
	if err != nil {
		return p, err
	}
	if len(ids) == 0 {
		return p, errf("INVALID_INPUT", "填一个模型名")
	}
	if len(ids) > 100 {
		return p, errf("INVALID_INPUT", "一次最多加 100 个")
	}
	cat := a.catalogMeta(ctx, aiHostOf(p.BaseURL), ids)
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return p, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	for _, id := range ids {
		meta, src := AIModelMeta{}, ""
		if m, ok := cat[id]; ok {
			meta, src = m, "models.dev"
		}
		if _, err := tx.Exec(ctx, `INSERT INTO ai_models (provider_id, model, enabled, sort, source, meta, meta_src)
			VALUES ($1, $2, true, (SELECT COALESCE(max(sort) + 1, 0) FROM ai_models WHERE provider_id = $1), 'manual', $3, $4)
			ON CONFLICT (provider_id, model) DO UPDATE SET enabled = true, updated_at = now()`,
			provider, id, meta, src); err != nil {
			return p, err
		}
	}
	if err := checkModelCaps(ctx, tx, provider); err != nil {
		return p, err
	}
	if err := tx.Commit(ctx); err != nil {
		return p, err
	}
	return a.getProvider(ctx, a.pool, provider)
}

func checkModelCaps(ctx context.Context, q pgxQuerier, provider uuid.UUID) error {
	rows, enabled, err := countModels(ctx, q, provider)
	if err != nil {
		return err
	}
	if rows > maxAIModelRows {
		return errf("INVALID_INPUT", "每家服务最多 %d 个模型", maxAIModelRows)
	}
	if enabled > maxAIEnabled {
		return errf("INVALID_INPUT", "启用的模型最多 %d 个", maxAIEnabled)
	}
	return nil
}

// AIModelChange 成批改模型的一项;nil 的不动。
type AIModelChange struct {
	Model    string
	Enabled  *bool
	Name     *string
	Override *AIModelMeta // 给了就整份替换
	Delete   bool
}

// normalizeOverride 手改资料的校验。
func normalizeOverride(o *AIModelMeta) error {
	if o.Context != nil && (*o.Context <= 0 || *o.Context > 100_000_000) {
		return errf("INVALID_INPUT", "上下文长度不对")
	}
	if o.Output != nil && (*o.Output <= 0 || *o.Output > 100_000_000) {
		return errf("INVALID_INPUT", "输出上限不对")
	}
	if o.Thinking != nil {
		t := strings.ToLower(strings.TrimSpace(*o.Thinking))
		if t == "" {
			o.Thinking = nil
		} else if !tauThinking[t] {
			return errf("INVALID_INPUT", "思考档位只能是 none / minimal / low / medium / high / xhigh / max")
		} else {
			o.Thinking = &t
		}
	}
	if o.Reasoning != nil {
		if len(*o.Reasoning) > 10 {
			return errf("INVALID_INPUT", "思考档位最多 10 个")
		}
		clean := []string{}
		for _, r := range *o.Reasoning {
			r = strings.TrimSpace(r)
			if r == "" {
				continue
			}
			if len(r) > 20 {
				return errf("INVALID_INPUT", "思考档位名太长")
			}
			clean = append(clean, r)
		}
		o.Reasoning = &clean
	}
	if p := o.Price; p != nil {
		for _, v := range []*float64{p.In, p.Out, p.Cache} {
			if v != nil && (*v < 0 || *v > 1e6) {
				return errf("INVALID_INPUT", "价格不对")
			}
		}
		p.Currency = strings.ToUpper(strings.TrimSpace(p.Currency))
		if p.Currency == "" {
			p.Currency = "USD"
		}
		if len(p.Currency) > 8 {
			return errf("INVALID_INPUT", "币种不对")
		}
		if p.In == nil && p.Out == nil && p.Cache == nil {
			o.Price = nil
		}
	}
	return nil
}

// UpdateModels 成批改:启停、显示名、手改资料、删除。站点默认模型不能停、不能删。
func (a *AI) UpdateModels(ctx context.Context, caller, provider uuid.UUID, changes []AIModelChange) (AIProvider, error) {
	p, err := a.editable(ctx, caller, provider)
	if err != nil {
		return p, err
	}
	if len(changes) > maxAIModelRows {
		return p, errf("INVALID_INPUT", "一次最多改 %d 个", maxAIModelRows)
	}
	def, err := a.storedDefault(ctx)
	if err != nil {
		return p, err
	}
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return p, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	for _, c := range changes {
		c.Model = strings.TrimSpace(c.Model)
		isDefault := def != nil && def.ProviderID == provider && def.Model == c.Model
		if c.Delete {
			if isDefault {
				return p, errDefaultInUse(c.Model)
			}
			if _, err := tx.Exec(ctx, `DELETE FROM ai_models WHERE provider_id = $1 AND model = $2`, provider, c.Model); err != nil {
				return p, err
			}
			continue
		}
		if c.Enabled != nil && !*c.Enabled && isDefault {
			return p, errDefaultInUse(c.Model)
		}
		var name *string
		if c.Name != nil {
			n := strings.TrimSpace(*c.Name)
			if len([]rune(n)) > 100 {
				return p, errf("INVALID_INPUT", "显示名太长")
			}
			if n == c.Model {
				n = ""
			}
			name = &n
		}
		var override any
		if c.Override != nil {
			o := *c.Override
			if err := normalizeOverride(&o); err != nil {
				return p, err
			}
			override = o
		}
		tag, err := tx.Exec(ctx, `UPDATE ai_models SET
			enabled = COALESCE($3, enabled),
			display_name = COALESCE($4, display_name),
			override = CASE WHEN $5::jsonb IS NULL THEN override ELSE $5::jsonb END,
			updated_at = now()
			WHERE provider_id = $1 AND model = $2`, provider, c.Model, c.Enabled, name, override)
		if err != nil {
			return p, err
		}
		if tag.RowsAffected() == 0 {
			return p, errf("NOT_FOUND", "没有「%s」这个模型", c.Model)
		}
	}
	if err := checkModelCaps(ctx, tx, provider); err != nil {
		return p, err
	}
	if _, err := tx.Exec(ctx, `UPDATE ai_providers SET updated_at = now() WHERE id = $1`, provider); err != nil {
		return p, err
	}
	if err := tx.Commit(ctx); err != nil {
		return p, err
	}
	return a.getProvider(ctx, a.pool, provider)
}

// ReorderModels 按给的顺序排;没给的排在后面,保持原来的先后。
func (a *AI) ReorderModels(ctx context.Context, caller, provider uuid.UUID, ids []string) (AIProvider, error) {
	p, err := a.editable(ctx, caller, provider)
	if err != nil {
		return p, err
	}
	ids, err = cleanModelIDs(ids)
	if err != nil {
		return p, err
	}
	if len(ids) > maxAIModelRows {
		return p, errf("INVALID_INPUT", "一次最多排 %d 个", maxAIModelRows)
	}
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return p, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `UPDATE ai_models m SET sort = (v.ord - 1)::int
		FROM unnest($2::text[]) WITH ORDINALITY AS v(model, ord)
		WHERE m.provider_id = $1 AND m.model = v.model`, provider, ids); err != nil {
		return p, err
	}
	if _, err := tx.Exec(ctx, `UPDATE ai_models m SET sort = $3 + r.n
		FROM (SELECT model, row_number() OVER (ORDER BY sort, model)::int AS n FROM ai_models
			WHERE provider_id = $1 AND NOT (model = ANY($2))) r
		WHERE m.provider_id = $1 AND m.model = r.model`, provider, ids, len(ids)); err != nil {
		return p, err
	}
	if err := tx.Commit(ctx); err != nil {
		return p, err
	}
	return a.getProvider(ctx, a.pool, provider)
}

// MarkReviewed 看过模型页了:「新」的角标清掉。
func (a *AI) MarkReviewed(ctx context.Context, caller, provider uuid.UUID) error {
	if _, err := a.editable(ctx, caller, provider); err != nil {
		return err
	}
	_, err := a.pool.Exec(ctx, `UPDATE ai_providers SET reviewed_at = now() WHERE id = $1`, provider)
	return err
}
