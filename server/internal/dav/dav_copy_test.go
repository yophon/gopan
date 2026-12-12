package dav_test

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/service"
)

// WebDAV COPY 出来的副本不是上传:名称历史的起点记 initial(和 GraphQL copyNodes 一样);
// 普通 PUT 新建的文件起点照旧是 upload。
func TestWebDAVCopyNameHistory(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	nodes := service.NewNodes(e.pool)
	history := func(name string) string {
		t.Helper()
		var id uuid.UUID
		if err := e.pool.QueryRow(ctx, `SELECT id FROM nodes WHERE owner_id = $1 AND name = $2 AND deleted_at IS NULL`, e.owner, name).Scan(&id); err != nil {
			t.Fatalf("找 %s:%v", name, err)
		}
		rows, err := nodes.NameHistory(ctx, e.owner, id)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, r := range rows {
			out = append(out, r.Kind+":"+r.Name)
		}
		return strings.Join(out, " / ")
	}

	if code, _ := e.do(t, "PUT", "/源.txt", "hello copy", nil); code != 201 {
		t.Fatalf("PUT %d", code)
	}
	if got := history("源.txt"); got != "upload:源.txt" {
		t.Fatalf("PUT 的历史:%s", got)
	}
	if code, body := e.do(t, "COPY", "/源.txt", "", map[string]string{"Destination": e.srv.URL + "/dav/副本.txt"}); code != 201 {
		t.Fatalf("COPY %d %s", code, body)
	}
	if got := history("副本.txt"); got != "initial:副本.txt" {
		t.Fatalf("COPY 出来的副本应记 initial:%s", got)
	}
	// 源文件不受影响
	if got := history("源.txt"); got != "upload:源.txt" {
		t.Fatalf("源文件的历史:%s", got)
	}
	// 文件夹整个 COPY:里面的文件同样记 initial
	if code, _ := e.do(t, "MKCOL", "/夹", "", nil); code != 201 {
		t.Fatalf("MKCOL %d", code)
	}
	if code, _ := e.do(t, "PUT", "/夹/里面.md", "x", nil); code != 201 {
		t.Fatalf("PUT %d", code)
	}
	if code, _ := e.do(t, "COPY", "/夹", "", map[string]string{"Destination": e.srv.URL + "/dav/夹2", "Depth": "infinity"}); code != 201 {
		t.Fatalf("COPY 文件夹 %d", code)
	}
	var copied int
	if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM nodes WHERE owner_id = $1 AND name = '里面.md' AND deleted_at IS NULL`, e.owner).Scan(&copied); err != nil || copied != 2 {
		t.Fatalf("应有两份 里面.md:%d %v", copied, err)
	}
	var kinds []string
	rows, err := e.pool.Query(ctx, `SELECT nn.kind FROM node_names nn JOIN nodes n ON n.id = nn.node_id WHERE n.owner_id = $1 AND n.name = '里面.md' ORDER BY n.created_at`, e.owner)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			t.Fatal(err)
		}
		kinds = append(kinds, k)
	}
	rows.Close()
	if strings.Join(kinds, ",") != "upload,initial" {
		t.Fatalf("PUT 的记 upload、COPY 的记 initial:%v", kinds)
	}
}
