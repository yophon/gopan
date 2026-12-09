package service_test

// 逐个管模型(doc/40)的集成测试:检查连接、拉取、资料(上游 > models.dev,手改不被覆盖)、启停与默认保护、
// 添加与排序、试一下、余额、用量报表、后台维护、服务器上运行带模型资料。上游和 models.dev 都是本机假的。

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

// fakeUpstream OpenAI 兼容的假上游:模型列表要 key(publicList 时不要)、对话、one-api 的余额接口。
type fakeUpstream struct {
	mu         sync.Mutex
	list       []map[string]any
	publicList bool
	unlimited  bool
	listCalls  atomic.Int32
	chatCalls  atomic.Int32
	lastChat   map[string]any
}

func (f *fakeUpstream) handler(t *testing.T) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authed := r.Header.Get("Authorization") == "Bearer sk-good"
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/models":
			f.listCalls.Add(1)
			f.mu.Lock()
			public, list := f.publicList, f.list
			f.mu.Unlock()
			if !authed && !public {
				w.WriteHeader(http.StatusUnauthorized)
				_, _ = io.WriteString(w, `{"error":{"message":"Incorrect API key provided","code":"invalid_api_key"}}`)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"object": "list", "data": list})
		case r.Method == http.MethodPost && r.URL.Path == "/v1/chat/completions":
			f.chatCalls.Add(1)
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			f.mu.Lock()
			f.lastChat = body
			f.mu.Unlock()
			if body["model"] == "reasoner" && body["max_tokens"] != nil {
				w.WriteHeader(http.StatusBadRequest)
				_, _ = io.WriteString(w, `{"error":{"message":"Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead."}}`)
				return
			}
			_, _ = io.WriteString(w, `{"choices":[{"message":{"role":"assistant","content":"Hi"}}],"usage":{"prompt_tokens":8,"completion_tokens":1}}`)
		case r.URL.Path == "/v1/dashboard/billing/subscription":
			if f.unlimited {
				_, _ = io.WriteString(w, `{"object":"billing_subscription","hard_limit_usd":100000000}`)
				return
			}
			_, _ = io.WriteString(w, `{"object":"billing_subscription","hard_limit_usd":30}`)
		case r.URL.Path == "/v1/dashboard/billing/usage":
			_, _ = io.WriteString(w, `{"object":"list","total_usage":1234}`)
		default:
			t.Logf("fake upstream: unexpected %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}
}

// fakeCatalog 假的 models.dev:一家 api 和上游同域名(按域名匹配),三家都有 kimi-x(取众数)。
type fakeCatalog struct {
	api       string
	downloads atomic.Int32
	notMod    atomic.Int32
}

func (c *fakeCatalog) handler(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("If-None-Match") == `"v1"` {
		c.notMod.Add(1)
		w.WriteHeader(http.StatusNotModified)
		return
	}
	c.downloads.Add(1)
	w.Header().Set("ETag", `"v1"`)
	w.Header().Set("Content-Type", "application/json")
	data := map[string]any{
		"local": map[string]any{"name": "本机", "api": c.api, "models": map[string]any{
			// 同域名这家:m-manual 有资料(手填的模型靠它补)
			"m-manual": map[string]any{"tool_call": true, "reasoning": false, "modalities": map[string]any{"input": []string{"text"}},
				"limit": map[string]any{"context": 32000, "output": 4000}, "cost": map[string]any{"input": 0.5, "output": 1}},
		}},
		"a": map[string]any{"name": "A", "api": "https://a.example.com/v1", "models": map[string]any{
			"kimi-x": map[string]any{"tool_call": true, "reasoning": true, "reasoning_options": []any{map[string]any{"type": "effort", "values": []string{"low", "high"}}},
				"modalities": map[string]any{"input": []string{"text", "image"}}, "limit": map[string]any{"context": 200000, "output": 8000}, "cost": map[string]any{"input": 9, "output": 9}},
		}},
		"b": map[string]any{"name": "B", "api": "https://b.example.com/v1", "models": map[string]any{
			"kimi-x": map[string]any{"tool_call": true, "reasoning": true, "modalities": map[string]any{"input": []string{"text", "image"}}, "limit": map[string]any{"context": 200000, "output": 8000}},
		}},
		"c": map[string]any{"name": "C", "api": "https://c.example.com/v1", "models": map[string]any{
			"kimi-x": map[string]any{"tool_call": false, "reasoning": true, "modalities": map[string]any{"input": []string{"text"}}, "limit": map[string]any{"context": 100000}},
		}},
	}
	_ = json.NewEncoder(w).Encode(data)
}

type aiFixture struct {
	pool      *pgxpool.Pool
	ai        *service.AI
	boss, kid uuid.UUID
	up        *fakeUpstream
	upURL     string
	cat       *fakeCatalog
}

func newAIFixture(t *testing.T) aiFixture {
	pool := setup(t)
	ctx := t.Context()
	auth := newAuth(pool)
	admin := service.NewAdmin(store.New(pool), 1<<30)
	ai := service.NewAI(pool, admin, []byte("test-secret-0123456789abcdef0123"))
	boss, err := auth.Register(ctx, "boss_"+uuid.NewString()[:6], "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, boss.User.ID); err != nil {
		t.Fatal(err)
	}
	kid, err := auth.Register(ctx, "kid_"+uuid.NewString()[:6], "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	up := &fakeUpstream{}
	upSrv := httptest.NewServer(up.handler(t))
	t.Cleanup(upSrv.Close)
	cat := &fakeCatalog{api: upSrv.URL + "/v1"}
	catSrv := httptest.NewServer(http.HandlerFunc(cat.handler))
	t.Cleanup(catSrv.Close)
	ai.SetCatalogURL(catSrv.URL)
	return aiFixture{pool: pool, ai: ai, boss: boss.User.ID, kid: kid.User.ID, up: up, upURL: upSrv.URL + "/v1", cat: cat}
}

func modelByID(ms []service.AIModel, id string) *service.AIModel {
	for i := range ms {
		if ms[i].Model == id {
			return &ms[i]
		}
	}
	return nil
}

func TestAIModelsSyncAndManage(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	ai := f.ai
	good := "sk-good"
	f.up.list = []map[string]any{
		{"id": "m-up1", "context_length": 128000, "max_output_tokens": 16000, "vision": true,
			"reasoning_efforts": []string{"off", "low", "high"}, "pricing": map[string]any{"input_per_m": 1, "output_per_m": 2, "currency": "usd"}},
		{"id": "kimi-x"},
		{"id": "m-manual"},
	}

	// 检查连接:不带 id 的表单,管理员按站点服务查(本机 http 也行)
	draft := service.AIProviderInput{Name: "", Kind: "openai", BaseURL: f.upURL, Key: &good}
	res, err := ai.CheckProvider(ctx, f.boss, nil, &draft)
	if err != nil || !res.OK || res.Status != 200 || len(res.Models) != 3 || res.KeyUnverified || !strings.HasPrefix(res.Message, "通了 · 3 个模型") {
		t.Fatalf("check draft: %+v %v", res, err)
	}
	if m := modelByID(res.Models, "m-up1"); m == nil || m.Meta.Context == nil || *m.Meta.Context != 128000 || m.MetaSrc != "upstream" {
		t.Fatalf("check models carry meta: %+v", res.Models)
	}
	bad := "sk-bad"
	draft.Key = &bad
	if res, _ := ai.CheckProvider(ctx, f.boss, nil, &draft); res.OK || res.Status != 401 || res.Message != "key 不对(401)" {
		t.Fatalf("check bad key: %+v", res)
	}
	// 列表不验 key:如实说明
	f.up.mu.Lock()
	f.up.publicList = true
	f.up.mu.Unlock()
	draft.Key = &good
	if res, _ := ai.CheckProvider(ctx, f.boss, nil, &draft); !res.OK || !res.KeyUnverified || !strings.Contains(res.Message, "看不出来") {
		t.Fatalf("check public list: %+v", res)
	}
	f.up.mu.Lock()
	f.up.publicList = false
	f.up.mu.Unlock()
	// 普通用户的表单按自己的服务查:要 https
	if _, err := ai.CheckProvider(ctx, f.kid, nil, &draft); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("kid draft http: %v", err)
	}

	site, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: f.upURL, Models: []string{"m-manual"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	// 按 id 查:用存着的 key
	if res, err := ai.CheckProvider(ctx, f.boss, &site.ID, nil); err != nil || !res.OK {
		t.Fatalf("check by id: %+v %v", res, err)
	}
	if _, err := ai.CheckProvider(ctx, f.kid, &site.ID, nil); aiCode(err) != "FORBIDDEN" {
		t.Fatalf("kid checks site: %v", err)
	}

	// 拉取:新的不启用、标新;资料上游 > models.dev;目录下载一次
	p, err := ai.SyncModels(ctx, f.boss, site.ID)
	if err != nil {
		t.Fatal(err)
	}
	if p.ModelCount != 3 || p.NewModels != 2 || p.SyncedAt == nil || !slices.Equal(p.Models, []string{"m-manual"}) {
		t.Fatalf("after sync: %+v", p)
	}
	if f.cat.downloads.Load() != 1 {
		t.Fatalf("catalog downloads: %d", f.cat.downloads.Load())
	}
	ms, err := ai.ModelsFor(ctx, site.ID, true)
	if err != nil {
		t.Fatal(err)
	}
	up1, kimi, manual := modelByID(ms, "m-up1"), modelByID(ms, "kimi-x"), modelByID(ms, "m-manual")
	if up1 == nil || up1.Enabled || up1.Source != "upstream" || !up1.IsNew || up1.MetaSrc != "upstream" {
		t.Fatalf("m-up1: %+v", up1)
	}
	e := up1.Effective()
	if *e.Context != 128000 || *e.Output != 16000 || !*e.Vision || !slices.Equal(*e.Reasoning, []string{"low", "high"}) || *e.Price.In != 1 || e.Price.Currency != "USD" {
		t.Fatalf("m-up1 meta: %+v", e)
	}
	// kimi-x:上游只有 id,别家的取众数(工具 2:1 取 true,上下文 200000),别家的价格不拿
	ek := kimi.Effective()
	if kimi.MetaSrc != "models.dev" || !*ek.Tools || !*ek.Vision || *ek.Context != 200000 || ek.Price != nil {
		t.Fatalf("kimi-x meta: %+v %+v", kimi, ek)
	}
	// 手填的 m-manual:同域名那家的资料(含价格)
	em := manual.Effective()
	if !manual.Enabled || manual.Source != "manual" || *em.Context != 32000 || em.Price == nil || *em.Price.In != 0.5 {
		t.Fatalf("m-manual meta: %+v %+v", manual, em)
	}

	// 手改资料、改名、启用;再拉一次:上游资料变了,手改的不动
	ctxWin, think := int64(64000), "high"
	on := true
	name := "上一号"
	p, err = ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "m-up1", Enabled: &on, Name: &name, Override: &service.AIModelMeta{Context: &ctxWin, Thinking: &think}}})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(p.Models, []string{"m-manual", "m-up1"}) {
		t.Fatalf("enabled: %v", p.Models)
	}
	f.up.list[0]["context_length"] = 256000
	f.up.list = f.up.list[:1] // kimi-x、m-manual 上游没了
	if _, err := ai.SyncModels(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	ms, _ = ai.ModelsFor(ctx, site.ID, true)
	up1 = modelByID(ms, "m-up1")
	if up1.Name() != "上一号" || *up1.Meta.Context != 256000 || *up1.Effective().Context != 64000 || *up1.Effective().Thinking != "high" ||
		!slices.Contains(up1.Override.Keys(), "contextWindow") || up1.MissingSince != nil {
		t.Fatalf("override kept: %+v", up1)
	}
	if k := modelByID(ms, "kimi-x"); k == nil || k.MissingSince == nil {
		t.Fatalf("kimi-x should be missing: %+v", k)
	}
	if f.cat.downloads.Load() != 1 {
		t.Fatalf("catalog re-downloaded within a day: %d", f.cat.downloads.Load())
	}
	// 思考档位只收 tau 的写法
	wrong := "turbo"
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "m-up1", Override: &service.AIModelMeta{Thinking: &wrong}}}); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("bad thinking: %v", err)
	}

	// 看过了:新的角标清掉
	if err := ai.MarkReviewed(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	if p, _ := ai.SyncModels(ctx, f.boss, site.ID); p.NewModels != 0 {
		t.Fatalf("new after review: %d", p.NewModels)
	}

	// 默认模型:不能停、不能删
	if _, err := ai.SetDefaultModel(ctx, f.boss, site.ID, "kimi-x"); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("default on disabled model: %v", err)
	}
	if _, err := ai.SetDefaultModel(ctx, f.boss, site.ID, "m-up1"); err != nil {
		t.Fatal(err)
	}
	off := false
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "m-up1", Enabled: &off}}); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("disable default model: %v", err)
	}
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "m-up1", Delete: true}}); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("delete default model: %v", err)
	}
	// 停掉默认模型以外的照常;删掉一行
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "kimi-x", Delete: true}}); err != nil {
		t.Fatal(err)
	}
	if _, err := ai.UpdateModels(ctx, f.kid, site.ID, []service.AIModelChange{{Model: "m-manual", Enabled: &off}}); aiCode(err) != "FORBIDDEN" {
		t.Fatalf("kid updates site models: %v", err)
	}

	// 手动添加、排序
	p, err = ai.AddModels(ctx, f.boss, site.ID, []string{" extra-1 ", "reasoner"})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(p.Models, []string{"m-manual", "m-up1", "extra-1", "reasoner"}) {
		t.Fatalf("after add: %v", p.Models)
	}
	p, err = ai.ReorderModels(ctx, f.boss, site.ID, []string{"reasoner", "m-up1"})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(p.Models, []string{"reasoner", "m-up1", "m-manual", "extra-1"}) {
		t.Fatalf("after reorder: %v", p.Models)
	}

	// 试一下:发 hi、最多 1 个 token,记用量;推理模型不认 max_tokens 的换 max_completion_tokens 再试
	tr, err := ai.TestModel(ctx, f.boss, site.ID, "m-up1")
	if err != nil || !tr.OK || tr.Reply != "Hi" || !strings.Contains(tr.Message, "回了「Hi」") {
		t.Fatalf("test: %+v %v", tr, err)
	}
	if f.up.lastChat["max_tokens"] != float64(1) || f.up.lastChat["model"] != "m-up1" {
		t.Fatalf("test request: %v", f.up.lastChat)
	}
	before := f.up.chatCalls.Load()
	if tr, err := ai.TestModel(ctx, f.boss, site.ID, "reasoner"); err != nil || !tr.OK || f.up.chatCalls.Load()-before != 2 {
		t.Fatalf("test reasoner: %+v %v calls=%d", tr, err, f.up.chatCalls.Load()-before)
	}
	if _, err := ai.TestModel(ctx, f.boss, site.ID, "nope"); aiCode(err) != "NOT_FOUND" {
		t.Fatalf("test unknown model: %v", err)
	}

	// 用量报表:管理员看所有人;普通用户看不了站点的;价格齐的估花费
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.kid, Provider: site.ID, Model: "m-up1", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 1_000_000, Output: 500_000}}); err != nil {
		t.Fatal(err)
	}
	rows, err := ai.UsageReport(ctx, f.boss, site.ID, 30)
	if err != nil {
		t.Fatal(err)
	}
	var kidRow *service.AIUsageRow
	for i := range rows {
		if rows[i].UserID == f.kid && rows[i].Model == "m-up1" {
			kidRow = &rows[i]
		}
	}
	if kidRow == nil || kidRow.Cost == nil || *kidRow.Cost != 2 || kidRow.Currency != "USD" || kidRow.Estimated || kidRow.Purpose != "chat" || len(rows) < 3 {
		t.Fatalf("usage report: %+v", rows)
	}
	if _, err := ai.UsageReport(ctx, f.kid, site.ID, 30); aiCode(err) != "FORBIDDEN" {
		t.Fatalf("kid site report: %v", err)
	}

	// 老版本 App 改服务:给的这些启用、按这个顺序,其余停用不删;默认模型不能被拿掉
	compat := service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: f.upURL, Models: []string{"m-manual"}}
	if _, err := ai.UpdateProvider(ctx, f.boss, site.ID, compat); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("compat drops default: %v", err)
	}
	compat.Models = []string{"m-up1", "new-one"}
	p, err = ai.UpdateProvider(ctx, f.boss, site.ID, compat)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(p.Models, []string{"m-up1", "new-one"}) || p.ModelCount != 5 {
		t.Fatalf("compat update: %+v", p)
	}
	// 不给 models:模型不动
	compat.Models = nil
	if p, err := ai.UpdateProvider(ctx, f.boss, site.ID, compat); err != nil || !slices.Equal(p.Models, []string{"m-up1", "new-one"}) {
		t.Fatalf("update without models: %+v %v", p, err)
	}

	// 余额:one-api 的接口(剩余 = 总额 - 已用;不限额的 key)
	p, err = ai.RefreshBalance(ctx, f.boss, site.ID)
	if err != nil || p.Balance == nil || p.Balance.Amount == nil || *p.Balance.Amount != 30-12.34 || *p.Balance.Used != 12.34 || p.Balance.Currency != "USD" {
		t.Fatalf("balance: %+v %v", p.Balance, err)
	}
	f.up.unlimited = true
	if p, _ := ai.RefreshBalance(ctx, f.boss, site.ID); p.Balance == nil || !p.Balance.Unlimited || p.Balance.Amount != nil {
		t.Fatalf("unlimited balance: %+v", p.Balance)
	}

	// models.dev:强制刷新时带 ETag,没变就不再下
	if err := ai.RefreshCatalog(ctx, true); err != nil {
		t.Fatal(err)
	}
	if f.cat.downloads.Load() != 1 || f.cat.notMod.Load() != 1 {
		t.Fatalf("catalog etag: downloads=%d notmod=%d", f.cat.downloads.Load(), f.cat.notMod.Load())
	}

	// 后台维护:超过 24 小时没拉过的才拉
	pool := f.pool
	calls := f.up.listCalls.Load()
	ai.MaintainOnce(ctx)
	if f.up.listCalls.Load() != calls {
		t.Fatalf("maintain synced a fresh provider")
	}
	if _, err := pool.Exec(ctx, `UPDATE ai_providers SET synced_at = now() - interval '25 hours' WHERE id = $1`, site.ID); err != nil {
		t.Fatal(err)
	}
	ai.MaintainOnce(ctx)
	if f.up.listCalls.Load() != calls+1 {
		t.Fatalf("maintain didn't sync a stale provider: %d", f.up.listCalls.Load()-calls)
	}
}

// 服务器上运行:模型要启用;运行的输入带上模型资料(交给 tau)
func TestAIRunModelInfo(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	good := "sk-good"
	f.up.list = []map[string]any{{"id": "m1", "context_length": 100000, "vision": false}, {"id": "m2"}}
	site, err := f.ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: f.upURL, Models: []string{"m1"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.ai.SyncModels(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	pool := f.pool
	exe, _ := os.Executable()
	runs := service.NewAIRuns(pool, service.NewAIChats(pool), newAuth(pool), nil, nil, service.AIRunsConfig{QJS: exe})
	if _, _, err := runs.Start(ctx, f.kid, nil, "hi", "", nil, site.ID, "m2"); aiCode(err) != "AI_MODEL_OFF" {
		t.Fatalf("run on disabled model: %v", err)
	}
	run, _, err := runs.Start(ctx, f.kid, nil, "hi", "", nil, site.ID, "m1")
	if err != nil {
		t.Fatal(err)
	}
	var input map[string]any
	if err := pool.QueryRow(ctx, `SELECT input FROM ai_runs WHERE id = $1`, run.ID).Scan(&input); err != nil {
		t.Fatal(err)
	}
	info, _ := input["modelInfo"].(map[string]any)
	if info == nil || info["contextWindow"] != float64(100000) || info["vision"] != false {
		t.Fatalf("run input modelInfo: %v", input)
	}
}

// 自己的服务:拉列表、检查连接都走挡内网的客户端
func TestAIOwnProviderGuard(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	k := "sk"
	mine, err := f.ai.CreateProvider(ctx, f.kid, false, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://127.0.0.1:1/v1", Models: []string{"x"}, Key: &k})
	if err != nil {
		t.Fatal(err)
	}
	res, err := f.ai.CheckProvider(ctx, f.kid, &mine.ID, nil)
	if err != nil || res.OK || !strings.Contains(res.Message, "内网") {
		t.Fatalf("own check to loopback: %+v %v", res, err)
	}
	if _, err := f.ai.SyncModels(ctx, f.kid, mine.ID); aiCode(err) != "AI_UPSTREAM" {
		t.Fatalf("own sync to loopback: %v", err)
	}
	if _, err := f.ai.SyncModels(ctx, f.boss, mine.ID); aiCode(err) != "NOT_FOUND" {
		t.Fatalf("admin syncs someone's own provider: %v", err)
	}
}

// 有的中转站不公开模型列表(接口通、列表空):不能把模型全标成「上游没了」;以前标的清掉;检查连接说清楚(3.30.1)
func TestAISyncEmptyUpstreamList(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	ai := f.ai
	good := "sk-good"
	f.up.list = []map[string]any{{"id": "m-a"}}
	site, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "不公开列表", Kind: "openai", BaseURL: f.upURL, Models: []string{"m-a", "m-hidden"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	// 列表里只有 m-a:m-hidden 标上游没了
	if _, err := ai.SyncModels(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	ms, _ := ai.ModelsFor(ctx, site.ID, true)
	if m := modelByID(ms, "m-hidden"); m == nil || m.MissingSince == nil {
		t.Fatalf("m-hidden should be missing: %+v", m)
	}
	// 列表变空:看不出谁下架了,谁都不标,以前标的也清掉
	f.up.mu.Lock()
	f.up.list = []map[string]any{}
	f.up.mu.Unlock()
	if _, err := ai.SyncModels(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	ms, _ = ai.ModelsFor(ctx, site.ID, true)
	for _, m := range ms {
		if m.MissingSince != nil {
			t.Fatalf("%s marked missing on an empty upstream list", m.Model)
		}
	}
	res, err := ai.CheckProvider(ctx, f.boss, &site.ID, nil)
	if err != nil || !res.OK || len(res.Models) != 0 || !strings.Contains(res.Message, "列表是空的") {
		t.Fatalf("check on empty list: %+v %v", res, err)
	}
}
