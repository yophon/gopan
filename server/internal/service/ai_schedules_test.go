package service_test

// 助手定时任务(doc/37 二)的测试:下一次时间(时区、月末、夏令时)、规则校验、到点建对话起一轮(错过的只补一次)、
// 模型停用跳过并通知、跑完的通知带花费、20 个上限、现在跑一次、暂停 / 恢复、服务器上没装运行环境。

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/fetcher"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func TestNextRunAfter(t *testing.T) {
	sh, _ := time.LoadLocation("Asia/Shanghai")
	ny, _ := time.LoadLocation("America/New_York")
	at := func(loc *time.Location, s string) time.Time {
		v, err := time.ParseInLocation("2006-01-02 15:04", s, loc)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	cases := []struct {
		name  string
		rule  service.AIScheduleRule
		loc   *time.Location
		after string
		want  string
	}{
		{"每天:今天还没到", service.AIScheduleRule{Kind: "daily", Time: "08:00"}, sh, "2026-12-10 07:59", "2026-12-10 08:00"},
		{"每天:正好到点算下一天", service.AIScheduleRule{Kind: "daily", Time: "08:00"}, sh, "2026-12-10 08:00", "2026-12-11 08:00"},
		{"每周一三:周四之后是下周一", service.AIScheduleRule{Kind: "weekly", Time: "09:30", Weekdays: []int{1, 3}}, sh, "2026-12-10 10:00", "2026-12-14 09:30"},
		{"每周日", service.AIScheduleRule{Kind: "weekly", Time: "20:00", Weekdays: []int{7}}, sh, "2026-12-10 10:00", "2026-12-13 20:00"},
		{"每月 31 号:二月用最后一天", service.AIScheduleRule{Kind: "monthly", Time: "06:00", Day: 31}, sh, "2027-01-31 07:00", "2027-02-28 06:00"},
		{"每月 31 号:闰年二月 29", service.AIScheduleRule{Kind: "monthly", Time: "06:00", Day: 31}, sh, "2028-02-01 00:00", "2028-02-29 06:00"},
		{"每月 1 号跨年", service.AIScheduleRule{Kind: "monthly", Time: "00:00", Day: 1}, sh, "2026-12-15 00:00", "2027-01-01 00:00"},
		// 夏令时开始那天 02:30 不存在:Go 按规范化顺延到 03:30,不会跳过这一天
		{"夏令时", service.AIScheduleRule{Kind: "daily", Time: "02:30"}, ny, "2027-03-14 00:00", "2027-03-14 03:30"},
	}
	for _, c := range cases {
		got := service.NextRunAfter(c.rule, c.loc, at(c.loc, c.after))
		if want := at(c.loc, c.want); !got.Equal(want) {
			t.Errorf("%s: got %s want %s", c.name, got.In(c.loc).Format("2006-01-02 15:04"), want.Format("2006-01-02 15:04"))
		}
	}
	// 按任务的时区算:上海 08:00 = UTC 00:00
	got := service.NextRunAfter(service.AIScheduleRule{Kind: "daily", Time: "08:00"}, sh, time.Date(2026, 12, 9, 23, 0, 0, 0, time.UTC))
	if !got.Equal(time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("timezone: %s", got.UTC())
	}
}

type scheduleFixture struct {
	pool     *pgxpool.Pool
	runs     *service.AIRuns
	sched    *service.AISchedules
	ai       *service.AI
	chats    *service.AIChats
	user     uuid.UUID
	provider service.AIProvider
	clock    time.Time
}

func newScheduleFixture(t *testing.T, qjs string) (*scheduleFixture, func(t *testing.T) []notifRow) {
	pool := setup(t)
	ctx := t.Context()
	auth := newAuth(pool)
	res, err := auth.Register(ctx, "sch_"+uuid.NewString()[:6], "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	ai := service.NewAI(pool, service.NewAdmin(store.New(pool), 1<<30), []byte("test-secret-0123456789abcdef0123"))
	key := "sk"
	p, err := ai.CreateProvider(ctx, res.User.ID, false, service.AIProviderInput{Name: "我的", Kind: "openai", BaseURL: "https://api.example.com/v1", Models: []string{"m1", "m2"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	notifier := service.NewNotifier(pool, fetcher.Guard{}, "")
	chats := service.NewAIChats(pool)
	runs := service.NewAIRuns(pool, chats, auth, nil, notifier, service.AIRunsConfig{QJS: qjs})
	sched := service.NewAISchedules(pool, runs, chats, notifier)
	runs.SetSchedules(sched)
	f := &scheduleFixture{pool: pool, runs: runs, sched: sched, ai: ai, chats: chats, user: res.User.ID, provider: p}
	f.clock = time.Now()
	sched.SetClock(func() time.Time { return f.clock })
	list := func(t *testing.T) []notifRow {
		rows, err := pool.Query(t.Context(), `SELECT kind, title, body FROM notifications WHERE owner_id = $1 ORDER BY id`, res.User.ID)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []notifRow
		for rows.Next() {
			var n notifRow
			if err := rows.Scan(&n.kind, &n.title, &n.body); err != nil {
				t.Fatal(err)
			}
			out = append(out, n)
		}
		return out
	}
	return f, list
}

type notifRow struct{ kind, title, body string }

func TestAISchedulesCRUD(t *testing.T) {
	exe, _ := os.Executable()
	f, _ := newScheduleFixture(t, exe)
	ctx := t.Context()
	s := f.sched
	in := service.AIScheduleInput{Title: "整理下载", Prompt: "把下载按类型归档", ProviderID: f.provider.ID, Model: "m1",
		Rule: service.AIScheduleRule{Kind: "weekly", Time: "08:00", Weekdays: []int{3, 1, 3}}, TZ: "Asia/Shanghai", Enabled: true}

	// 规则校验
	for name, mod := range map[string]func(*service.AIScheduleInput){
		"时间":   func(i *service.AIScheduleInput) { i.Rule.Time = "8:00" },
		"没选周几": func(i *service.AIScheduleInput) { i.Rule.Weekdays = nil },
		"周几越界": func(i *service.AIScheduleInput) { i.Rule.Weekdays = []int{8} },
		"每月 32": func(i *service.AIScheduleInput) {
			i.Rule = service.AIScheduleRule{Kind: "monthly", Time: "08:00", Day: 32}
		},
		"每小时":  func(i *service.AIScheduleInput) { i.Rule.Kind = "hourly" },
		"时区":   func(i *service.AIScheduleInput) { i.TZ = "Mars/Base" },
		"没名字":  func(i *service.AIScheduleInput) { i.Title = " " },
		"模型停了": func(i *service.AIScheduleInput) { i.Model = "nope" },
	} {
		bad := in
		mod(&bad)
		if _, err := s.Create(ctx, f.user, bad); aiCode(err) != "INVALID_INPUT" {
			t.Errorf("%s: %v", name, err)
		}
	}
	v, err := s.Create(ctx, f.user, in)
	if err != nil {
		t.Fatal(err)
	}
	if v.Rule.Kind != "weekly" || len(v.Rule.Weekdays) != 2 || v.Rule.Weekdays[0] != 1 || v.NextRunAt == nil || !v.NextRunAt.After(f.clock) {
		t.Fatalf("created: %+v", v)
	}
	// 暂停:没有下一次;恢复:从现在算
	if v, err = s.SetEnabled(ctx, f.user, v.ID, false); err != nil || v.NextRunAt != nil || v.Enabled {
		t.Fatalf("pause: %+v %v", v, err)
	}
	if v, err = s.SetEnabled(ctx, f.user, v.ID, true); err != nil || v.NextRunAt == nil {
		t.Fatalf("resume: %+v %v", v, err)
	}
	// 改成每天
	in.Rule = service.AIScheduleRule{Kind: "daily", Time: "21:00"}
	if v, err = s.Update(ctx, f.user, v.ID, in); err != nil || v.Rule.Kind != "daily" || len(v.Rule.Weekdays) != 0 {
		t.Fatalf("update: %+v %v", v, err)
	}
	// 别人看不到、改不了
	if _, err := s.SetEnabled(ctx, uuid.New(), v.ID, false); aiCode(err) != "NOT_FOUND" {
		t.Fatalf("other's schedule: %v", err)
	}
	// 每人最多 20 个
	for i := 1; i < 20; i++ {
		if _, err := s.Create(ctx, f.user, in); err != nil {
			t.Fatalf("create %d: %v", i, err)
		}
	}
	if _, err := s.Create(ctx, f.user, in); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("21st: %v", err)
	}
	list, err := s.List(ctx, f.user)
	if err != nil || len(list) != 20 {
		t.Fatalf("list: %d %v", len(list), err)
	}
	if err := s.Delete(ctx, f.user, v.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, f.user, v.ID); aiCode(err) != "NOT_FOUND" {
		t.Fatalf("delete twice: %v", err)
	}

	// 服务器上没装运行环境:建不了
	g, gNotes := newScheduleFixture(t, "/nope/qjs")
	in.ProviderID = g.provider.ID
	if _, err := g.sched.Create(t.Context(), g.user, in); aiCode(err) != "AI_RUN_UNAVAILABLE" {
		t.Fatalf("no runner: %v", err)
	}
	// 之前建的任务到点时起不来(运行环境没了):记失败、通知,不留一段空对话
	sid := uuid.New()
	if _, err := g.pool.Exec(t.Context(), `INSERT INTO ai_schedules (id, user_id, title, prompt, provider_id, model, rule, tz, next_run_at)
		VALUES ($1, $2, '早报', '汇总', $3, 'm1', '{"kind":"daily","time":"08:00"}', 'Asia/Shanghai', now() - interval '1 minute')`,
		sid, g.user, g.provider.ID); err != nil {
		t.Fatal(err)
	}
	g.sched.Tick(t.Context())
	glist, _ := g.sched.List(t.Context(), g.user)
	if len(glist) != 1 || glist[0].LastStatus == nil || *glist[0].LastStatus != "failed" || glist[0].LastConversationID != nil {
		t.Fatalf("start failed: %+v", glist)
	}
	var convs int
	_ = g.pool.QueryRow(t.Context(), `SELECT count(*) FROM ai_conversations WHERE user_id = $1`, g.user).Scan(&convs)
	if convs != 0 {
		t.Fatalf("empty conversation left behind: %d", convs)
	}
	if n := gNotes(t); len(n) != 1 || n[0].title != "定时任务「早报」出错了" {
		t.Fatalf("start failed notification: %+v", n)
	}
}

func TestAISchedulesTick(t *testing.T) {
	exe, _ := os.Executable()
	f, notes := newScheduleFixture(t, exe)
	ctx := t.Context()
	s := f.sched
	sh, _ := time.LoadLocation("Asia/Shanghai")
	f.clock = time.Date(2026, 12, 10, 8, 30, 0, 0, sh) // 上海 12 月 10 日 08:30
	v, err := s.Create(ctx, f.user, service.AIScheduleInput{Title: "早报", Prompt: "汇总昨天新传的文件", ProviderID: f.provider.ID, Model: "m1",
		Rule: service.AIScheduleRule{Kind: "daily", Time: "08:00"}, TZ: "Asia/Shanghai", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	// 停机三天:next_run_at 停在 12 月 7 日;到点只补跑一次,下一次跳到明天
	pool := f.pool
	if _, err := pool.Exec(ctx, `UPDATE ai_schedules SET next_run_at = $2 WHERE id = $1`, v.ID, time.Date(2026, 12, 7, 8, 0, 0, 0, sh)); err != nil {
		t.Fatal(err)
	}
	s.Tick(ctx)
	s.Tick(ctx) // 同一时刻再看一次:不会重复起
	var convs, runs int
	var title string
	if err := pool.QueryRow(ctx, `SELECT count(*), max(title) FROM ai_conversations WHERE schedule_id = $1`, v.ID).Scan(&convs, &title); err != nil || convs != 1 {
		t.Fatalf("conversations: %d %v", convs, err)
	}
	if title != "早报 · 12月10日" {
		t.Fatalf("title: %q", title)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM ai_runs r JOIN ai_conversations c ON c.id = r.conversation_id WHERE c.schedule_id = $1 AND r.status = 'queued'`, v.ID).Scan(&runs); err != nil || runs != 1 {
		t.Fatalf("queued runs: %d %v", runs, err)
	}
	var input string
	_ = pool.QueryRow(ctx, `SELECT r.input::text FROM ai_runs r JOIN ai_conversations c ON c.id = r.conversation_id WHERE c.schedule_id = $1`, v.ID).Scan(&input)
	if !strings.Contains(input, "汇总昨天新传的文件") || !strings.Contains(input, "定时任务「早报」") {
		t.Fatalf("run input: %s", input)
	}
	list, _ := s.List(ctx, f.user)
	if len(list) != 1 || list[0].LastStatus == nil || *list[0].LastStatus != "queued" || list[0].NextRunAt == nil ||
		!list[0].NextRunAt.Equal(time.Date(2026, 12, 11, 8, 0, 0, 0, sh)) || list[0].LastConversationID == nil {
		t.Fatalf("after tick: %+v", list[0])
	}
	// 上一次还在排队:不能「现在跑一次」
	if _, err := s.RunNow(ctx, f.user, v.ID); aiCode(err) != "AI_RUN_BUSY" {
		t.Fatalf("run now while queued: %v", err)
	}

	// 跑完:记结果,通知带花费;不是定时任务的对话不归它管
	conv := *list[0].LastConversationID
	if _, err := pool.Exec(ctx, `UPDATE ai_conversations SET cost = '{"USD": 0.0234}' WHERE id = $1`, conv); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE ai_runs SET status = 'done', finished_at = now() WHERE conversation_id = $1`, conv); err != nil {
		t.Fatal(err)
	}
	if !s.RunFinished(ctx, f.user, conv, service.RunDone, "") {
		t.Fatal("schedule conversation not claimed")
	}
	other, _ := f.chats.Create(ctx, f.user, "随便聊聊", &f.provider.ID, "m1")
	if s.RunFinished(ctx, f.user, other.ID, service.RunDone, "") {
		t.Fatal("non-schedule conversation claimed")
	}
	got := notes(t)
	if len(got) != 1 || got[0].kind != "assistant_schedule_done" || got[0].title != "定时任务「早报」做完了" || !strings.Contains(got[0].body, "约 $0.02") {
		t.Fatalf("done notification: %+v", got)
	}
	list, _ = s.List(ctx, f.user)
	if *list[0].LastStatus != "done" || len(list[0].LastCost) != 1 || list[0].LastCost["USD"] != 0.0234 {
		t.Fatalf("after done: %+v", list[0])
	}
	// 出错:标题写出错、正文带原因
	if !s.RunFinished(ctx, f.user, conv, service.RunFailed, "模型回 500") {
		t.Fatal("failed not claimed")
	}
	if got := notes(t); len(got) != 2 || got[1].title != "定时任务「早报」出错了" || !strings.Contains(got[1].body, "模型回 500") {
		t.Fatalf("failed notification: %+v", got)
	}

	// 现在跑一次:不改下次时间
	if _, err := pool.Exec(ctx, `UPDATE ai_runs SET status = 'done' WHERE conversation_id = $1`, conv); err != nil {
		t.Fatal(err)
	}
	before := *list[0].NextRunAt
	if v, err = s.RunNow(ctx, f.user, v.ID); err != nil || v.NextRunAt == nil || !v.NextRunAt.Equal(before) || *v.LastStatus != "queued" {
		t.Fatalf("run now: %+v %v", v, err)
	}

	// 模型停了:到点跳过、通知、任务不暂停
	off := false
	if _, err := f.ai.UpdateModels(ctx, f.user, f.provider.ID, []service.AIModelChange{{Model: "m1", Enabled: &off}}); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE ai_runs SET status = 'done' WHERE status = 'queued'`); err != nil {
		t.Fatal(err)
	}
	f.clock = time.Date(2026, 12, 11, 8, 1, 0, 0, sh)
	s.Tick(ctx)
	list, _ = s.List(ctx, f.user)
	if *list[0].LastStatus != "skipped" || !strings.Contains(list[0].LastError, "模型「m1」停用了") || !list[0].Enabled ||
		!list[0].NextRunAt.Equal(time.Date(2026, 12, 12, 8, 0, 0, 0, sh)) {
		t.Fatalf("skipped: %+v", list[0])
	}
	// 跳过的那次没花钱:不带上更早那次的花费(上次的对话照样能打开)
	if len(list[0].LastCost) != 0 || list[0].LastConversationID == nil {
		t.Fatalf("skipped carries cost of an earlier run: %+v", list[0])
	}
	got = notes(t)
	last := got[len(got)-1]
	if last.kind != "assistant_schedule_done" || last.title != "定时任务「早报」没跑" || !strings.Contains(last.body, "模型「m1」停用了") {
		t.Fatalf("skip notification: %+v", got)
	}
	// 服务删了:模型那里写清楚,删任务时对话的 schedule_id 置空
	if err := f.ai.DeleteProvider(ctx, f.user, f.provider.ID); err != nil {
		t.Fatal(err)
	}
	list, _ = s.List(ctx, f.user)
	if list[0].ProviderID != nil {
		t.Fatalf("provider not cleared: %+v", list[0])
	}
	if err := s.Delete(ctx, f.user, v.ID); err != nil {
		t.Fatal(err)
	}
	var orphan int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM ai_conversations WHERE schedule_id IS NOT NULL AND user_id = $1`, f.user).Scan(&orphan)
	if orphan != 0 {
		t.Fatalf("conversations still point to deleted schedule: %d", orphan)
	}
}
