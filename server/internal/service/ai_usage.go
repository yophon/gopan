package service

// 助手的花费(doc/41):各家回的用量统一成「输入(含缓存)/ 缓存读 / 缓存写 / 输出」,记账那一刻按模型当时
// 生效的价格算好花费存下(旧记录没有,报表里按现价估);经服务器转发的还累计进对应的那段对话。

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// AIUsage 一次请求的用量。Input 含缓存读、缓存写的部分。
type AIUsage struct {
	Input, CacheRead, CacheWrite, Output int64
}

// Max 流式回应里同一个数会出现多次(Anthropic 的 message_start / message_delta、Google 每块都带累计值),各项取见过的最大值。
func (u *AIUsage) Max(o AIUsage) {
	u.Input = max(u.Input, o.Input)
	u.CacheRead = max(u.CacheRead, o.CacheRead)
	u.CacheWrite = max(u.CacheWrite, o.CacheWrite)
	u.Output = max(u.Output, o.Output)
}

func usageInt(obj map[string]any, keys ...string) (int64, bool) {
	if obj == nil {
		return 0, false
	}
	for _, k := range keys {
		if f, ok := numOf(obj[k]); ok && f >= 0 {
			return int64(f), true
		}
	}
	return 0, false
}

func usageSub(obj map[string]any, key string) map[string]any {
	m, _ := obj[key].(map[string]any)
	return m
}

// ParseUsage 从一个用量对象里取(doc/41 二的表):OpenAI 兼容与 Responses 的 usage、Anthropic 的 usage、
// Google 的 usageMetadata。认不出缓存字段的当没有缓存。
func ParseUsage(obj map[string]any) AIUsage {
	var u AIUsage
	u.Input, _ = usageInt(obj, "prompt_tokens", "input_tokens", "promptTokenCount")
	u.Output, _ = usageInt(obj, "completion_tokens", "output_tokens", "candidatesTokenCount")
	// Google:思考用掉的 token 不在 candidatesTokenCount 里,按输出价计费
	if t, ok := usageInt(obj, "thoughtsTokenCount"); ok {
		u.Output += t
	}
	for _, v := range []int64{
		first(usageInt(usageSub(obj, "prompt_tokens_details"), "cached_tokens")), // OpenAI 兼容
		first(usageInt(usageSub(obj, "input_tokens_details"), "cached_tokens")),  // OpenAI Responses
		first(usageInt(obj, "prompt_cache_hit_tokens")),                          // DeepSeek
		first(usageInt(obj, "cachedContentTokenCount")),                          // Google
		first(usageInt(obj, "cached_tokens")),                                    // Kimi(待核实)
	} {
		u.CacheRead = max(u.CacheRead, v)
	}
	// Anthropic:input_tokens 不含缓存读、缓存写,要加上(用 prompt_tokens 的写法本来就含)
	cr, hasCR := usageInt(obj, "cache_read_input_tokens")
	cw, hasCW := usageInt(obj, "cache_creation_input_tokens")
	if (hasCR || hasCW) && !hasKey(obj, "prompt_tokens") {
		u.Input += cr + cw
		u.CacheRead = max(u.CacheRead, cr)
		u.CacheWrite = cw
	}
	if u.CacheRead+u.CacheWrite > u.Input {
		u.CacheRead = max(0, u.Input-u.CacheWrite)
	}
	return u
}

func first(v int64, _ bool) int64 { return v }

func hasKey(obj map[string]any, k string) bool {
	_, ok := obj[k]
	return ok
}

// priceCurrency 价格的币种,大写;没写按美元(models.dev 都是美元)。
func priceCurrency(p *AIPrice) string {
	c := strings.ToUpper(strings.TrimSpace(p.Currency))
	if c == "" {
		c = "USD"
	}
	return c
}

// usageCost 花费:(输入 − 缓存读 − 缓存写)× 输入价 + 缓存读 × 缓存价 + 缓存写 × 缓存写价 + 输出 × 输出价(每百万 token);
// 缺缓存价、缓存写价用输入价;没有输入价或输出价就算不了。
func usageCost(p *AIPrice, u AIUsage) (*float64, string) {
	if p == nil || p.In == nil || p.Out == nil {
		return nil, ""
	}
	in, out := *p.In, *p.Out
	cr, cw := in, in
	if p.Cache != nil {
		cr = *p.Cache
	}
	if p.CacheWrite != nil {
		cw = *p.CacheWrite
	}
	plain := max(0, u.Input-u.CacheRead-u.CacheWrite)
	c := (float64(plain)*in + float64(u.CacheRead)*cr + float64(u.CacheWrite)*cw + float64(u.Output)*out) / 1e6
	return &c, priceCurrency(p)
}

// 用途(doc/41):每日额度只算 chat
const (
	PurposeChat       = "chat"
	PurposeTest       = "test"
	PurposeVisionText = "vision_text"
	// PurposeDescribe AI 写文件描述(doc/51)
	PurposeDescribe = "describe"
)

var aiPurposes = map[string]bool{PurposeChat: true, PurposeTest: true, PurposeVisionText: true, PurposeDescribe: true}

// AIUsageRecord 一次请求的账。
type AIUsageRecord struct {
	User, Provider uuid.UUID
	Model          string
	Purpose        string
	Usage          AIUsage
	// Conversation 记到哪段对话;不是 User 的就不记
	Conversation *uuid.UUID
}

// modelPrice 模型当时生效的价格(手改的优先);没有这个模型或没有价格为 nil。
func (a *AI) modelPrice(ctx context.Context, provider uuid.UUID, model string) (*AIPrice, error) {
	var meta, override AIModelMeta
	err := a.pool.QueryRow(ctx, `SELECT meta, override FROM ai_models WHERE provider_id = $1 AND model = $2`, provider, model).Scan(&meta, &override)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return override.over(meta).Price, nil
}

// RecordUsage 一次请求结束后记账(按天、人、服务、模型、用途);请求没拿到用量时也记一次请求数。
func (a *AI) RecordUsage(ctx context.Context, rec AIUsageRecord) error {
	if len(rec.Model) > 200 {
		rec.Model = rec.Model[:200]
	}
	if !aiPurposes[rec.Purpose] {
		rec.Purpose = PurposeChat
	}
	price, err := a.modelPrice(ctx, rec.Provider, rec.Model)
	if err != nil {
		return err
	}
	cost, currency := usageCost(price, rec.Usage)
	var cur any
	if currency != "" {
		cur = currency
	}
	u := rec.Usage
	// 这一行以前有 token 却没存花费(这版之前的旧记录,或当时没有价格),或者中途换了币种:保持没有花费,报表里整行按现价估
	if _, err := a.pool.Exec(ctx, `INSERT INTO ai_usage (user_id, provider_id, day, model, purpose, requests,
			input_tokens, output_tokens, cached_tokens, cache_write_tokens, cost, currency)
		VALUES ($1, $2, current_date, $3, $4, 1, $5, $6, $7, $8, $9, $10)
		ON CONFLICT (user_id, provider_id, day, model, purpose) DO UPDATE SET requests = ai_usage.requests + 1,
			input_tokens = ai_usage.input_tokens + EXCLUDED.input_tokens,
			output_tokens = ai_usage.output_tokens + EXCLUDED.output_tokens,
			cached_tokens = ai_usage.cached_tokens + EXCLUDED.cached_tokens,
			cache_write_tokens = ai_usage.cache_write_tokens + EXCLUDED.cache_write_tokens,
			cost = CASE
				WHEN ai_usage.cost IS NULL AND ai_usage.input_tokens + ai_usage.output_tokens > 0 THEN NULL
				WHEN ai_usage.currency IS NOT NULL AND EXCLUDED.currency IS NOT NULL AND ai_usage.currency <> EXCLUDED.currency THEN NULL
				WHEN EXCLUDED.cost IS NULL THEN ai_usage.cost
				ELSE COALESCE(ai_usage.cost, 0) + EXCLUDED.cost END,
			currency = COALESCE(ai_usage.currency, EXCLUDED.currency)`,
		rec.User, rec.Provider, rec.Model, rec.Purpose, u.Input, u.Output, u.CacheRead, u.CacheWrite, cost, cur); err != nil {
		return err
	}
	if rec.Conversation == nil {
		return nil
	}
	// 对话:按币种累计;不是这个人的对话不记
	_, err = a.pool.Exec(ctx, `UPDATE ai_conversations SET input_tokens = input_tokens + $3, output_tokens = output_tokens + $4,
		cached_tokens = cached_tokens + $5,
		cost = CASE WHEN $6::numeric IS NULL THEN cost
			ELSE jsonb_set(cost, ARRAY[$7::text], to_jsonb(COALESCE((cost ->> $7::text)::numeric, 0) + $6::numeric)) END
		WHERE id = $1 AND user_id = $2`,
		*rec.Conversation, rec.User, u.Input, u.Output, u.CacheRead, cost, currency)
	return err
}
