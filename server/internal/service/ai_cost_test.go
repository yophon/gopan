package service_test

// 助手的花费与余额提醒(doc/41)的集成测试:记账存当时的花费(含缓存)、旧记录按现价估、额度只算聊天、
// 对话按币种累计、直连标记、余额提醒、余额按 6 小时刷。上游和 models.dev 都是本机假的(见 ai_models_test.go)。

import (
	"math"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/fetcher"
	"github.com/yophon/gopan/server/internal/service"
)

func fptr(v float64) *float64 { return &v }

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestAICostRecordAndReport(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	ai := f.ai
	good := "sk-good"
	f.up.list = []map[string]any{
		{"id": "m-usd", "pricing": map[string]any{"input_per_m": 1, "output_per_m": 2, "cached_input_per_m": 0.1, "currency": "usd"}},
		{"id": "m-cny"},
	}
	site, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "站点", Kind: "openai", BaseURL: f.upURL, Models: []string{"m-usd", "m-cny"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ai.SyncModels(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	// m-cny 手改成人民币价
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "m-cny",
		Override: &service.AIModelMeta{Price: &service.AIPrice{In: fptr(2), Out: fptr(8), Currency: "CNY"}}}}); err != nil {
		t.Fatal(err)
	}
	chats := service.NewAIChats(f.pool)
	conv, err := chats.Create(ctx, f.kid, "对话", &site.ID, "m-usd")
	if err != nil {
		t.Fatal(err)
	}
	bossConv, err := chats.Create(ctx, f.boss, "别人的", &site.ID, "m-usd")
	if err != nil {
		t.Fatal(err)
	}

	// 带缓存:100 万输入里 80 万命中 → 0.2×1 + 0.8×0.1 + 0.5×2 = 1.28 USD,存下来;累计进对话
	rec := service.AIUsageRecord{User: f.kid, Provider: site.ID, Model: "m-usd", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 1_000_000, CacheRead: 800_000, Output: 500_000}, Conversation: &conv.ID}
	if err := ai.RecordUsage(ctx, rec); err != nil {
		t.Fatal(err)
	}
	// 带着别人的对话 id(kid 发的,带的是 boss 的对话):用量照记在 kid 名下,那段对话不累计
	rec.Conversation = &bossConv.ID
	rec.Usage = service.AIUsage{Input: 1000, Output: 0}
	if err := ai.RecordUsage(ctx, rec); err != nil {
		t.Fatal(err)
	}
	// 换成人民币价的模型:对话里按币种分开
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.kid, Provider: site.ID, Model: "m-cny", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 500_000, Output: 100_000}, Conversation: &conv.ID}); err != nil {
		t.Fatal(err)
	}
	got, err := chats.Get(ctx, f.kid, conv.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.InputTokens != 1_500_000 || got.OutputTokens != 600_000 || got.CachedTokens != 800_000 ||
		!near(got.Cost["USD"], 1.28) || !near(got.Cost["CNY"], 1.8) || len(got.Cost) != 2 {
		t.Fatalf("conversation: %+v", got)
	}
	if b, _ := chats.Get(ctx, f.boss, bossConv.ID); b.InputTokens != 0 || len(b.Cost) != 0 {
		t.Fatalf("other's conversation counted: %+v", b)
	}

	// 直连标记:只能标自己的
	if err := chats.MarkDirect(ctx, f.boss, conv.ID); aiCode(err) != "NOT_FOUND" {
		t.Fatalf("mark other's direct: %v", err)
	}
	if err := chats.MarkDirect(ctx, f.kid, conv.ID); err != nil {
		t.Fatal(err)
	}
	if c, _ := chats.Get(ctx, f.kid, conv.ID); !c.Direct {
		t.Fatal("direct not marked")
	}

	// 旧记录(这版之前的:有 token 没存花费):再记一笔也保持没花费,报表里整行按现价估
	if _, err := f.pool.Exec(ctx, `INSERT INTO ai_usage (user_id, provider_id, day, model, purpose, requests, input_tokens, output_tokens)
		VALUES ($1, $2, current_date, 'm-usd', 'chat', 3, 1000000, 0)`, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.boss, Provider: site.ID, Model: "m-usd", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 1_000_000, Output: 0}}); err != nil {
		t.Fatal(err)
	}
	// 中途换币种:这一行变成没花费(按现价估)
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.boss, Provider: site.ID, Model: "m-cny", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 1_000_000}}); err != nil {
		t.Fatal(err)
	}
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{{Model: "m-cny",
		Override: &service.AIModelMeta{Price: &service.AIPrice{In: fptr(0.5), Out: fptr(1), Currency: "USD"}}}}); err != nil {
		t.Fatal(err)
	}
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.boss, Provider: site.ID, Model: "m-cny", Purpose: service.PurposeChat,
		Usage: service.AIUsage{Input: 1_000_000}}); err != nil {
		t.Fatal(err)
	}
	// 试一下记成 test
	if _, err := ai.TestModel(ctx, f.boss, site.ID, "m-usd"); err != nil {
		t.Fatal(err)
	}

	rows, err := ai.UsageReport(ctx, f.boss, site.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	find := func(user uuid.UUID, model, purpose string) *service.AIUsageRow {
		for i := range rows {
			if rows[i].UserID == user && rows[i].Model == model && rows[i].Purpose == purpose {
				return &rows[i]
			}
		}
		t.Fatalf("no row %s %s %s in %+v", user, model, purpose, rows)
		return nil
	}
	// 1.28 + 带别人对话 id 的那笔 1000 输入(0.001)
	if r := find(f.kid, "m-usd", "chat"); r.CachedTokens != 800_000 || r.Cost == nil || !near(*r.Cost, 1.281) || r.Currency != "USD" || r.Estimated {
		t.Fatalf("stored cost: %+v", r)
	}
	if r := find(f.kid, "m-cny", "chat"); r.Cost == nil || !near(*r.Cost, 1.8) || r.Currency != "CNY" || r.Estimated {
		t.Fatalf("cny cost: %+v", r)
	}
	// 旧记录 + 新的一笔:200 万输入按现价 1 估
	if r := find(f.boss, "m-usd", "chat"); r.Cost == nil || !near(*r.Cost, 2) || !r.Estimated {
		t.Fatalf("legacy estimated: %+v", r)
	}
	// 换了币种的:按现在的 USD 价估 200 万 × 0.5
	if r := find(f.boss, "m-cny", "chat"); r.Cost == nil || !near(*r.Cost, 1) || r.Currency != "USD" || !r.Estimated {
		t.Fatalf("currency switched: %+v", r)
	}
	if r := find(f.boss, "m-usd", "test"); r.Requests != 1 {
		t.Fatalf("test purpose: %+v", r)
	}
}

// 每日额度只算聊天:试一下、图片识字再多也不挡
func TestAIQuotaCountsChatOnly(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	ai := f.ai
	good := "sk-good"
	site, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "额度", Kind: "openai", BaseURL: f.upURL, Models: []string{"m"}, Key: &good, DailyTokens: 1000})
	if err != nil {
		t.Fatal(err)
	}
	for _, purpose := range []string{service.PurposeTest, service.PurposeVisionText} {
		if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.kid, Provider: site.ID, Model: "m", Purpose: purpose, Usage: service.AIUsage{Input: 5000}}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := ai.ProxyTarget(ctx, f.kid, site.ID); err != nil {
		t.Fatalf("non-chat usage counted toward quota: %v", err)
	}
	if u, _ := ai.Usage(ctx, f.kid); len(u) != 0 {
		t.Fatalf("today's used tokens should count chat only: %+v", u)
	}
	if err := ai.RecordUsage(ctx, service.AIUsageRecord{User: f.kid, Provider: site.ID, Model: "m", Purpose: service.PurposeChat, Usage: service.AIUsage{Input: 900, Output: 100}}); err != nil {
		t.Fatal(err)
	}
	if _, err := ai.ProxyTarget(ctx, f.kid, site.ID); aiCode(err) != "AI_QUOTA" {
		t.Fatalf("chat quota: %v", err)
	}
}

func balanceNotes(t *testing.T, f aiFixture, owner uuid.UUID) (n int, target string) {
	t.Helper()
	if err := f.pool.QueryRow(t.Context(), `SELECT COALESCE(sum(count), 0), COALESCE(max(target->>'kind'), '') FROM notifications
		WHERE owner_id = $1 AND kind = 'assistant_balance_low'`, owner).Scan(&n, &target); err != nil {
		t.Fatal(err)
	}
	return n, target
}

func TestAIBalanceAlert(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	ai := f.ai
	ai.SetNotifier(service.NewNotifier(f.pool, fetcher.Guard{}, ""))
	good := "sk-good"
	f.up.list = []map[string]any{{"id": "m"}}
	in := service.AIProviderInput{Name: "中转", Kind: "openai", BaseURL: f.upURL, Models: []string{"m"}, Key: &good}
	site, err := ai.CreateProvider(ctx, f.boss, true, in)
	if err != nil {
		t.Fatal(err)
	}
	// one-api:总额 30、已用 12.34 → 剩 17.66 USD;默认线 2,不提醒
	p, err := ai.RefreshBalance(ctx, f.boss, site.ID)
	if err != nil || p.Balance == nil || p.Balance.Amount == nil || !near(*p.Balance.Amount, 17.66) {
		t.Fatalf("balance: %+v %v", p.Balance, err)
	}
	if l := service.BalanceAlertLine(&p); l == nil || *l != 2 || service.BalanceLow(&p) {
		t.Fatalf("default line: %v", l)
	}
	if n, _ := balanceNotes(t, f, f.boss); n != 0 {
		t.Fatalf("notified above line: %d", n)
	}
	// 提醒线调到 20:按存着的余额马上提醒(不用等下次查)
	in.BalanceAlert = fptr(20)
	if p, err = ai.UpdateProvider(ctx, f.boss, site.ID, in); err != nil || p.BalanceAlertedAt == nil || !service.BalanceLow(&p) {
		t.Fatalf("raise line: %+v %v", p, err)
	}
	if n, target := balanceNotes(t, f, f.boss); n != 1 || target != "ADMIN" {
		t.Fatalf("alert: %d %s", n, target)
	}
	// 再查还是低:不重复提醒
	if _, err := ai.RefreshBalance(ctx, f.boss, site.ID); err != nil {
		t.Fatal(err)
	}
	if n, _ := balanceNotes(t, f, f.boss); n != 1 {
		t.Fatalf("repeated alert: %d", n)
	}
	// 0 = 不提醒,提醒状态清掉;再调回 20 又会提醒一次(相当于「回到线上再掉下去」)
	in.BalanceAlert = fptr(0)
	if p, _ = ai.UpdateProvider(ctx, f.boss, site.ID, in); p.BalanceAlertedAt != nil || service.BalanceAlertLine(&p) != nil {
		t.Fatalf("line 0: %+v", p)
	}
	in.BalanceAlert = fptr(20)
	if _, err := ai.UpdateProvider(ctx, f.boss, site.ID, in); err != nil {
		t.Fatal(err)
	}
	if n, _ := balanceNotes(t, f, f.boss); n != 2 {
		t.Fatalf("alert after recover: %d", n)
	}
	// < 0 = 恢复默认(2):回到线上,清掉
	in.BalanceAlert = fptr(-1)
	if p, _ = ai.UpdateProvider(ctx, f.boss, site.ID, in); p.BalanceAlert != nil || p.BalanceAlertedAt != nil {
		t.Fatalf("back to default: %+v", p)
	}
	// 不给 = 不变
	in.BalanceAlert = nil
	in.Name = "改名"
	if p, _ = ai.UpdateProvider(ctx, f.boss, site.ID, in); p.BalanceAlert != nil {
		t.Fatalf("nil changed line: %+v", p.BalanceAlert)
	}
	// 不限额的 key 不提醒,线再高也不
	f.up.unlimited = true
	if p, _ = ai.RefreshBalance(ctx, f.boss, site.ID); !p.Balance.Unlimited {
		t.Fatalf("unlimited: %+v", p.Balance)
	}
	in.BalanceAlert = fptr(1e8)
	if p, err = ai.UpdateProvider(ctx, f.boss, site.ID, in); err != nil || service.BalanceLow(&p) {
		t.Fatalf("unlimited low: %+v %v", p.Balance, err)
	}
	if n, _ := balanceNotes(t, f, f.boss); n != 2 {
		t.Fatalf("unlimited alerted: %d", n)
	}

	// 自己的服务:提醒发给本人,点开到助手
	ownKey := "sk-own"
	mine, err := ai.CreateProvider(ctx, f.kid, false, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://api.example.com/v1", Models: []string{"m"}, Key: &ownKey})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE ai_providers SET balance = '{"amount": 3, "currency": "CNY", "at": "2026-12-09T00:00:00Z"}' WHERE id = $1`, mine.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := ai.UpdateProvider(ctx, f.kid, mine.ID, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://api.example.com/v1", BalanceAlert: fptr(-1)}); err != nil {
		t.Fatal(err)
	}
	if n, target := balanceNotes(t, f, f.kid); n != 1 || target != "ASSISTANT" {
		t.Fatalf("own provider alert: %d %s", n, target)
	}
}

// 余额单独按 6 小时刷:超过 6 小时没查的才查
func TestAIMaintainBalanceEverySixHours(t *testing.T) {
	f := newAIFixture(t)
	ctx := t.Context()
	ai := f.ai
	good := "sk-good"
	f.up.list = []map[string]any{{"id": "m"}}
	stale, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "久没查", Kind: "openai", BaseURL: f.upURL, Models: []string{"m"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	fresh, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "刚查过", Kind: "openai", BaseURL: f.upURL, Models: []string{"m"}, Key: &good})
	if err != nil {
		t.Fatal(err)
	}
	// 都拉过模型列表(不走拉取那条),一个 7 小时前查过余额、一个 1 小时前
	if _, err := f.pool.Exec(ctx, `UPDATE ai_providers SET synced_at = now(),
		balance_checked_at = CASE WHEN id = $1 THEN now() - interval '7 hours' ELSE now() - interval '1 hour' END
		WHERE id IN ($1, $2)`, stale.ID, fresh.ID); err != nil {
		t.Fatal(err)
	}
	ai.MaintainOnce(ctx)
	var staleAt, freshAt time.Time
	var staleBal, freshBal bool
	if err := f.pool.QueryRow(ctx, `SELECT balance_checked_at, balance IS NOT NULL FROM ai_providers WHERE id = $1`, stale.ID).Scan(&staleAt, &staleBal); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT balance_checked_at, balance IS NOT NULL FROM ai_providers WHERE id = $1`, fresh.ID).Scan(&freshAt, &freshBal); err != nil {
		t.Fatal(err)
	}
	if time.Since(staleAt) > time.Minute || !staleBal {
		t.Fatalf("stale not refreshed: %v %v", staleAt, staleBal)
	}
	if time.Since(freshAt) < 30*time.Minute || freshBal {
		t.Fatalf("fresh refreshed too early: %v %v", freshAt, freshBal)
	}
}
