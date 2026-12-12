package service_test

// 日报 / 摘要模板(doc/50)的数量上限和第一次运行(要 TEST_DB_URL):消息、新文件、便签超过上限只给最新的一批并标出总数;
// 摘要第一次按任务的周期往回看;不是模板的对话、别人的对话认不出来。走 /mcp 的整条路见 mcpserver/digest_test.go。

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/service"
)

func digestConversation(t *testing.T, pool *pgxpool.Pool, user uuid.UUID, prompt, rule string, at time.Time) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	sched, conv := uuid.New(), uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO ai_schedules (id, user_id, title, prompt, model, rule, tz) VALUES ($1, $2, 't', $3, 'm', $4, 'Asia/Shanghai')`,
		sched, user, prompt, rule); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO ai_conversations (id, user_id, title, schedule_id) VALUES ($1, $2, 't', $3)`, conv, user, sched); err != nil {
		t.Fatal(err)
	}
	input, _ := json.Marshal(map[string]string{"text": prompt})
	if _, err := pool.Exec(ctx, `INSERT INTO ai_runs (id, user_id, conversation_id, status, input, created_at) VALUES ($1, $2, $3, 'running', $4, $5)`,
		uuid.New(), user, conv, input, at); err != nil {
		t.Fatal(err)
	}
	return conv
}

func TestAIDigestLimits(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	auth := newAuth(pool)
	res, err := auth.Register(ctx, "digest_caps", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	user := res.User.ID
	other, err := auth.Register(ctx, "digest_other", "password123", "1.1.1.2")
	if err != nil {
		t.Fatal(err)
	}
	sh, _ := time.LoadLocation("Asia/Shanghai")
	anchor := time.Date(2026, 12, 11, 22, 0, 0, 0, sh)
	start := time.Date(2026, 12, 11, 0, 0, 0, 0, sh)
	contents := map[uuid.UUID]string{}
	d := service.NewAIDigest(pool, nil)
	d.SetReader(func(_ context.Context, _, node uuid.UUID, _ int64) ([]byte, error) {
		return []byte(contents[node]), nil
	})

	// 100 条消息、70 个新文件(分在两个文件夹)、25 张便签
	for i := range 100 {
		if _, err := pool.Exec(ctx, `INSERT INTO chat_messages (id, owner_id, body, created_at) VALUES ($1, $2, $3, $4)`,
			uuid.New(), user, fmt.Sprintf("第 %d 条", i), start.Add(time.Duration(i)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	folders := []uuid.UUID{uuid.New(), uuid.New()}
	for i, f := range folders {
		if _, err := pool.Exec(ctx, `INSERT INTO nodes (id, owner_id, name, kind, created_at) VALUES ($1, $2, $3, 'folder', $4)`,
			f, user, fmt.Sprintf("夹%d", i), anchor.Add(-48*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	file := func(parent uuid.UUID, name string, at time.Time) uuid.UUID {
		blob, id := uuid.New(), uuid.New()
		if _, err := pool.Exec(ctx, `INSERT INTO blobs (id, sha256, size) VALUES ($1, $2, 100)`, blob, uuid.NewString()); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO nodes (id, owner_id, parent_id, name, kind, blob_id, created_at, updated_at) VALUES ($1, $2, $3, $4, 'file', $5, $6, $6)`,
			id, user, parent, name, blob, at); err != nil {
			t.Fatal(err)
		}
		return id
	}
	for i := range 70 {
		file(folders[i%7/5], fmt.Sprintf("f%02d.bin", i), start.Add(time.Duration(i)*time.Minute)) // 夹0 50 个、夹1 20 个
	}
	for i := range 25 {
		n := file(folders[0], fmt.Sprintf("n%02d.json", i), anchor.Add(-72*time.Hour+time.Duration(i)*time.Minute))
		items := ""
		for j := range 6 {
			if j > 0 {
				items += ","
			}
			items += fmt.Sprintf(`{"text":"便签%d 第%d条"}`, i, j)
		}
		contents[n] = fmt.Sprintf(`{"title":"便签%d","items":[%s]}`, i, items)
	}

	conv := digestConversation(t, pool, user, "[gopan-template: daily-digest]\n日报", `{"kind":"daily","time":"22:00"}`, anchor)
	sc, err := d.Scope(ctx, user, conv)
	if err != nil || sc == nil || !sc.Active() {
		t.Fatalf("scope: %+v %v", sc, err)
	}
	msgs, err := d.Messages(ctx, user, sc)
	if err != nil {
		t.Fatal(err)
	}
	if msgs.Total != 100 || len(msgs.Messages) != 80 || !msgs.Truncated || msgs.Messages[0].Text != "第 20 条" || msgs.Messages[79].Text != "第 99 条" {
		t.Fatalf("messages: total %d len %d first %q", msgs.Total, len(msgs.Messages), msgs.Messages[0].Text)
	}
	files, err := d.NewFiles(ctx, user, sc)
	if err != nil {
		t.Fatal(err)
	}
	if files.Total != 70 || len(files.Files) != 60 || !files.Truncated || files.Files[0].Name != "f69.bin" || len(files.Folders) != 2 ||
		files.Folders[0].Folder != "/夹0" || files.Folders[0].Files != 50 || files.TotalBytes != 7000 {
		t.Fatalf("files: %+v", files.Folders)
	}
	notes, err := d.Notes(ctx, user, sc)
	if err != nil {
		t.Fatal(err)
	}
	// 最多看最近改过的 40 个 .json、列 20 张、一共 80 条
	items := 0
	for _, n := range notes.Notes {
		items += len(n.Items)
	}
	if len(notes.Notes) != 14 || items != 80 || !notes.Truncated || notes.Pending != 150 || notes.Notes[0].Title != "便签24" {
		t.Fatalf("notes: %d notes %d items pending %d first %q", len(notes.Notes), items, notes.Pending, notes.Notes[0].Title)
	}

	// 摘要第一次:每周的任务往回看 7 天
	weekly := digestConversation(t, pool, user, "[gopan-template: reading-digest; sources=clips]\n摘要", `{"kind":"weekly","time":"08:00","weekdays":[1]}`, anchor)
	sc, err = d.Scope(ctx, user, weekly)
	if err != nil || sc == nil {
		t.Fatal(err)
	}
	if sc.Since != nil || !sc.From.Equal(anchor.Add(-7*24*time.Hour)) || sc.Template.Has(service.DigestFeeds) {
		t.Fatalf("weekly first run: %+v", sc)
	}
	items2, err := d.NewItems(ctx, user, sc)
	if err != nil || !items2.FirstRun || items2.FeedTotal != 0 || len(items2.Clips) != 0 {
		t.Fatalf("empty reading: %+v %v", items2, err)
	}

	// 别人的对话、普通对话:认不出来
	if sc, err := d.Scope(ctx, other.User.ID, conv); err != nil || sc != nil {
		t.Fatalf("other user's conversation: %+v %v", sc, err)
	}
	plain := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO ai_conversations (id, user_id, title) VALUES ($1, $2, 't')`, plain, user); err != nil {
		t.Fatal(err)
	}
	if sc, err := d.Scope(ctx, user, plain); err != nil || sc != nil {
		t.Fatalf("plain conversation: %+v %v", sc, err)
	}
}

// 模板对话在服务器上跑、要确认时:读资料的几组没设成「询问」就直接拒(模板以外的工具 /mcp 本来就拒),设成询问的照旧等;
// 普通对话、别人的对话照旧等。
func TestDigestSkipApproval(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	auth := newAuth(pool)
	res, err := auth.Register(ctx, "digest_approve", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	user := res.User.ID
	other, err := auth.Register(ctx, "digest_approve2", "password123", "1.1.1.2")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	conv := digestConversation(t, pool, user, "[gopan-template: daily-digest]\n日报", `{"kind":"daily","time":"22:00"}`, now)
	plain := digestConversation(t, pool, user, "把下载文件夹归档", `{"kind":"daily","time":"22:00"}`, now)
	if !service.DigestSkipApproval(ctx, pool, user, conv) {
		t.Fatal("default policy: digest conversation should not wait")
	}
	if service.DigestSkipApproval(ctx, pool, user, plain) {
		t.Fatal("plain scheduled conversation skipped approval")
	}
	if service.DigestSkipApproval(ctx, pool, other.User.ID, conv) {
		t.Fatal("other user's id")
	}
	assistant := service.NewAssistant(pool)
	// 「修改文件」设成允许、拒绝都不影响:要看的只是读资料的几组
	if _, err := assistant.SetAccess(ctx, user, false, map[string]string{"files:write": service.AssistantDeny, "chat:read": service.AssistantDeny}); err != nil {
		t.Fatal(err)
	}
	if !service.DigestSkipApproval(ctx, pool, user, conv) {
		t.Fatal("deny on write / chat should still skip")
	}
	if _, err := assistant.SetAccess(ctx, user, false, map[string]string{"files:read": service.AssistantAsk}); err != nil {
		t.Fatal(err)
	}
	if service.DigestSkipApproval(ctx, pool, user, conv) {
		t.Fatal("files:read = ask must keep waiting")
	}
}
