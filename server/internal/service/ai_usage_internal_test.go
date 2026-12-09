package service

// doc/41:各家用量字段统一、花费公式、余额提醒线。

import (
	"encoding/json"
	"math"
	"testing"
)

func usageFrom(t *testing.T, raw string) AIUsage {
	t.Helper()
	var obj map[string]any
	if err := json.Unmarshal([]byte(raw), &obj); err != nil {
		t.Fatal(err)
	}
	return ParseUsage(obj)
}

func TestParseUsage(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want AIUsage
	}{
		{"openai 无缓存", `{"prompt_tokens":100,"completion_tokens":20}`, AIUsage{Input: 100, Output: 20}},
		{"openai 缓存", `{"prompt_tokens":1000,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":800}}`, AIUsage{Input: 1000, CacheRead: 800, Output: 20}},
		{"deepseek", `{"prompt_tokens":1000,"completion_tokens":5,"prompt_cache_hit_tokens":900,"prompt_cache_miss_tokens":100}`, AIUsage{Input: 1000, CacheRead: 900, Output: 5}},
		{"responses", `{"input_tokens":500,"output_tokens":7,"input_tokens_details":{"cached_tokens":300}}`, AIUsage{Input: 500, CacheRead: 300, Output: 7}},
		// Anthropic 的 input_tokens 不含缓存:输入要补上缓存读、缓存写
		{"anthropic", `{"input_tokens":10,"cache_read_input_tokens":1000,"cache_creation_input_tokens":200,"output_tokens":30}`, AIUsage{Input: 1210, CacheRead: 1000, CacheWrite: 200, Output: 30}},
		{"anthropic 只有输出(message_delta)", `{"output_tokens":40}`, AIUsage{Output: 40}},
		// prompt_tokens 的写法本来就含缓存,即使也带了 Anthropic 的字段也不再加
		{"中转的 claude", `{"prompt_tokens":1210,"completion_tokens":30,"cache_read_input_tokens":1000}`, AIUsage{Input: 1210, Output: 30}},
		{"google", `{"promptTokenCount":800,"candidatesTokenCount":50,"thoughtsTokenCount":100,"cachedContentTokenCount":600}`, AIUsage{Input: 800, CacheRead: 600, Output: 150}},
		{"kimi", `{"prompt_tokens":300,"completion_tokens":3,"cached_tokens":200}`, AIUsage{Input: 300, CacheRead: 200, Output: 3}},
		// 缓存比输入还多的怪数:压到不超过输入
		{"缓存超过输入", `{"prompt_tokens":100,"completion_tokens":1,"prompt_tokens_details":{"cached_tokens":500}}`, AIUsage{Input: 100, CacheRead: 100, Output: 1}},
		{"空", `{}`, AIUsage{}},
	}
	for _, c := range cases {
		if got := usageFrom(t, c.raw); got != c.want {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}
	// 流式:同一个数出现多次取最大
	var u AIUsage
	u.Max(usageFrom(t, `{"input_tokens":10,"cache_read_input_tokens":1000,"output_tokens":1}`))
	u.Max(usageFrom(t, `{"output_tokens":40}`))
	if u != (AIUsage{Input: 1010, CacheRead: 1000, Output: 40}) {
		t.Errorf("merged stream: %+v", u)
	}
}

func f64(v float64) *float64 { return &v }

func TestUsageCost(t *testing.T) {
	near := func(a, b float64) bool { return math.Abs(a-b) < 1e-9 }
	// 输入 1、缓存 0.1、输出 2(每百万):100 万输入里 80 万命中
	p := &AIPrice{In: f64(1), Out: f64(2), Cache: f64(0.1), Currency: "usd"}
	c, cur := usageCost(p, AIUsage{Input: 1_000_000, CacheRead: 800_000, Output: 500_000})
	if c == nil || !near(*c, 0.2+0.08+1) || cur != "USD" {
		t.Fatalf("with cache: %v %s", c, cur)
	}
	// 没有缓存价:缓存按输入价;缓存写没有价也按输入价
	c, _ = usageCost(&AIPrice{In: f64(1), Out: f64(2)}, AIUsage{Input: 1_000_000, CacheRead: 500_000, CacheWrite: 100_000, Output: 0})
	if c == nil || !near(*c, 1) {
		t.Fatalf("no cache price: %v", c)
	}
	// 缓存写价
	c, _ = usageCost(&AIPrice{In: f64(3), Out: f64(15), Cache: f64(0.3), CacheWrite: f64(3.75)}, AIUsage{Input: 1_210, CacheRead: 1_000, CacheWrite: 200, Output: 30})
	if c == nil || !near(*c, (10*3+1000*0.3+200*3.75+30*15)/1e6) {
		t.Fatalf("cache write: %v", c)
	}
	// 缺输入价或输出价:算不了
	if c, cur := usageCost(&AIPrice{In: f64(1)}, AIUsage{Input: 1}); c != nil || cur != "" {
		t.Fatalf("partial price: %v %q", c, cur)
	}
	if c, _ := usageCost(nil, AIUsage{Input: 1}); c != nil {
		t.Fatalf("nil price: %v", c)
	}
}

func TestBalanceAlertLine(t *testing.T) {
	bal := func(amount float64, cur string) *AIBalance { return &AIBalance{Amount: &amount, Currency: cur} }
	p := &AIProvider{Balance: bal(4.25, "CNY")}
	if l := BalanceAlertLine(p); l == nil || *l != 10 || !BalanceLow(p) {
		t.Fatalf("CNY default: %v %v", l, BalanceLow(p))
	}
	p = &AIProvider{Balance: bal(4.97, "USD")}
	if l := BalanceAlertLine(p); l == nil || *l != 2 || BalanceLow(p) {
		t.Fatalf("USD default: %v %v", l, BalanceLow(p))
	}
	// 别的币种默认不提醒;自己设了就按自己的
	p = &AIProvider{Balance: bal(1, "EUR")}
	if BalanceAlertLine(p) != nil || BalanceLow(p) {
		t.Fatal("EUR has no default")
	}
	p.BalanceAlert = f64(5)
	if !BalanceLow(p) {
		t.Fatal("custom line")
	}
	// 0 = 不提醒
	p = &AIProvider{Balance: bal(0.1, "USD"), BalanceAlert: f64(0)}
	if BalanceAlertLine(p) != nil || BalanceLow(p) {
		t.Fatal("0 means off")
	}
	// 不限额、不知道余额:不算
	p = &AIProvider{Balance: &AIBalance{Unlimited: true, Amount: f64(0), Currency: "USD"}}
	if BalanceLow(p) {
		t.Fatal("unlimited")
	}
	if BalanceLow(&AIProvider{}) {
		t.Fatal("no balance")
	}
	if moneyText(4.25, "CNY") != "¥4.25" || moneyText(2, "USD") != "$2" || moneyText(12.345, "EUR") != "12.35 EUR" {
		t.Fatalf("money text: %s %s %s", moneyText(4.25, "CNY"), moneyText(2, "USD"), moneyText(12.345, "EUR"))
	}
}
