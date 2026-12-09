package httpx_test

// doc/37 的 GraphQL 接口端到端:图片识字的站点设置(管理员)和个人开关;定时任务的增删改、暂停、现在跑一次、
// 对话上的 scheduleId。

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/config"
	"github.com/yophon/gopan/server/internal/graph"
	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func TestAIGraphQLVisionAndSchedules(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	admin := service.NewAdmin(q, 1<<30)
	ai := service.NewAI(pool, admin, []byte("test-secret-test-secret-test-secret"))
	chats := service.NewAIChats(pool)
	exe, _ := os.Executable()
	runs := service.NewAIRuns(pool, chats, auth, nil, nil, service.AIRunsConfig{QJS: exe})
	sched := service.NewAISchedules(pool, runs, chats, nil)
	runs.SetSchedules(sched)
	vision := service.NewAIVision(pool, ai, nil, admin)
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{Cfg: &config.Config{}, Auth: auth, Admin: admin, AI: ai,
		AIChats: chats, AIRuns: runs, AIVision: vision, AISchedules: sched}})
	h := httpx.WithAuth(httpx.NewGraphQLHandler(es, false), auth, nil)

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
	bossID, boss := reg("vs_boss", true)
	kidID, kid := reg("vs_kid", false)
	call := func(tok, query string, vars map[string]any, out any) []string {
		t.Helper()
		r := gqlAuthed(t, h, tok, query, vars)
		var codes []string
		for _, e := range r.Errors {
			code, _ := e.Extensions["code"].(string)
			codes = append(codes, code)
		}
		if len(codes) == 0 && out != nil {
			if err := json.Unmarshal(r.Data, out); err != nil {
				t.Fatal(err)
			}
		}
		return codes
	}
	must := func(tok, query string, vars map[string]any, out any) {
		t.Helper()
		if codes := call(tok, query, vars, out); len(codes) > 0 {
			t.Fatalf("%s: %v", strings.Fields(query)[0], codes)
		}
	}

	// ---------- 图片识字 ----------
	key := "sk"
	site, err := ai.CreateProvider(ctx, bossID, true, service.AIProviderInput{Name: "看图的", Kind: "openai", BaseURL: "https://api.example.com/v1", Models: []string{"vis", "txt"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	yes, in, out := true, 2.0, 8.0
	if _, err := ai.UpdateModels(ctx, bossID, site.ID, []service.AIModelChange{{Model: "vis", Override: &service.AIModelMeta{Vision: &yes,
		Price: &service.AIPrice{In: &in, Out: &out, Currency: "usd"}}}}); err != nil {
		t.Fatal(err)
	}
	const visionFields = `enabled providerId model dailyLimit estimate { amount currency } candidates { providerId providerName model name price { input output currency } } paused stats { recognized queued today failed }`
	type visionView struct {
		Enabled    bool
		ProviderID *string
		Model      *string
		DailyLimit int
		Estimate   *struct {
			Amount   float64
			Currency string
		}
		Candidates []struct {
			ProviderID, ProviderName, Model, Name string
		}
		Paused string
	}
	var got struct{ AiVisionSettings visionView }
	must(boss, `{ aiVisionSettings { `+visionFields+` } }`, nil, &got)
	if got.AiVisionSettings.Enabled || got.AiVisionSettings.DailyLimit != 200 || len(got.AiVisionSettings.Candidates) != 1 ||
		got.AiVisionSettings.Candidates[0].Model != "vis" || got.AiVisionSettings.Candidates[0].ProviderName != "看图的" {
		t.Fatalf("initial vision: %+v", got)
	}
	if codes := call(kid, `{ aiVisionSettings { enabled } }`, nil, nil); len(codes) != 1 || codes[0] != "FORBIDDEN" {
		t.Fatalf("kid reads vision settings: %v", codes)
	}
	var set struct{ SetAiVisionSettings visionView }
	must(boss, `mutation($i: AiVisionSettingsInput!) { setAiVisionSettings(input: $i) { `+visionFields+` } }`,
		map[string]any{"i": map[string]any{"enabled": true, "providerId": site.ID.String(), "model": "vis", "dailyLimit": 100}}, &set)
	// 每张 1500 × 2 + 300 × 8 = 5400 / 百万,100 张 → 0.54
	if !set.SetAiVisionSettings.Enabled || set.SetAiVisionSettings.Paused != "" || set.SetAiVisionSettings.Estimate == nil ||
		set.SetAiVisionSettings.Estimate.Currency != "USD" || set.SetAiVisionSettings.Estimate.Amount < 0.5399 || set.SetAiVisionSettings.Estimate.Amount > 0.5401 {
		t.Fatalf("set vision: %+v", set.SetAiVisionSettings)
	}
	if codes := call(boss, `mutation($i: AiVisionSettingsInput!) { setAiVisionSettings(input: $i) { enabled } }`,
		map[string]any{"i": map[string]any{"enabled": true, "providerId": site.ID.String(), "model": "txt", "dailyLimit": 100}}, nil); len(codes) != 1 || codes[0] != "INVALID_INPUT" {
		t.Fatalf("non-vision model: %v", codes)
	}
	var mine struct {
		AiVisionMine struct {
			SiteEnabled, Enabled bool
			Stats                struct{ Recognized, Queued int }
		}
	}
	must(kid, `{ aiVisionMine { siteEnabled enabled stats { recognized queued } } }`, nil, &mine)
	if !mine.AiVisionMine.SiteEnabled || mine.AiVisionMine.Enabled {
		t.Fatalf("mine: %+v", mine)
	}
	var setMine struct{ SetAiVisionMine struct{ Enabled bool } }
	must(kid, `mutation { setAiVisionMine(enabled: true) { enabled } }`, nil, &setMine)
	if !setMine.SetAiVisionMine.Enabled {
		t.Fatalf("set mine: %+v", setMine)
	}

	// ---------- 定时任务 ----------
	own, err := ai.CreateProvider(ctx, kidID, false, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://api.example.com/v1", Models: []string{"m1"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	const schedFields = `id title prompt providerId model rule { kind time weekdays day } tz enabled nextRunAt lastStatus lastError lastConversationId lastCost { amount currency }`
	type schedView struct {
		ID, Title, Prompt string
		ProviderID        *string
		Model             string
		Rule              struct {
			Kind     string
			Time     string
			Weekdays []int
			Day      *int
		}
		Tz                 string
		Enabled            bool
		NextRunAt          *string
		LastStatus         *string
		LastConversationID *string
	}
	input := map[string]any{"title": "整理下载", "prompt": "把下载按类型归档", "providerId": own.ID.String(), "model": "m1",
		"rule": map[string]any{"kind": "WEEKLY", "time": "08:00", "weekdays": []int{5, 1}}, "tz": "Asia/Shanghai"}
	var created struct{ CreateAiSchedule schedView }
	must(kid, `mutation($i: AiScheduleInput!) { createAiSchedule(input: $i) { `+schedFields+` } }`, map[string]any{"i": input}, &created)
	c := created.CreateAiSchedule
	if c.Rule.Kind != "WEEKLY" || len(c.Rule.Weekdays) != 2 || c.Rule.Weekdays[0] != 1 || !c.Enabled || c.NextRunAt == nil || c.LastStatus != nil {
		t.Fatalf("created: %+v", c)
	}
	input["rule"] = map[string]any{"kind": "MONTHLY", "time": "06:30", "day": 31}
	var upd struct{ UpdateAiSchedule schedView }
	must(kid, `mutation($id: ID!, $i: AiScheduleInput!) { updateAiSchedule(id: $id, input: $i) { `+schedFields+` } }`, map[string]any{"id": c.ID, "i": input}, &upd)
	if upd.UpdateAiSchedule.Rule.Kind != "MONTHLY" || upd.UpdateAiSchedule.Rule.Day == nil || *upd.UpdateAiSchedule.Rule.Day != 31 {
		t.Fatalf("updated: %+v", upd)
	}
	var paused struct{ SetAiScheduleEnabled schedView }
	must(kid, `mutation($id: ID!) { setAiScheduleEnabled(id: $id, enabled: false) { `+schedFields+` } }`, map[string]any{"id": c.ID}, &paused)
	if paused.SetAiScheduleEnabled.Enabled || paused.SetAiScheduleEnabled.NextRunAt != nil {
		t.Fatalf("paused: %+v", paused)
	}
	var ran struct{ RunAiScheduleNow schedView }
	must(kid, `mutation($id: ID!) { runAiScheduleNow(id: $id) { `+schedFields+` } }`, map[string]any{"id": c.ID}, &ran)
	if ran.RunAiScheduleNow.LastStatus == nil || *ran.RunAiScheduleNow.LastStatus != "QUEUED" || ran.RunAiScheduleNow.LastConversationID == nil {
		t.Fatalf("run now: %+v", ran)
	}
	if codes := call(kid, `mutation($id: ID!) { runAiScheduleNow(id: $id) { id } }`, map[string]any{"id": c.ID}, nil); len(codes) != 1 || codes[0] != "AI_RUN_BUSY" {
		t.Fatalf("run now twice: %v", codes)
	}
	var conv struct{ AiConversation struct{ ScheduleID *string } }
	must(kid, `query($id: ID!) { aiConversation(id: $id) { scheduleId } }`, map[string]any{"id": *ran.RunAiScheduleNow.LastConversationID}, &conv)
	if conv.AiConversation.ScheduleID == nil || *conv.AiConversation.ScheduleID != c.ID {
		t.Fatalf("conversation scheduleId: %+v", conv)
	}
	var list struct{ AiSchedules []schedView }
	must(kid, `{ aiSchedules { `+schedFields+` } }`, nil, &list)
	if len(list.AiSchedules) != 1 {
		t.Fatalf("list: %+v", list)
	}
	must(boss, `{ aiSchedules { id } }`, nil, &list)
	if len(list.AiSchedules) != 0 {
		t.Fatalf("boss sees kid's schedules: %+v", list)
	}
	if codes := call(boss, `mutation($id: ID!) { deleteAiSchedule(id: $id) }`, map[string]any{"id": c.ID}, nil); len(codes) != 1 || codes[0] != "NOT_FOUND" {
		t.Fatalf("boss deletes kid's schedule: %v", codes)
	}
	var del struct{ DeleteAiSchedule bool }
	must(kid, `mutation($id: ID!) { deleteAiSchedule(id: $id) }`, map[string]any{"id": c.ID}, &del)
	if !del.DeleteAiSchedule {
		t.Fatal("delete")
	}
	_ = kidID
}
