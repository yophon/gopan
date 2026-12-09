package httpx_test

// doc/40 的 GraphQL 接口端到端:能管的人看得到全部模型、健康、余额,别人只看到启用的模型;
// 检查连接、拉取、改模型、排序、试一下、用量报表、单个服务都走得通。

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/config"
	"github.com/yophon/gopan/server/internal/graph"
	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func TestAIGraphQLModels(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	admin := service.NewAdmin(q, 1<<30)
	ai := service.NewAI(pool, admin, []byte("test-secret-test-secret-test-secret"))
	ai.SetCatalogURL("http://127.0.0.1:1/none") // 目录下不到也不影响
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{Cfg: &config.Config{}, Auth: auth, Admin: admin, AI: ai}})
	h := httpx.WithAuth(httpx.NewGraphQLHandler(es, false), auth, nil)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v1/models":
			_, _ = io.WriteString(w, `{"data":[{"id":"a","context_length":64000,"vision":true},{"id":"b"}]}`)
		case "/v1/chat/completions":
			_, _ = io.WriteString(w, `{"choices":[{"message":{"content":"Hi"}}],"usage":{"prompt_tokens":5,"completion_tokens":1}}`)
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(upstream.Close)

	reg := func(name string, isAdmin bool) (uuid.UUID, string) {
		res, err := auth.Register(ctx, name, "password123", "1.1.1.1")
		if err != nil {
			t.Fatal(err)
		}
		if isAdmin {
			if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, res.User.ID); err != nil {
				t.Fatal(err)
			}
		}
		tok, err := auth.IssueAccess(res.User.ID, service.ScopeUser, uuid.Nil)
		if err != nil {
			t.Fatal(err)
		}
		return res.User.ID, tok
	}
	_, boss := reg("gql_boss", true)
	_, kid := reg("gql_kid", false)
	call := func(tok, query string, vars map[string]any, out any) {
		t.Helper()
		r := gqlAuthed(t, h, tok, query, vars)
		if len(r.Errors) > 0 {
			t.Fatalf("%s: %+v", strings.Fields(query)[0], r.Errors)
		}
		if out != nil {
			if err := json.Unmarshal(r.Data, out); err != nil {
				t.Fatal(err)
			}
		}
	}

	// 检查连接(表单)→ 建 → 拉取
	var check struct {
		CheckAiProvider struct {
			Ok      bool
			Message string
			Models  []struct {
				ID            string
				ContextWindow *int
				MetaSource    string
			}
		}
	}
	call(boss, `mutation($d: AiProviderInput) { checkAiProvider(draft: $d) { ok message models { id contextWindow metaSource } } }`,
		map[string]any{"d": map[string]any{"name": "x", "kind": "OPENAI", "baseUrl": upstream.URL + "/v1", "key": "sk"}}, &check)
	if !check.CheckAiProvider.Ok || len(check.CheckAiProvider.Models) != 2 || *check.CheckAiProvider.Models[0].ContextWindow != 64000 ||
		check.CheckAiProvider.Models[0].MetaSource != "UPSTREAM" {
		t.Fatalf("check: %+v", check)
	}
	var created struct{ AdminCreateAiProvider struct{ ID string } }
	call(boss, `mutation($i: AiProviderInput!) { adminCreateAiProvider(input: $i) { id } }`,
		map[string]any{"i": map[string]any{"name": "站点", "kind": "OPENAI", "baseUrl": upstream.URL + "/v1", "models": []string{"a"}, "key": "sk"}}, &created)
	id := created.AdminCreateAiProvider.ID
	var synced struct {
		SyncAiModels struct {
			ModelCount int
			NewModels  int
			SyncedAt   *string
		}
	}
	call(boss, `mutation($id: ID!) { syncAiModels(id: $id) { modelCount newModels syncedAt } }`, map[string]any{"id": id}, &synced)
	if synced.SyncAiModels.ModelCount != 2 || synced.SyncAiModels.NewModels != 1 || synced.SyncAiModels.SyncedAt == nil {
		t.Fatalf("sync: %+v", synced)
	}

	// 改模型:手改资料、改名、启用;排序
	var upd struct {
		UpdateAiModels struct{ Models []string }
	}
	call(boss, `mutation($p: ID!, $c: [AiModelChange!]!) { updateAiModels(providerId: $p, changes: $c) { models } }`,
		map[string]any{"p": id, "c": []any{map[string]any{"id": "b", "enabled": true, "name": "乙", "override": map[string]any{"contextWindow": 8000, "thinking": "low", "priceInput": 1, "priceOutput": 2}}}}, &upd)
	if strings.Join(upd.UpdateAiModels.Models, ",") != "a,b" {
		t.Fatalf("update: %+v", upd)
	}
	var ro struct {
		ReorderAiModels struct{ Models []string }
	}
	call(boss, `mutation($p: ID!, $ids: [String!]!) { reorderAiModels(providerId: $p, ids: $ids) { models } }`, map[string]any{"p": id, "ids": []string{"b"}}, &ro)
	if strings.Join(ro.ReorderAiModels.Models, ",") != "b,a" {
		t.Fatalf("reorder: %+v", ro)
	}

	// 管理员:全部模型、资料、手改标记、健康;普通用户:只有启用的,没有健康和余额
	type listT struct {
		AiProviders []struct {
			ID         string
			ModelCount int
			Health     *struct{ LastError string }
			ModelList  []struct {
				ID            string
				Name          string
				Enabled       bool
				Source        string
				Vision        *bool
				ContextWindow *int
				Thinking      *string
				Price         *struct{ Input, Output *float64 }
				Overridden    []string
			}
		}
	}
	const listQ = `{ aiProviders { id modelCount health { lastError } modelList(all: true) { id name enabled source vision contextWindow thinking price { input output } overridden } } }`
	var bl listT
	call(boss, listQ, nil, &bl)
	if len(bl.AiProviders) != 1 || bl.AiProviders[0].Health == nil || bl.AiProviders[0].ModelCount != 2 || len(bl.AiProviders[0].ModelList) != 2 {
		t.Fatalf("boss list: %+v", bl)
	}
	b := bl.AiProviders[0].ModelList[0]
	if b.ID != "b" || b.Name != "乙" || *b.ContextWindow != 8000 || *b.Thinking != "low" || *b.Price.Input != 1 || b.Source != "UPSTREAM" ||
		strings.Join(b.Overridden, ",") != "contextWindow,price,thinking" {
		t.Fatalf("boss model b: %+v", b)
	}
	var kl listT
	call(kid, listQ, nil, &kl)
	if len(kl.AiProviders) != 1 || kl.AiProviders[0].Health != nil || len(kl.AiProviders[0].ModelList) != 2 || kl.AiProviders[0].ModelCount != 2 {
		t.Fatalf("kid list: %+v", kl)
	}
	// 停掉 a:普通用户的 modelList(all) 也只给启用的
	call(boss, `mutation($p: ID!, $c: [AiModelChange!]!) { updateAiModels(providerId: $p, changes: $c) { models } }`,
		map[string]any{"p": id, "c": []any{map[string]any{"id": "a", "enabled": false}}}, nil)
	call(kid, listQ, nil, &kl)
	if len(kl.AiProviders[0].ModelList) != 1 || kl.AiProviders[0].ModelCount != 1 {
		t.Fatalf("kid sees disabled models: %+v", kl)
	}
	var one struct {
		AiProvider struct {
			ID      string
			Balance *struct{ Amount *float64 }
			Health  *struct{ LastError string }
		}
	}
	call(kid, `query($id: ID!) { aiProvider(id: $id) { id balance { amount } health { lastError } } }`, map[string]any{"id": id}, &one)
	if one.AiProvider.Health != nil || one.AiProvider.Balance != nil {
		t.Fatalf("kid sees health: %+v", one)
	}
	if r := gqlAuthed(t, h, kid, `mutation($id: ID!) { syncAiModels(id: $id) { id } }`, map[string]any{"id": id}); len(r.Errors) == 0 {
		t.Fatal("kid synced site provider")
	}

	// 试一下、用量报表、看过、余额(这家查不到:null)
	var test struct {
		TestAiModel struct {
			Ok    bool
			Reply string
		}
	}
	call(boss, `mutation($p: ID!, $m: String!) { testAiModel(providerId: $p, model: $m) { ok reply } }`, map[string]any{"p": id, "m": "b"}, &test)
	if !test.TestAiModel.Ok || test.TestAiModel.Reply != "Hi" {
		t.Fatalf("test: %+v", test)
	}
	var rep struct {
		AiUsageReport []struct {
			Model    string
			UserName string
			Cost     *float64
			Currency *string
		}
	}
	call(boss, `query($p: ID!) { aiUsageReport(providerId: $p, days: 7) { model userName cost currency } }`, map[string]any{"p": id}, &rep)
	if len(rep.AiUsageReport) != 1 || rep.AiUsageReport[0].Model != "b" || rep.AiUsageReport[0].UserName != "gql_boss" || rep.AiUsageReport[0].Cost == nil {
		t.Fatalf("report: %+v", rep)
	}
	var reviewed struct{ MarkAiModelsReviewed bool }
	call(boss, `mutation($p: ID!) { markAiModelsReviewed(providerId: $p) }`, map[string]any{"p": id}, &reviewed)
	var bal struct {
		RefreshAiBalance struct {
			NewModels int
			Balance   *struct{ Amount *float64 }
		}
	}
	call(boss, `mutation($id: ID!) { refreshAiBalance(id: $id) { newModels balance { amount } } }`, map[string]any{"id": id}, &bal)
	if !reviewed.MarkAiModelsReviewed || bal.RefreshAiBalance.NewModels != 0 || bal.RefreshAiBalance.Balance != nil {
		t.Fatalf("reviewed / balance: %v %+v", reviewed, bal)
	}
	// 手动添加
	var add struct {
		AddAiModels struct{ Models []string }
	}
	call(boss, `mutation($p: ID!, $ids: [String!]!) { addAiModels(providerId: $p, ids: $ids) { models } }`, map[string]any{"p": id, "ids": []string{"c"}}, &add)
	if strings.Join(add.AddAiModels.Models, ",") != "b,c" {
		t.Fatalf("add: %+v", add)
	}
}

// doc/41 的字段:余额提醒线和「低」、对话的用量 / 花费 / 直连、用量报表的用途与缓存。
func TestAIGraphQLCost(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	admin := service.NewAdmin(q, 1<<30)
	ai := service.NewAI(pool, admin, []byte("test-secret-test-secret-test-secret"))
	chats := service.NewAIChats(pool)
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{Cfg: &config.Config{}, Auth: auth, Admin: admin, AI: ai, AIChats: chats}})
	h := httpx.WithAuth(httpx.NewGraphQLHandler(es, false), auth, nil)
	res, err := auth.Register(ctx, "cost_boss", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, res.User.ID); err != nil {
		t.Fatal(err)
	}
	boss := res.User.ID
	tok, err := auth.IssueAccess(boss, service.ScopeUser, uuid.Nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(query string, vars map[string]any, out any) {
		t.Helper()
		r := gqlAuthed(t, h, tok, query, vars)
		if len(r.Errors) > 0 {
			t.Fatalf("%s: %+v", strings.Fields(query)[0], r.Errors)
		}
		if err := json.Unmarshal(r.Data, out); err != nil {
			t.Fatal(err)
		}
	}
	key := "sk"
	p, err := ai.CreateProvider(ctx, boss, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: "https://api.example.com/v1", Models: []string{"m"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	in, out := 1.0, 2.0
	if _, err := ai.UpdateModels(ctx, boss, p.ID, []service.AIModelChange{{Model: "m", Override: &service.AIModelMeta{Price: &service.AIPrice{In: &in, Out: &out, Currency: "USD"}}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE ai_providers SET balance = '{"amount": 1.5, "currency": "USD", "at": "2026-12-09T00:00:00Z"}' WHERE id = $1`, p.ID); err != nil {
		t.Fatal(err)
	}
	// 默认线 2 → 低;改成 1 → 不低
	var one struct {
		AiProvider struct {
			Balance struct {
				Alert *float64
				Low   bool
			}
		}
	}
	call(`query($id: ID!) { aiProvider(id: $id) { balance { alert low } } }`, map[string]any{"id": p.ID.String()}, &one)
	if one.AiProvider.Balance.Alert == nil || *one.AiProvider.Balance.Alert != 2 || !one.AiProvider.Balance.Low {
		t.Fatalf("default line: %+v", one)
	}
	var upd struct {
		UpdateAiProvider struct {
			Balance struct {
				Alert *float64
				Low   bool
			}
		}
	}
	call(`mutation($id: ID!, $i: AiProviderInput!) { updateAiProvider(id: $id, input: $i) { balance { alert low } } }`,
		map[string]any{"id": p.ID.String(), "i": map[string]any{"name": "站点", "kind": "OPENAI", "baseUrl": "https://api.example.com/v1", "balanceAlert": 1}}, &upd)
	if upd.UpdateAiProvider.Balance.Alert == nil || *upd.UpdateAiProvider.Balance.Alert != 1 || upd.UpdateAiProvider.Balance.Low {
		t.Fatalf("custom line: %+v", upd)
	}

	conv, err := chats.Create(ctx, boss, "对话", &p.ID, "m")
	if err != nil {
		t.Fatal(err)
	}
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: boss, Provider: p.ID, Model: "m", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 1_000_000, CacheRead: 400_000, Output: 0}, Conversation: &conv.ID}); err != nil {
		t.Fatal(err)
	}
	var direct struct{ MarkAiConversationDirect bool }
	call(`mutation($id: ID!) { markAiConversationDirect(id: $id) }`, map[string]any{"id": conv.ID.String()}, &direct)
	var c struct {
		AiConversation struct {
			InputTokens  int64
			OutputTokens int64
			CachedTokens int64
			Cost         []struct {
				Amount   float64
				Currency string
			}
			Direct bool
		}
	}
	call(`query($id: ID!) { aiConversation(id: $id) { inputTokens outputTokens cachedTokens cost { amount currency } direct } }`,
		map[string]any{"id": conv.ID.String()}, &c)
	if c.AiConversation.InputTokens != 1_000_000 || c.AiConversation.CachedTokens != 400_000 || !c.AiConversation.Direct ||
		len(c.AiConversation.Cost) != 1 || c.AiConversation.Cost[0].Currency != "USD" || c.AiConversation.Cost[0].Amount != 1 {
		t.Fatalf("conversation: %+v", c)
	}
	var rep struct {
		AiUsageReport []struct {
			Purpose      string
			CachedTokens int64
			Cost         *float64
			Estimated    bool
		}
	}
	call(`query($p: ID!) { aiUsageReport(providerId: $p, days: 1) { purpose cachedTokens cost estimated } }`, map[string]any{"p": p.ID.String()}, &rep)
	if len(rep.AiUsageReport) != 1 || rep.AiUsageReport[0].Purpose != "CHAT" || rep.AiUsageReport[0].CachedTokens != 400_000 ||
		rep.AiUsageReport[0].Cost == nil || *rep.AiUsageReport[0].Cost != 1 || rep.AiUsageReport[0].Estimated {
		t.Fatalf("report: %+v", rep)
	}
}
