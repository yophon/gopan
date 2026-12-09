package service_test

// 健康与自动停用(doc/40):确定是 key 或钱的问题才停,停了通知(站点的给管理员,自己的给本人),不重复通知;
// 限流、5xx、连不上只记上次出错。

import (
	"errors"
	"testing"
	"time"

	"github.com/yophon/gopan/server/internal/fetcher"
	"github.com/yophon/gopan/server/internal/service"
)

func TestAIAutoOffReason(t *testing.T) {
	cases := []struct {
		status int
		body   string
		off    bool
		reason string
	}{
		{401, `{"error":{"message":"bad"}}`, true, "key 无效或过期(401)"},
		{402, `{"error":{"message":"Insufficient Balance"}}`, true, "余额不足(402)"},
		{429, `{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}`, true, "余额不足(429)"},
		{403, `{"error":{"message":"账户余额不足,请充值"}}`, true, "余额不足(403)"},
		{400, `{"error":{"message":"Incorrect API key provided"}}`, true, "key 无效(400)"},
		{429, `{"error":{"message":"Rate limit reached, slow down"}}`, false, ""},
		{403, `{"error":{"message":"该令牌无权访问模型 x"}}`, false, ""},
		{500, `{"error":{"message":"insufficient_quota"}}`, false, ""},
		{503, `upstream overloaded`, false, ""},
		{404, `{"error":{"message":"model not found"}}`, false, ""},
	}
	for _, c := range cases {
		reason, off := service.AutoOffReason(c.status, []byte(c.body))
		if off != c.off || reason != c.reason {
			t.Errorf("%d %s: got %q %v", c.status, c.body, reason, off)
		}
	}
}

func TestAIHealthAndAutoOff(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	n := service.NewNotifier(f.pool, fetcher.Guard{}, "")
	f.ai.SetNotifier(n)
	good := "sk-good"
	site, err := f.ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: f.upURL, Models: []string{"m"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	notes := func(owner any) int {
		var c int
		if err := f.pool.QueryRow(ctx, `SELECT COALESCE(sum(count), 0) FROM notifications WHERE owner_id = $1 AND kind = 'assistant_provider_off'`, owner).Scan(&c); err != nil {
			t.Fatal(err)
		}
		return c
	}

	// 成功:记上次成功和耗时;一分钟内不重复写
	f.ai.RecordOK(ctx, site.ID, 420*time.Millisecond)
	p, _, _ := f.ai.Provider(ctx, f.boss, site.ID)
	if p.Health.LastOKAt == nil || p.Health.LatencyMs == nil || *p.Health.LatencyMs != 420 {
		t.Fatalf("ok: %+v", p.Health)
	}
	f.ai.RecordOK(ctx, site.ID, 999*time.Millisecond)
	if p, _, _ := f.ai.Provider(ctx, f.boss, site.ID); *p.Health.LatencyMs != 420 {
		t.Fatalf("ok rewritten within a minute: %d", *p.Health.LatencyMs)
	}

	// 不该停的:限流、5xx、连不上;只记上次出错
	f.ai.RecordFailure(ctx, site.ID, 429, []byte(`{"error":{"message":"Rate limit reached"}}`), nil)
	f.ai.RecordFailure(ctx, site.ID, 502, []byte(`<html>bad gateway</html>`), nil)
	f.ai.RecordFailure(ctx, site.ID, 0, nil, errors.New("dial tcp: connection refused"))
	p, _, _ = f.ai.Provider(ctx, f.boss, site.ID)
	if p.State != "on" || p.Health.LastErrorAt == nil || p.Health.LastError == "" {
		t.Fatalf("transient errors: %+v %+v", p.State, p.Health)
	}
	f.ai.RecordFailure(ctx, site.ID, 400, []byte(`{"error":{"message":"bad request: messages too long"}}`), nil)
	p, _, _ = f.ai.Provider(ctx, f.boss, site.ID)
	if p.State != "on" || p.Health.LastError != "HTTP 400:bad request: messages too long" {
		t.Fatalf("plain 400: %q %q", p.State, p.Health.LastError)
	}
	if notes(f.boss) != 0 {
		t.Fatalf("notified for transient errors")
	}

	// 欠费:自动停用、写原因、通知管理员;再来一次不重复通知
	f.ai.RecordFailure(ctx, site.ID, 402, []byte(`{"error":{"message":"Insufficient Balance"}}`), nil)
	p, _, _ = f.ai.Provider(ctx, f.boss, site.ID)
	if p.State != "auto_off" || p.StateReason != "余额不足(402)" || p.StateAt == nil {
		t.Fatalf("auto off: %+v", p)
	}
	f.ai.RecordFailure(ctx, site.ID, 401, nil, nil)
	if c := notes(f.boss); c != 1 {
		t.Fatalf("admin notifications: %d", c)
	}
	if c := notes(f.kid); c != 0 {
		t.Fatalf("non-admin notified about site provider: %d", c)
	}
	// 停了的站点服务大家看不到、转发拒绝;手动打开就恢复
	if _, err := f.ai.ProxyTarget(ctx, f.kid, site.ID); aiCode(err) != "AI_PROVIDER_OFF" {
		t.Fatalf("proxy auto-off: %v", err)
	}
	if p, err := f.ai.SetProviderState(ctx, f.boss, site.ID, true); err != nil || p.State != "on" || p.StateReason != "" {
		t.Fatalf("re-enable: %+v %v", p, err)
	}

	// 自己的服务:通知本人
	mine, err := f.ai.CreateProvider(ctx, f.kid, false, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://api.example.com/v1", Models: []string{"x"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	f.ai.RecordFailure(ctx, mine.ID, 401, []byte(`{"error":{"message":"invalid api key"}}`), nil)
	if c := notes(f.kid); c != 1 {
		t.Fatalf("owner notifications: %d", c)
	}
	var target string
	if err := f.pool.QueryRow(ctx, `SELECT target->>'kind' FROM notifications WHERE owner_id = $1 AND kind = 'assistant_provider_off'`, f.kid).Scan(&target); err != nil || target != "ASSISTANT" {
		t.Fatalf("owner notification target: %q %v", target, err)
	}
}
