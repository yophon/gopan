package service

// 余额(doc/40 三):走各家免费的查询接口,按地址的域名认;别的当成 one-api / new-api 搭的中转站,试
// /v1/dashboard/billing/subscription + /usage。只显示,不据此停用;查不了就是没有(不报错)。

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
)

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
	_, _ = a.pool.Exec(ctx, `UPDATE ai_providers SET balance = $2 WHERE id = $1`, p.ID, arg)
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
