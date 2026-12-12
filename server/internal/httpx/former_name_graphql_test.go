package httpx_test

// searchNodes 认曾用名(doc/45、doc/47):属主自己搜得到只靠以前名字命中的文件并拿到 formerName;
// 分享访客、别的用户搜不到,也拿不到 formerName;别的查询里 formerName 一律为 null。

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/config"
	"github.com/yophon/gopan/server/internal/graph"
	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func TestSearchNodesFormerName(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	nodes := service.NewNodes(pool)
	shares := service.NewShares(q, auth)
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{
		Cfg: &config.Config{TrashTTL: 30 * 24 * time.Hour}, Auth: auth, Nodes: nodes, Shares: shares,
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
	owner, token := register("former_owner")
	_, otherTok := register("former_other")

	dir, err := nodes.CreateFolder(ctx, owner, nil, "资料")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := nodes.CreateFolder(ctx, owner, &dir.ID, "发票-现在"); err != nil {
		t.Fatal(err)
	}
	renamed, err := nodes.CreateFolder(ctx, owner, &dir.ID, "发票-以前")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := nodes.Rename(ctx, owner, renamed.ID, "报销"); err != nil {
		t.Fatal(err)
	}

	type item struct {
		Name       string
		FormerName *string
	}
	search := func(tok, query string, vars map[string]any) ([]item, int) {
		t.Helper()
		r := gqlAuthed(t, h, tok, query, vars)
		if len(r.Errors) > 0 {
			t.Fatalf("searchNodes: %+v", r.Errors)
		}
		var out struct {
			SearchNodes struct {
				Items []item
				Total int
			}
		}
		if err := json.Unmarshal(r.Data, &out); err != nil {
			t.Fatal(err)
		}
		return out.SearchNodes.Items, out.SearchNodes.Total
	}
	const plain = `{ searchNodes(q: "发票") { items { name formerName } total } }`
	const filtered = `query($root: ID!) { searchNodes(q: "发票", filter: { folderId: $root, order: NAME }) { items { name formerName } total } }`

	for _, c := range []struct {
		label string
		query string
		vars  map[string]any
	}{{"不带筛选", plain, nil}, {"带筛选", filtered, map[string]any{"root": dir.ID.String()}}} {
		items, total := search(token, c.query, c.vars)
		if total != 2 || len(items) != 2 || items[0].Name != "发票-现在" || items[0].FormerName != nil ||
			items[1].Name != "报销" || items[1].FormerName == nil || *items[1].FormerName != "发票-以前" {
			t.Fatalf("%s:属主 %+v total %d", c.label, items, total)
		}
	}

	// 别的用户:搜不到
	if items, total := search(otherTok, plain, nil); len(items) != 0 || total != 0 {
		t.Fatalf("别的用户搜到了:%+v", items)
	}
	// 分享访客:只认现在的名字,拿不到 formerName
	sh, err := shares.Create(ctx, owner, dir.ID, nil, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	guest, err := auth.IssueAccessFor(owner, "share:"+sh.ID.String(), uuid.Nil, 30*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if items, total := search(guest, plain, nil); total != 1 || len(items) != 1 || items[0].Name != "发票-现在" || items[0].FormerName != nil {
		t.Fatalf("访客:%+v total %d", items, total)
	}
	// 别的查询里一律为 null
	r := gqlAuthed(t, h, token, `query($id: ID!) { node(id: $id) { formerName } }`, map[string]any{"id": renamed.ID.String()})
	var one struct{ Node struct{ FormerName *string } }
	if err := json.Unmarshal(r.Data, &one); err != nil || len(r.Errors) > 0 || one.Node.FormerName != nil {
		t.Fatalf("node.formerName 应为 null:%+v %v", r.Errors, one.Node.FormerName)
	}
}
