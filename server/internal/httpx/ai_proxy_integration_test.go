package httpx_test

import (
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/fetcher"
	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

// 真转发:站点提供的服务(本机假上游)换上真 key、去掉客户端的认证、流式回写并记账;
// 自己的服务指向本机被挡;看不到别人的服务。
func TestAIProxyRoundTrip(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	secret := []byte("test-secret-test-secret-test-secret")
	auth := service.NewAuth(q, secret, 15*time.Minute, 14*24*time.Hour, true, 1<<30)
	admin := service.NewAdmin(q, 1<<30)
	ai := service.NewAI(pool, admin, secret)
	boss, err := auth.Register(ctx, "boss", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, boss.User.ID); err != nil {
		t.Fatal(err)
	}
	kid, err := auth.Register(ctx, "kid", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}

	var gotAuth, gotPath, gotBody string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth, gotPath = r.Header.Get("Authorization"), r.URL.Path
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.Header().Set("Content-Type", "text/event-stream")
		fl := w.(http.Flusher)
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\n\n")
		fl.Flush()
		_, _ = io.WriteString(w, "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":10,\"completion_tokens\":5}}\n\ndata: [DONE]\n\n")
	}))
	t.Cleanup(upstream.Close)

	key := "sk-real"
	site, err := ai.CreateProvider(ctx, boss.User.ID, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: upstream.URL + "/v1", Models: []string{"m"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	mine, err := ai.CreateProvider(ctx, kid.User.ID, false, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://127.0.0.1:1", Models: []string{"m"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("POST /api/ai/{provider}/{path...}", httpx.AIProxyHandler(auth, ai, fetcher.Guard{}))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)

	post := func(token, provider, path string) *http.Response {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/ai/"+provider+"/"+path, strings.NewReader(`{"model":"m","stream":true,"messages":[]}`))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { resp.Body.Close() })
		return resp
	}

	resp := post(kid.AccessToken, site.ID.String(), "chat/completions")
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 || !strings.Contains(string(body), "你好") || resp.Header.Get("X-Accel-Buffering") != "no" {
		t.Fatalf("proxy: %d %s", resp.StatusCode, body)
	}
	if gotAuth != "Bearer sk-real" || gotPath != "/v1/chat/completions" || !strings.Contains(gotBody, `"include_usage":true`) {
		t.Fatalf("upstream saw auth=%q path=%q body=%s", gotAuth, gotPath, gotBody)
	}
	usage, err := ai.Usage(ctx, kid.User.ID)
	if err != nil || len(usage) != 1 || usage[0].InputTokens != 10 || usage[0].OutputTokens != 5 {
		t.Fatalf("usage: %+v %v", usage, err)
	}

	if r := post(kid.AccessToken, site.ID.String(), "models"); r.StatusCode != http.StatusNotFound {
		t.Fatalf("non-chat path: %d", r.StatusCode)
	}
	if r := post(kid.AccessToken, mine.ID.String(), "chat/completions"); r.StatusCode != http.StatusBadGateway {
		t.Fatalf("own provider to loopback: %d", r.StatusCode)
	}
	if r := post(boss.AccessToken, mine.ID.String(), "chat/completions"); r.StatusCode != http.StatusNotFound {
		t.Fatalf("other's provider: %d", r.StatusCode)
	}
	if r := post("bogus", site.ID.String(), "chat/completions"); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("no login: %d", r.StatusCode)
	}
}

// doc/40:只转启用着的模型;用量按模型记;成功记健康;上游说 key 不对就自动停用,之后直接拒绝。
func TestAIProxyModelsHealthAutoOff(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	secret := []byte("test-secret-test-secret-test-secret")
	auth := service.NewAuth(q, secret, 15*time.Minute, 14*24*time.Hour, true, 1<<30)
	admin := service.NewAdmin(q, 1<<30)
	ai := service.NewAI(pool, admin, secret)
	boss, err := auth.Register(ctx, "boss", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, boss.User.ID); err != nil {
		t.Fatal(err)
	}
	var calls int
	revoked := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if revoked {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, `{"error":{"message":"Incorrect API key provided","code":"invalid_api_key"}}`)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"choices":[{"message":{"content":"ok"}}],"usage":{"prompt_tokens":3,"completion_tokens":2}}`)
	}))
	t.Cleanup(upstream.Close)
	key := "sk-real"
	site, err := ai.CreateProvider(ctx, boss.User.ID, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: upstream.URL + "/v1", Models: []string{"on-model"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ai.AddModels(ctx, boss.User.ID, site.ID, []string{"off-model"}); err != nil {
		t.Fatal(err)
	}
	off := false
	if _, err := ai.UpdateModels(ctx, boss.User.ID, site.ID, []service.AIModelChange{{Model: "off-model", Enabled: &off}}); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("POST /api/ai/{provider}/{path...}", httpx.AIProxyHandler(auth, ai, fetcher.Guard{}))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	post := func(model string) (int, string) {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/ai/"+site.ID.String()+"/chat/completions", strings.NewReader(`{"model":"`+model+`","messages":[]}`))
		req.Header.Set("Authorization", "Bearer "+boss.AccessToken)
		req.Header.Set("Content-Type", "application/json")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(b)
	}

	// 没启用的、不认识的模型:不转
	for _, m := range []string{"off-model", "who-knows", ""} {
		if code, body := post(m); code != http.StatusBadRequest || !strings.Contains(body, "AI_MODEL_OFF") {
			t.Fatalf("model %q: %d %s", m, code, body)
		}
	}
	if calls != 0 {
		t.Fatalf("upstream called for disabled models: %d", calls)
	}
	// 启用的:转,按模型记用量,记健康
	if code, body := post("on-model"); code != 200 {
		t.Fatalf("enabled model: %d %s", code, body)
	}
	rows, err := ai.UsageReport(ctx, boss.User.ID, site.ID, 1)
	if err != nil || len(rows) != 1 || rows[0].Model != "on-model" || rows[0].InputTokens != 3 || rows[0].OutputTokens != 2 {
		t.Fatalf("usage by model: %+v %v", rows, err)
	}
	p, _, _ := ai.Provider(ctx, boss.User.ID, site.ID)
	if p.Health.LastOKAt == nil || p.Health.LatencyMs == nil {
		t.Fatalf("health after ok: %+v", p.Health)
	}
	// 上游说 key 不对:原样回给客户端,服务自动停用;下一次直接拒绝,不再打上游
	revoked = true
	if code, _ := post("on-model"); code != http.StatusUnauthorized {
		t.Fatalf("upstream 401 passed through: %d", code)
	}
	p, _, _ = ai.Provider(ctx, boss.User.ID, site.ID)
	if p.State != "auto_off" || p.StateReason != "key 无效或过期(401)" || p.Health.LastErrorAt == nil {
		t.Fatalf("auto off: %+v", p)
	}
	before := calls
	if code, body := post("on-model"); code != http.StatusBadRequest || !strings.Contains(body, "AI_PROVIDER_OFF") || calls != before {
		t.Fatalf("after auto off: %d %s calls=%d", code, body, calls-before)
	}
}

// doc/41:转发记账按当时价格存花费(含缓存);带 X-Gopan-Conversation 的累计进那段对话(别人的不算);
// 服务器上运行的从凭证里知道是哪段对话。
func TestAIProxyConversationCost(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	secret := []byte("test-secret-test-secret-test-secret")
	auth := service.NewAuth(q, secret, 15*time.Minute, 14*24*time.Hour, true, 1<<30)
	admin := service.NewAdmin(q, 1<<30)
	ai := service.NewAI(pool, admin, secret)
	boss, err := auth.Register(ctx, "boss", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, boss.User.ID); err != nil {
		t.Fatal(err)
	}
	kid, err := auth.Register(ctx, "kid", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"choices":[{"message":{"content":"ok"}}],"usage":{"prompt_tokens":1000000,"completion_tokens":0,"prompt_tokens_details":{"cached_tokens":500000}}}`)
	}))
	t.Cleanup(upstream.Close)
	key := "sk-real"
	site, err := ai.CreateProvider(ctx, boss.User.ID, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: upstream.URL + "/v1", Models: []string{"m"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	// 输入 2、缓存 0.2(每百万):100 万输入里 50 万命中 → 1 + 0.1 = 1.1 USD
	two, cache := 2.0, 0.2
	out := 1.0
	if _, err := ai.UpdateModels(ctx, boss.User.ID, site.ID, []service.AIModelChange{{Model: "m",
		Override: &service.AIModelMeta{Price: &service.AIPrice{In: &two, Out: &out, Cache: &cache, Currency: "USD"}}}}); err != nil {
		t.Fatal(err)
	}
	chats := service.NewAIChats(pool)
	conv, err := chats.Create(ctx, kid.User.ID, "kid 的", &site.ID, "m")
	if err != nil {
		t.Fatal(err)
	}
	runConv, err := chats.Create(ctx, kid.User.ID, "服务器上跑的", &site.ID, "m")
	if err != nil {
		t.Fatal(err)
	}
	bossConv, err := chats.Create(ctx, boss.User.ID, "boss 的", &site.ID, "m")
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("POST /api/ai/{provider}/{path...}", httpx.AIProxyHandler(auth, ai, fetcher.Guard{}))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	post := func(token, conversation string) {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/ai/"+site.ID.String()+"/chat/completions", strings.NewReader(`{"model":"m","messages":[]}`))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		if conversation != "" {
			req.Header.Set("X-Gopan-Conversation", conversation)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != 200 {
			t.Fatalf("proxy: %d", resp.StatusCode)
		}
	}
	post(kid.AccessToken, conv.ID.String())
	post(kid.AccessToken, bossConv.ID.String()) // 别人的对话:不累计
	post(kid.AccessToken, "")                   // 没带:只记用量
	runToken, err := auth.IssueAccessFor(kid.User.ID, service.ScopeAIRunPrefix+runConv.ID.String(), uuid.Nil, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	post(runToken, bossConv.ID.String()) // 服务器上跑的:以凭证为准,头不算

	c, _ := chats.Get(ctx, kid.User.ID, conv.ID)
	if c.InputTokens != 1_000_000 || c.CachedTokens != 500_000 || math.Abs(c.Cost["USD"]-1.1) > 1e-9 {
		t.Fatalf("conversation: %+v", c)
	}
	if r, _ := chats.Get(ctx, kid.User.ID, runConv.ID); r.InputTokens != 1_000_000 || math.Abs(r.Cost["USD"]-1.1) > 1e-9 {
		t.Fatalf("server run conversation: %+v", r)
	}
	if b, _ := chats.Get(ctx, boss.User.ID, bossConv.ID); b.InputTokens != 0 {
		t.Fatalf("other's conversation counted: %+v", b)
	}
	rows, err := ai.UsageReport(ctx, boss.User.ID, site.ID, 1)
	if err != nil || len(rows) != 1 || rows[0].Requests != 4 || rows[0].CachedTokens != 2_000_000 || rows[0].Cost == nil ||
		math.Abs(*rows[0].Cost-4.4) > 1e-9 || rows[0].Estimated || rows[0].Purpose != "chat" {
		t.Fatalf("usage: %+v %v", rows, err)
	}
}
