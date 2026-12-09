package service

// 每天的后台维护(doc/40 三)和用量报表。

import (
	"context"
	"log/slog"
	"time"

	"github.com/google/uuid"
)

// RunMaintenance 启动后先等 5 分钟,之后每小时看一次:启用着的服务里超过 24 小时没拉过模型列表的,一家一家拉,
// 顺手刷余额;models.dev 的目录过期了也刷。全是免费请求;只标记,不改启停。
func (a *AI) RunMaintenance(ctx context.Context) {
	select {
	case <-ctx.Done():
		return
	case <-time.After(5 * time.Minute):
	}
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		a.MaintainOnce(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// MaintainOnce 跑一遍维护(测试直接调)。
func (a *AI) MaintainOnce(ctx context.Context) {
	c, cancel := context.WithTimeout(ctx, 3*time.Minute)
	if err := a.RefreshCatalog(c, false); err != nil {
		slog.Warn("ai catalog", "err", err)
	}
	cancel()
	ps, err := a.queryProviders(ctx, `SELECT `+aiProviderCols+` FROM ai_providers p
		WHERE p.state = 'on' AND (p.synced_at IS NULL OR p.synced_at < now() - interval '24 hours')
		ORDER BY p.synced_at NULLS FIRST LIMIT 50`)
	if err != nil {
		slog.Warn("ai maintain", "err", err)
		return
	}
	for i := range ps {
		if ctx.Err() != nil {
			return
		}
		p := &ps[i]
		if err := a.syncProvider(ctx, p); err != nil {
			slog.Info("ai maintain sync", "provider", p.ID, "err", err)
		}
		a.refreshBalance(ctx, p)
	}
}

// AIUsageRow 用量的一行:哪天、谁、哪个模型。Cost 按模型现在的价格估,没有价格为 nil。
type AIUsageRow struct {
	Day          time.Time
	UserID       uuid.UUID
	UserName     string
	Model        string
	Requests     int32
	InputTokens  int64
	OutputTokens int64
	Cost         *float64
	Currency     string
}

// UsageReport 一家服务最近 days 天的用量:站点的管理员看所有人,自己的只有自己。
func (a *AI) UsageReport(ctx context.Context, caller, provider uuid.UUID, days int) ([]AIUsageRow, error) {
	p, err := a.editable(ctx, caller, provider)
	if err != nil {
		return nil, err
	}
	if days < 1 {
		days = 1
	}
	if days > 90 {
		days = 90
	}
	models, err := a.models(ctx, a.pool, provider, true)
	if err != nil {
		return nil, err
	}
	price := map[string]*AIPrice{}
	for _, m := range models {
		price[m.Model] = m.Effective().Price
	}
	rows, err := a.pool.Query(ctx, `SELECT u.day, u.user_id, us.username, u.model, u.requests, u.input_tokens, u.output_tokens
		FROM ai_usage u JOIN users us ON us.id = u.user_id
		WHERE u.provider_id = $1 AND u.day > current_date - $2::int AND ($3 OR u.user_id = $4)
		ORDER BY u.day DESC, us.username, u.model`, provider, days, p.Site(), caller)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AIUsageRow{}
	for rows.Next() {
		var r AIUsageRow
		if err := rows.Scan(&r.Day, &r.UserID, &r.UserName, &r.Model, &r.Requests, &r.InputTokens, &r.OutputTokens); err != nil {
			return nil, err
		}
		if pr := price[r.Model]; pr != nil && pr.In != nil && pr.Out != nil {
			c := (float64(r.InputTokens)**pr.In + float64(r.OutputTokens)**pr.Out) / 1e6
			r.Cost, r.Currency = &c, pr.Currency
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
