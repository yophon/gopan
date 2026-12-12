package httpx_test

// doc/49 自动规则的 GraphQL 接口端到端:新建是停用的、打开、上传触发、执行记录、动态来源 RULE、撤回、试运行;
// 越权:别人的规则 / 记录 NOT_FOUND,助手运行凭证与分享访客凭证一律 FORBIDDEN(助手不能自己建规则、开规则)。

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/config"
	"github.com/yophon/gopan/server/internal/graph"
	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func TestAutoRulesGraphQL(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	nodes := service.NewNodes(pool)
	uploads := service.NewUploads(pool, nil, nodes, 8<<20, time.Hour)
	acts := service.NewActivities(pool, nodes)
	rules := service.NewAutoRules(pool, nodes, acts, time.UTC)
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{Cfg: &config.Config{}, Auth: auth, Nodes: nodes,
		Uploads: uploads, Activities: acts, AutoRules: rules}})
	h := httpx.WithAuth(httpx.NewGraphQLHandler(es, false), auth, nil)

	reg := func(name, ip string) (uuid.UUID, string) {
		res, err := auth.Register(ctx, name, "password123", ip)
		if err != nil {
			t.Fatal(err)
		}
		tok, err := auth.IssueAccess(res.User.ID, service.ScopeUser, uuid.Nil)
		if err != nil {
			t.Fatal(err)
		}
		return res.User.ID, tok
	}
	ownerID, owner := reg("ar_owner", "1.1.1.1")
	_, other := reg("ar_other", "1.1.1.2")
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
	only := func(codes []string, want string) bool { return len(codes) == 1 && codes[0] == want }

	web := service.WithActor(ctx, service.Actor{Kind: service.ActorWeb, Ref: "s"})
	inbox, err := nodes.CreateFolder(web, ownerID, nil, "收件箱")
	if err != nil {
		t.Fatal(err)
	}
	archive, err := nodes.CreateFolder(web, ownerID, nil, "归档")
	if err != nil {
		t.Fatal(err)
	}
	put := func(name string) store.Node {
		content := []byte(name + uuid.NewString())
		sum := sha256.Sum256(content)
		hexSum := hex.EncodeToString(sum[:])
		b, err := q.UpsertBlob(ctx, store.UpsertBlobParams{ID: uuid.Must(uuid.NewV7()), Sha256: hexSum, Size: int64(len(content)), Mime: "application/pdf"})
		if err != nil {
			t.Fatal(err)
		}
		if err := q.MarkBlobVerified(ctx, b.ID); err != nil {
			t.Fatal(err)
		}
		res, err := uploads.Init(web, ownerID, &inbox.ID, name, hexSum, int64(len(content)))
		if err != nil || res.Node == nil {
			t.Fatalf("上传:%+v %v", res, err)
		}
		return *res.Node
	}

	const ruleFields = `id name enabled folderId folderPath extensions namePattern renameTemplate archiveFolderId archiveFolderPath archiveByType assistant { model } enabledAt`
	input := map[string]any{"name": "发票", "folderId": inbox.ID.String(), "extensions": []string{"PDF"},
		"renameTemplate": "已整理-{name}", "archiveFolderId": archive.ID.String(), "archiveByType": true}
	var created struct {
		CreateAutoRule struct {
			ID, FolderPath, ArchiveFolderPath string
			Enabled                           bool
			EnabledAt                         *string
			Extensions                        []string
			Assistant                         *struct{ Model string }
		}
	}
	must(owner, `mutation($in: AutoRuleInput!) { createAutoRule(input: $in) { `+ruleFields+` } }`, map[string]any{"in": input}, &created)
	rule := created.CreateAutoRule
	if rule.Enabled || rule.EnabledAt != nil || rule.FolderPath != "/收件箱" || rule.ArchiveFolderPath != "/归档" ||
		strings.Join(rule.Extensions, ",") != "pdf" || rule.Assistant != nil {
		t.Fatalf("新建:%+v", rule)
	}
	bad := map[string]any{"name": "坏", "folderId": inbox.ID.String(), "renameTemplate": "{oops}"}
	if codes := call(owner, `mutation($in: AutoRuleInput!) { createAutoRule(input: $in) { id } }`, map[string]any{"in": bad}, nil); !only(codes, "INVALID_INPUT") {
		t.Fatalf("坏模板:%v", codes)
	}

	// 越权:助手运行凭证、分享访客凭证调不动;别人的规则 NOT_FOUND
	runTok, err := auth.IssueAccessFor(ownerID, service.ScopeAIRunPrefix+uuid.NewString(), uuid.Nil, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	guestTok, err := auth.IssueAccessFor(ownerID, "share:"+uuid.NewString(), uuid.Nil, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for name, tok := range map[string]string{"助手运行凭证": runTok, "分享访客": guestTok} {
		if codes := call(tok, `mutation($in: AutoRuleInput!) { createAutoRule(input: $in) { id } }`, map[string]any{"in": input}, nil); !only(codes, "FORBIDDEN") {
			t.Errorf("%s 建规则:%v", name, codes)
		}
		if codes := call(tok, `mutation($id: ID!) { setAutoRuleEnabled(id: $id, enabled: true) { id } }`, map[string]any{"id": rule.ID}, nil); !only(codes, "FORBIDDEN") {
			t.Errorf("%s 开规则:%v", name, codes)
		}
		if codes := call(tok, `{ autoRules { id } }`, nil, nil); !only(codes, "FORBIDDEN") {
			t.Errorf("%s 看规则:%v", name, codes)
		}
	}
	for _, c := range []struct{ name, query string }{
		{"开", `mutation($id: ID!) { setAutoRuleEnabled(id: $id, enabled: true) { id } }`},
		{"删", `mutation($id: ID!) { deleteAutoRule(id: $id) }`},
		{"看记录", `query($id: ID!) { autoRuleRuns(ruleId: $id) { items { id } } }`},
	} {
		if codes := call(other, c.query, map[string]any{"id": rule.ID}, nil); !only(codes, "NOT_FOUND") {
			t.Errorf("别人%s:%v", c.name, codes)
		}
	}
	if codes := call(other, `mutation($in: AutoRuleInput!) { createAutoRule(input: $in) { id } }`, map[string]any{"in": input}, nil); !only(codes, "NOT_FOUND") {
		t.Errorf("别人盯我的文件夹:%v", codes)
	}
	var listed struct{ AutoRules []struct{ ID string } }
	must(other, `{ autoRules { id } }`, nil, &listed)
	if len(listed.AutoRules) != 0 {
		t.Fatalf("别人看得到我的规则:%+v", listed)
	}

	// 试运行不落地
	old := put("旧.pdf")
	var pv struct {
		PreviewAutoRule struct {
			Matched, InFolder, Assistant bool
			FromPath, ToPath             string
			NewFolder                    *string
		}
	}
	// 自动改名(doc/52)默认关:试运行按不改名算,并说明原因
	var off struct {
		PreviewAutoRule struct {
			ToPath     string
			RenameNote *string
		}
	}
	must(owner, `query($n: ID!, $r: ID) { previewAutoRule(nodeId: $n, ruleId: $r) { toPath renameNote } }`,
		map[string]any{"n": old.ID.String(), "r": rule.ID}, &off)
	if p := off.PreviewAutoRule; p.ToPath != "/归档/文档/旧.pdf" || p.RenameNote == nil || !strings.Contains(*p.RenameNote, "站点没开") {
		t.Fatalf("自动改名没开时的试运行:%+v", p)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO instance_state (key, value) VALUES ('site.policy', '{"auto_rename": true, "ai_describe": true}')`); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO user_capabilities (user_id, capability, self_enabled) VALUES ($1, 'auto_rename', true)`, ownerID); err != nil {
		t.Fatal(err)
	}
	must(owner, `query($n: ID!, $r: ID) { previewAutoRule(nodeId: $n, ruleId: $r) { matched inFolder assistant fromPath toPath newFolder } }`,
		map[string]any{"n": old.ID.String(), "r": rule.ID}, &pv)
	if p := pv.PreviewAutoRule; !p.Matched || !p.InFolder || p.ToPath != "/归档/文档/已整理-旧.pdf" || p.NewFolder == nil || *p.NewFolder != "/归档/文档" {
		t.Fatalf("试运行:%+v", p)
	}

	// 打开、上传、整理
	must(owner, `mutation($id: ID!) { setAutoRuleEnabled(id: $id, enabled: true) { id } }`, map[string]any{"id": rule.ID}, nil)
	f := put("新.pdf")
	if err := rules.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	if n, _ := q.GetNode(ctx, old.ID); n.Name != "旧.pdf" || *n.ParentID != inbox.ID {
		t.Fatalf("打开之前就在的被动了:%+v", n)
	}
	type runView struct {
		ID, Status, OriginalName, FinalName, FromPath, ToPath string
		BatchID                                               *string
		Undoable                                              bool
	}
	var runs struct {
		AutoRuleRuns struct {
			Items      []runView
			NextCursor *string
		}
	}
	const runQuery = `query($id: ID) { autoRuleRuns(ruleId: $id) { items { id status originalName finalName fromPath toPath batchId undoable } nextCursor } }`
	must(owner, runQuery, map[string]any{"id": rule.ID}, &runs)
	if len(runs.AutoRuleRuns.Items) != 1 {
		t.Fatalf("执行记录:%+v", runs)
	}
	run := runs.AutoRuleRuns.Items[0]
	if run.Status != "DONE" || run.OriginalName != "新.pdf" || run.ToPath != "/归档/文档/已整理-新.pdf" || !run.Undoable || run.BatchID == nil {
		t.Fatalf("执行记录:%+v", run)
	}
	// 动态里来源是 RULE
	var feed struct {
		Activities struct {
			Items []struct {
				Action string
				Actor  struct{ Kind, Ref, Label string }
			}
		}
	}
	must(owner, `query($b: ID) { activities(filter: { batchId: $b }) { items { action actor { kind ref label } } } }`, map[string]any{"b": *run.BatchID}, &feed)
	if len(feed.Activities.Items) != 2 || feed.Activities.Items[0].Actor.Kind != "RULE" || feed.Activities.Items[0].Actor.Ref != rule.ID ||
		feed.Activities.Items[0].Actor.Label != "发票" {
		t.Fatalf("动态来源:%+v", feed)
	}

	// 别人撤不了;自己撤回后显示 UNDONE,文件回到原处原名
	if codes := call(other, `mutation($id: ID!) { undoAutoRuleRun(id: $id) { done } }`, map[string]any{"id": run.ID}, nil); !only(codes, "NOT_FOUND") {
		t.Fatalf("别人撤回:%v", codes)
	}
	if codes := call(runTok, `mutation($id: ID!) { undoAutoRuleRun(id: $id) { done } }`, map[string]any{"id": run.ID}, nil); !only(codes, "FORBIDDEN") {
		t.Fatalf("助手运行凭证撤回:%v", codes)
	}
	var undone struct{ UndoAutoRuleRun struct{ Done, Failed int } }
	must(owner, `mutation($id: ID!) { undoAutoRuleRun(id: $id) { done failed } }`, map[string]any{"id": run.ID}, &undone)
	if undone.UndoAutoRuleRun.Done != 2 || undone.UndoAutoRuleRun.Failed != 0 {
		t.Fatalf("撤回:%+v", undone)
	}
	if n, _ := q.GetNode(ctx, f.ID); n.Name != "新.pdf" || *n.ParentID != inbox.ID {
		t.Fatalf("撤回后应回到原处原名:%+v", n)
	}
	must(owner, runQuery, map[string]any{"id": rule.ID}, &runs)
	if r := runs.AutoRuleRuns.Items[0]; r.Status != "UNDONE" || r.Undoable {
		t.Fatalf("撤回后:%+v", r)
	}
	// 坏的 id 当不存在
	if codes := call(owner, `mutation { setAutoRuleEnabled(id: "nope", enabled: true) { id } }`, nil, nil); !only(codes, "NOT_FOUND") {
		t.Fatalf("坏 id:%v", codes)
	}
	must(owner, `mutation($id: ID!) { deleteAutoRule(id: $id) }`, map[string]any{"id": rule.ID}, nil)
	must(owner, `{ autoRules { id } }`, nil, &listed)
	if len(listed.AutoRules) != 0 {
		t.Fatalf("删了还在:%+v", listed)
	}
}
