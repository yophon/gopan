package httpx_test

// 文件描述(doc/51)的权限:属主能写、能看、按描述搜得到(descriptionHit);别的用户、分享访客看不到(null)、
// 按描述搜不到、写不了;助手运行凭证写不了。

import (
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

func TestNodeDescriptionGraphQL(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	nodes := service.NewNodes(pool)
	shares := service.NewShares(q, auth)
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{
		Cfg: &config.Config{TrashTTL: 30 * 24 * time.Hour}, Auth: auth, Nodes: nodes, Shares: shares,
		Descriptions: service.NewNodeDescriptions(pool, nil, service.NewPolicy(pool)),
	}})
	h := httpx.WithAuth(httpx.NewGraphQLHandler(es, false), auth, nil)

	register := func(name string) (uuid.UUID, string) {
		t.Helper()
		res, err := auth.Register(ctx, name, "password123", "1.1.1.1")
		if err != nil {
			t.Fatal(err)
		}
		tok, err := auth.IssueAccess(res.User.ID, service.ScopeUser, uuid.Nil)
		if err != nil {
			t.Fatal(err)
		}
		return res.User.ID, tok
	}
	owner, token := register("desc_owner")
	_, otherTok := register("desc_other")
	dir, err := nodes.CreateFolder(ctx, owner, nil, "资料")
	if err != nil {
		t.Fatal(err)
	}
	box, err := nodes.CreateFolder(ctx, owner, &dir.ID, "box-7")
	if err != nil {
		t.Fatal(err)
	}

	errCodeOf := func(r gqlResp) string {
		if len(r.Errors) == 0 {
			return ""
		}
		b, _ := json.Marshal(r.Errors[0])
		return string(b)
	}
	const set = `mutation($id: ID!, $t: String!, $at: Time) { setNodeDescription(nodeId: $id, text: $t, expectedUpdatedAt: $at) { id description { text source updatedAt } } }`
	r := gqlAuthed(t, h, token, set, map[string]any{"id": box.ID.String(), "t": "  冬天的衣服和两床被子 "})
	if len(r.Errors) > 0 {
		t.Fatalf("set: %+v", r.Errors)
	}
	var saved struct {
		SetNodeDescription struct {
			Description struct {
				Text, Source, UpdatedAt string
			}
		}
	}
	_ = json.Unmarshal(r.Data, &saved)
	if saved.SetNodeDescription.Description.Text != "冬天的衣服和两床被子" || saved.SetNodeDescription.Description.Source != "MANUAL" {
		t.Fatalf("saved = %+v", saved)
	}
	// 再存一次没带时间:CONFLICT;带上刚才的时间:成功
	if r := gqlAuthed(t, h, token, set, map[string]any{"id": box.ID.String(), "t": "x"}); !strings.Contains(errCodeOf(r), "CONFLICT") {
		t.Fatalf("应 CONFLICT:%+v", r.Errors)
	}
	if r := gqlAuthed(t, h, token, set, map[string]any{"id": box.ID.String(), "t": "冬天的衣服、两床被子", "at": saved.SetNodeDescription.Description.UpdatedAt}); len(r.Errors) > 0 {
		t.Fatalf("带上时间应成功:%+v", r.Errors)
	}

	type item struct {
		Name           string
		DescriptionHit *string
		Description    *struct{ Text string }
	}
	search := func(tok string) ([]item, int) {
		t.Helper()
		r := gqlAuthed(t, h, tok, `{ searchNodes(q: "被子") { items { name descriptionHit description { text } } total } }`, nil)
		if len(r.Errors) > 0 {
			t.Fatalf("searchNodes: %+v", r.Errors)
		}
		var out struct {
			SearchNodes struct {
				Items []item
				Total int
			}
		}
		_ = json.Unmarshal(r.Data, &out)
		return out.SearchNodes.Items, out.SearchNodes.Total
	}
	items, total := search(token)
	if total != 1 || len(items) != 1 || items[0].Name != "box-7" || items[0].DescriptionHit == nil || *items[0].DescriptionHit != "冬天的衣服、两床被子" ||
		items[0].Description == nil || items[0].Description.Text != "冬天的衣服、两床被子" {
		t.Fatalf("属主按描述搜:%+v total %d", items, total)
	}
	// 别的用户:搜不到、读不到、写不了
	if items, total := search(otherTok); len(items) != 0 || total != 0 {
		t.Fatalf("别的用户搜到了:%+v", items)
	}
	if r := gqlAuthed(t, h, otherTok, set, map[string]any{"id": box.ID.String(), "t": "我的"}); !strings.Contains(errCodeOf(r), "NOT_FOUND") {
		t.Fatalf("别的用户写应 NOT_FOUND:%+v", r.Errors)
	}
	// 分享访客:搜不到;能看到的节点上 description 为 null;写 FORBIDDEN
	sh, err := shares.Create(ctx, owner, dir.ID, nil, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	guest, err := auth.IssueAccessFor(owner, "share:"+sh.ID.String(), uuid.Nil, 30*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if items, total := search(guest); len(items) != 0 || total != 0 {
		t.Fatalf("访客按描述搜到了:%+v", items)
	}
	r = gqlAuthed(t, h, guest, `{ searchNodes(q: "box") { items { name descriptionHit description { text } } } }`, nil)
	var vis struct {
		SearchNodes struct{ Items []item }
	}
	_ = json.Unmarshal(r.Data, &vis)
	if len(r.Errors) > 0 || len(vis.SearchNodes.Items) != 1 || vis.SearchNodes.Items[0].Description != nil || vis.SearchNodes.Items[0].DescriptionHit != nil {
		t.Fatalf("访客看到的节点不该带描述:%+v %+v", r.Errors, vis)
	}
	if r := gqlAuthed(t, h, guest, set, map[string]any{"id": box.ID.String(), "t": "访客写的"}); !strings.Contains(errCodeOf(r), "FORBIDDEN") {
		t.Fatalf("访客写应 FORBIDDEN:%+v", r.Errors)
	}
	// 助手运行凭证:写不了,读到的是 null
	runTok, err := auth.IssueAccessFor(owner, service.ScopeAIRunPrefix+uuid.NewString(), uuid.Nil, 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if r := gqlAuthed(t, h, runTok, set, map[string]any{"id": box.ID.String(), "t": "助手写的"}); !strings.Contains(errCodeOf(r), "FORBIDDEN") {
		t.Fatalf("运行凭证写应 FORBIDDEN:%+v", r.Errors)
	}
	// 清除
	r = gqlAuthed(t, h, token, `mutation($id: ID!) { clearNodeDescription(nodeId: $id) { description { text } } }`, map[string]any{"id": box.ID.String()})
	var cleared struct {
		ClearNodeDescription struct{ Description *struct{ Text string } }
	}
	_ = json.Unmarshal(r.Data, &cleared)
	if len(r.Errors) > 0 || cleared.ClearNodeDescription.Description != nil {
		t.Fatalf("清除:%+v %+v", r.Errors, cleared)
	}
}
