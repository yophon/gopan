package service

// 上游列表和余额的各家写法(doc/40 三),不连库。

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"testing"
)

func TestParseModelListShapes(t *testing.T) {
	// OpenRouter:每 token 的价格字符串、输入类型、支持的参数
	or := `{"data":[{"id":"anthropic/claude-x","context_length":200000,"architecture":{"input_modalities":["text","image"]},
		"supported_parameters":["tools","reasoning","max_tokens"],"pricing":{"prompt":"0.000003","completion":"0.000015","input_cache_read":"0.0000003"},
		"top_provider":{"max_completion_tokens":64000}}]}`
	items, next, ok := parseModelList("openai", []byte(or))
	if !ok || next != "" || len(items) != 1 {
		t.Fatalf("openrouter: %v %q %v", items, next, ok)
	}
	m := items[0].Meta
	if items[0].ID != "anthropic/claude-x" || *m.Context != 200000 || *m.Output != 64000 || !*m.Vision || !*m.Tools ||
		!slices.Equal(*m.Reasoning, []string{"on"}) || *m.Price.In != 3 || *m.Price.Out != 15 || *m.Price.Cache != 0.3 {
		t.Fatalf("openrouter meta: %+v %+v", m, m.Price)
	}

	// Google:去掉 models/ 前缀,只留能对话的;翻页
	g := `{"models":[{"name":"models/gemini-x","inputTokenLimit":1048576,"outputTokenLimit":65536,"supportedGenerationMethods":["generateContent","countTokens"],"thinking":true},
		{"name":"models/embedding-x","supportedGenerationMethods":["embedContent"]}],"nextPageToken":"p2"}`
	items, next, ok = parseModelList("google", []byte(g))
	if !ok || next != "p2" || len(items) != 1 || items[0].ID != "gemini-x" || *items[0].Meta.Context != 1048576 || *items[0].Meta.Output != 65536 ||
		!slices.Equal(*items[0].Meta.Reasoning, []string{"on"}) {
		t.Fatalf("google: %+v %q", items, next)
	}

	// Anthropic:max_tokens 是输出上限;翻页看 has_more / last_id
	a := `{"data":[{"id":"claude-y","type":"model","max_input_tokens":200000,"max_tokens":32000}],"has_more":true,"last_id":"claude-y"}`
	items, next, ok = parseModelList("anthropic", []byte(a))
	if !ok || next != "claude-y" || *items[0].Meta.Context != 200000 || *items[0].Meta.Output != 32000 {
		t.Fatalf("anthropic: %+v %q", items, next)
	}
	// OpenAI 兼容里 max_tokens 不当输出上限(含义不一)
	items, _, _ = parseModelList("openai", []byte(`{"data":[{"id":"z","max_tokens":4096}]}`))
	if items[0].Meta.Output != nil {
		t.Fatalf("openai max_tokens taken as output: %v", *items[0].Meta.Output)
	}

	// Refuseless:reasoning_efforts 去掉 off;每百万的价格
	rf := `{"data":[{"id":"glm","vision":false,"context_length":1048576,"max_output_tokens":131072,"reasoning_efforts":["off","low","high","max"],
		"pricing":{"currency":"USD","input_per_m":1,"cached_input_per_m":0.15,"output_per_m":2}}]}`
	items, _, _ = parseModelList("openai", []byte(rf))
	m = items[0].Meta
	if *m.Vision || !slices.Equal(*m.Reasoning, []string{"low", "high", "max"}) || *m.Price.Cache != 0.15 || m.Tools != nil {
		t.Fatalf("refuseless meta: %+v", m)
	}

	// 只有 id 的(DeepSeek 官方)和直接一个数组
	items, _, ok = parseModelList("openai", []byte(`{"object":"list","data":[{"id":"deepseek-chat","object":"model","owned_by":"deepseek"}]}`))
	if !ok || !items[0].Meta.empty() {
		t.Fatalf("bare list: %+v", items)
	}
	if items, _, ok := parseModelList("openai", []byte(`["a","b"]`)); !ok || len(items) != 2 {
		t.Fatalf("array list: %+v", items)
	}
	if _, _, ok := parseModelList("openai", []byte(`<html>nope</html>`)); ok {
		t.Fatal("html parsed as list")
	}
}

func TestModeMeta(t *testing.T) {
	tr, fa := true, false
	c1, c2 := int64(200000), int64(100000)
	r1 := []string{"low", "high"}
	got := modeMeta([]AIModelMeta{
		{Tools: &tr, Context: &c1, Reasoning: &r1, Price: &AIPrice{}},
		{Tools: &tr, Context: &c1},
		{Tools: &fa, Context: &c2},
	})
	if !*got.Tools || *got.Context != 200000 || !slices.Equal(*got.Reasoning, r1) || got.Price != nil || got.Vision != nil {
		t.Fatalf("mode: %+v", got)
	}
}

// 所有请求都送到本机假服务,路径照原样(按域名认的那几家走的是真分支)。
type rewrite struct{ target *url.URL }

func (r rewrite) RoundTrip(req *http.Request) (*http.Response, error) {
	req = req.Clone(req.Context())
	req.Header.Set("X-Orig-Host", req.URL.Host)
	req.URL.Scheme, req.URL.Host = r.target.Scheme, r.target.Host
	return http.DefaultTransport.RoundTrip(req)
}

func TestQueryBalanceShapes(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer k" {
			w.WriteHeader(401)
			return
		}
		body := map[string]string{
			"api.deepseek.com/user/balance":                           `{"is_available":true,"balance_infos":[{"currency":"CNY","total_balance":"110.00","granted_balance":"10.00","topped_up_balance":"100.00"}]}`,
			"api.moonshot.cn/v1/users/me/balance":                     `{"code":0,"data":{"available_balance":49.58894,"voucher_balance":46.58893,"cash_balance":3.00001},"status":true}`,
			"api.siliconflow.cn/v1/user/info":                         `{"code":20000,"data":{"balance":"0.88","chargeBalance":"88.00","totalBalance":"88.88"}}`,
			"openrouter.ai/api/v1/credits":                            `{"data":{"total_credits":20,"total_usage":7.5}}`,
			"api.refuseless.com/v1/credits":                           `{"object":"credits","balance":5,"reserved":0,"available":4.5,"unit":"usd"}`,
			"relay.example.com/api/v1/dashboard/billing/subscription": `{"hard_limit_usd":10}`,
			"relay.example.com/api/v1/dashboard/billing/usage":        `{"total_usage":250}`,
		}[r.Header.Get("X-Orig-Host")+r.URL.Path]
		if body == "" {
			w.WriteHeader(404)
			return
		}
		_, _ = io.WriteString(w, body)
	}))
	defer srv.Close()
	target, _ := url.Parse(srv.URL)
	a := &AI{openClient: &http.Client{Transport: rewrite{target}}}
	cases := []struct {
		base      string
		amount    float64
		used      float64
		currency  string
		hasAmount bool
	}{
		{"https://api.deepseek.com/v1", 110, -1, "CNY", true},
		{"https://api.moonshot.cn/v1", 49.58894, -1, "CNY", true},
		{"https://api.siliconflow.cn/v1", 88.88, -1, "CNY", true},
		{"https://openrouter.ai/api/v1", 12.5, 7.5, "USD", true},
		{"https://api.refuseless.com/v1", 4.5, -1, "USD", true},
		// 中转站:地址里的前缀保留,只去掉结尾的 /v1
		{"https://relay.example.com/api/v1", 7.5, 2.5, "USD", true},
	}
	for _, c := range cases {
		p := &AIProvider{Kind: "openai", BaseURL: c.base}
		b := a.queryBalance(context.Background(), p, "k")
		if b == nil || b.Amount == nil || *b.Amount != c.amount || b.Currency != c.currency || (c.used >= 0 && (b.Used == nil || *b.Used != c.used)) {
			t.Errorf("%s: %+v", c.base, b)
		}
	}
	// 查不了:没有
	if b := a.queryBalance(context.Background(), &AIProvider{Kind: "openai", BaseURL: "https://unknown.example.com/v1"}, "k"); b != nil {
		t.Errorf("unknown host: %+v", b)
	}
}
