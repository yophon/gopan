package service

// 余额(doc/40 三):走各家免费的查询接口,按地址的域名认;别的当成 one-api / new-api 搭的中转站,试
// /v1/dashboard/billing/subscription + /usage。不据此停用;查不了就是没有(不报错)。
// 低于提醒线时提醒一次(doc/41),回到线上再掉下去才再提醒。

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

// 余额提醒线的默认值(doc/41):按币种;别的币种默认不提醒
var defaultBalanceAlert = map[string]float64{"CNY": 10, "USD": 2}

// BalanceAlertLine 生效的提醒线:自己设的(0 = 不提醒),没设按币种默认;不提醒为 nil。
func BalanceAlertLine(p *AIProvider) *float64 {
	if p.BalanceAlert != nil {
		if *p.BalanceAlert <= 0 {
			return nil
		}
		v := *p.BalanceAlert
		return &v
	}
	if p.Balance == nil {
		return nil
	}
	if v, ok := defaultBalanceAlert[strings.ToUpper(p.Balance.Currency)]; ok {
		return &v
	}
	return nil
}

// BalanceLow 余额低于提醒线(不限额的 key、不知道余额的都不算)。
func BalanceLow(p *AIProvider) bool {
	b := p.Balance
	if b == nil || b.Unlimited || b.Amount == nil {
		return false
	}
	line := BalanceAlertLine(p)
	return line != nil && *b.Amount < *line
}

// moneyText 「¥4.25」「$2」「12.5 EUR」
func moneyText(v float64, currency string) string {
	n := strconv.FormatFloat(math.Round(v*100)/100, 'f', -1, 64)
	switch strings.ToUpper(currency) {
	case "CNY":
		return "¥" + n
	case "USD":
		return "$" + n
	}
	return n + " " + currency
}

// checkBalanceAlert 按存着的余额判断:低于提醒线、还没提醒过 → 记下并通知;回到线上 → 清掉,下次再掉下去再提醒。
func (a *AI) checkBalanceAlert(ctx context.Context, p *AIProvider) {
	if p.Balance == nil {
		return // 不知道余额,不改提醒状态
	}
	if !BalanceLow(p) {
		_, _ = a.pool.Exec(ctx, `UPDATE ai_providers SET balance_alerted_at = NULL WHERE id = $1 AND balance_alerted_at IS NOT NULL`, p.ID)
		return
	}
	var owner *uuid.UUID
	var name string
	if err := a.pool.QueryRow(ctx, `UPDATE ai_providers SET balance_alerted_at = now()
		WHERE id = $1 AND balance_alerted_at IS NULL RETURNING owner_id, name`, p.ID).Scan(&owner, &name); err != nil {
		return // 已经提醒过
	}
	line := BalanceAlertLine(p)
	slog.Info("ai balance low", "provider", p.ID, "amount", *p.Balance.Amount)
	ev := Event{
		Kind: EvAssistantBalanceLow, Level: LvWarn,
		Title: fmt.Sprintf("模型服务「%s」余额不足", name),
		Body: fmt.Sprintf("只剩 %s(低于 %s)。充值后不用管,余额回到线上会自动恢复提醒。",
			moneyText(*p.Balance.Amount, p.Balance.Currency), moneyText(*line, p.Balance.Currency)),
		GroupKey: EvAssistantBalanceLow + ":" + p.ID.String(),
	}
	if owner == nil {
		ev.Target = &Target{Kind: TgAdmin}
		a.notify.NotifyAdmins(ctx, ev)
		return
	}
	ev.Target = &Target{Kind: TgAssistant}
	a.notify.Notify(ctx, *owner, ev)
}

// RefreshBalance 查余额,存进 ai_providers.balance(查不了存空)。
func (a *AI) RefreshBalance(ctx context.Context, caller, id uuid.UUID) (AIProvider, error) {
	p, err := a.editable(ctx, caller, id)
	if err != nil {
		return p, err
	}
	a.refreshBalance(ctx, &p)
	return a.getProvider(ctx, a.pool, id)
}

func (a *AI) refreshBalance(ctx context.Context, p *AIProvider) {
	key, err := a.providerSecret(ctx, p.ID)
	if err != nil || key == "" {
		return
	}
	ctx2, cancel := context.WithTimeout(ctx, 30*time.Second)
	b := a.queryBalance(ctx2, p, key)
	cancel()
	var arg any
	if b != nil {
		b.At = time.Now().UTC()
		arg = b
	}
	if _, err := a.pool.Exec(ctx, `UPDATE ai_providers SET balance = $2, balance_checked_at = now() WHERE id = $1`, p.ID, arg); err != nil {
		return
	}
	p.Balance = b
	if b != nil {
		a.checkBalanceAlert(ctx, p)
	}
}

func (a *AI) getJSON(ctx context.Context, p *AIProvider, u, key string) map[string]any {
	r, err := send(ctx, a.clientFor(p), http.MethodGet, u, "openai", key, nil, 1<<20)
	if err != nil || r.status != http.StatusOK {
		return nil
	}
	var v map[string]any
	if json.Unmarshal(r.body, &v) != nil {
		return nil
	}
	return v
}

func fnum(v any) (float64, bool) { return numOf(v) }

func fptr(f float64) *float64 { return &f }

// queryBalance 按域名走各家的接口(格式见 doc/40 三的表)。
func (a *AI) queryBalance(ctx context.Context, p *AIProvider, key string) *AIBalance {
	u, err := url.Parse(p.BaseURL)
	if err != nil {
		return nil
	}
	origin := u.Scheme + "://" + u.Host
	host := strings.ToLower(u.Hostname())
	switch {
	case host == "api.deepseek.com":
		v := a.getJSON(ctx, p, origin+"/user/balance", key)
		infos, _ := v["balance_infos"].([]any)
		for _, x := range infos {
			m, _ := x.(map[string]any)
			if f, ok := fnum(m["total_balance"]); ok {
				cur, _ := m["currency"].(string)
				return &AIBalance{Amount: fptr(f), Currency: strings.ToUpper(orStr(cur, "CNY"))}
			}
		}
		return nil
	case host == "api.moonshot.cn" || host == "api.moonshot.ai":
		v := a.getJSON(ctx, p, origin+"/v1/users/me/balance", key)
		if f, ok := fnum(digAny(v, "data", "available_balance")); ok {
			cur := "CNY"
			if host == "api.moonshot.ai" {
				cur = "USD"
			}
			return &AIBalance{Amount: fptr(f), Currency: cur}
		}
		return nil
	case host == "api.siliconflow.cn" || host == "api.siliconflow.com":
		v := a.getJSON(ctx, p, origin+"/v1/user/info", key)
		if f, ok := fnum(digAny(v, "data", "totalBalance")); ok {
			cur := "CNY"
			if host == "api.siliconflow.com" {
				cur = "USD"
			}
			return &AIBalance{Amount: fptr(f), Currency: cur}
		}
		return nil
	case host == "openrouter.ai":
		v := a.getJSON(ctx, p, origin+"/api/v1/credits", key)
		total, ok1 := fnum(digAny(v, "data", "total_credits"))
		used, ok2 := fnum(digAny(v, "data", "total_usage"))
		if ok1 && ok2 {
			return &AIBalance{Amount: fptr(total - used), Used: fptr(used), Currency: "USD"}
		}
		return nil
	case host == "api.refuseless.com":
		v := a.getJSON(ctx, p, origin+"/v1/credits", key)
		f, ok := fnum(v["available"])
		if !ok {
			f, ok = fnum(v["balance"])
		}
		if ok {
			cur, _ := v["unit"].(string)
			return &AIBalance{Amount: fptr(f), Currency: strings.ToUpper(orStr(cur, "USD"))}
		}
		return nil
	}
	return a.oneAPIBalance(ctx, p, u, key)
}

// oneAPIBalance one-api / new-api:hard_limit_usd = 剩余 + 已用,usage 的 total_usage 是美分;
// hard_limit ≥ 1e7 是不限额的 key(它们给 1 亿)。地址里的前缀保留,只去掉结尾的 /v1。
func (a *AI) oneAPIBalance(ctx context.Context, p *AIProvider, u *url.URL, key string) *AIBalance {
	prefix := u.Scheme + "://" + u.Host + strings.TrimSuffix(strings.TrimRight(u.Path, "/"), "/v1")
	sub := a.getJSON(ctx, p, prefix+"/v1/dashboard/billing/subscription", key)
	hard, ok := fnum(sub["hard_limit_usd"])
	if !ok {
		return nil
	}
	usage := a.getJSON(ctx, p, prefix+"/v1/dashboard/billing/usage", key)
	cents, ok := fnum(usage["total_usage"])
	if !ok {
		return nil
	}
	used := cents / 100
	if hard >= 1e7 {
		return &AIBalance{Used: fptr(used), Currency: "USD", Unlimited: true}
	}
	return &AIBalance{Amount: fptr(hard - used), Used: fptr(used), Currency: "USD"}
}

func orStr(s, def string) string {
	if strings.TrimSpace(s) == "" {
		return def
	}
	return s
}
