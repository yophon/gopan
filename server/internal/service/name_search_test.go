package service_test

// 属主自己的文件名搜索也认曾用名(name_search.go,doc/45 接进 doc/47):现在的名字命中的排前,
// 只有曾用名命中的排后并带上最近那个命中的曾用名;跨页不重不漏;范围、筛选、总数照旧;
// MCP(Search)、分享访客(SearchInSubtree)、别人都搜不到历史名。

import (
	"fmt"
	"testing"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/service"
)

func hitNamesFormer(page *service.Page[service.NameHit]) ([]string, map[string]string) {
	var out []string
	former := map[string]string{}
	for _, h := range page.Items {
		out = append(out, h.Name)
		if h.FormerName != nil {
			former[h.Name] = *h.FormerName
		}
	}
	return out, former
}

func TestSearchOwnFormerNames(t *testing.T) {
	pool := setup(t)
	ctx := t.Context()
	nodes := service.NewNodes(pool)
	owner := newContentUser(t, pool)
	rename := func(id uuid.UUID, name string) {
		t.Helper()
		if _, err := nodes.Rename(ctx, owner, id, name); err != nil {
			t.Fatal(err)
		}
	}

	work, err := nodes.CreateFolder(ctx, owner, nil, "工作")
	if err != nil {
		t.Fatal(err)
	}
	// 现在的名字就命中
	seedSized(t, pool, owner, nil, "季度报告.pdf", "application/pdf", 10)
	// 现在和以前都命中:只出现一次、算现在命中、不给曾用名
	both := seedSized(t, pool, owner, nil, "报告A.txt", "text/plain", 10)
	rename(both, "报告B.txt")
	// 只有以前的名字命中;改过两次,曾用名取最近命中的那个
	twice := seedSized(t, pool, owner, &work.ID, "报告初稿.docx", "application/msword", 10)
	rename(twice, "年度报告v2.docx")
	rename(twice, "总结.docx")
	// 上传原名(撞名自动改名之前)命中:定稿时起点记成 upload
	uploaded := seedSized(t, pool, owner, nil, "IMG_0001.png", "image/png", 10)
	if _, err := pool.Exec(ctx, `UPDATE node_names SET kind = 'upload', name = '报告截图.png' WHERE node_id = $1`, uploaded); err != nil {
		t.Fatal(err)
	}
	// 文件夹改过名也算
	if _, err := nodes.CreateFolder(ctx, owner, &work.ID, "周报告"); err != nil {
		t.Fatal(err)
	}
	folder, err := nodes.CreateFolder(ctx, owner, &work.ID, "报告归档")
	if err != nil {
		t.Fatal(err)
	}
	rename(folder.ID, "归档")
	// 进了回收站的不出现
	trashed := seedSized(t, pool, owner, nil, "报告废稿.txt", "text/plain", 10)
	rename(trashed, "废稿.txt")
	if err := nodes.Delete(ctx, owner, []uuid.UUID{trashed}); err != nil {
		t.Fatal(err)
	}
	// 别人的历史名搜不到
	other := newContentUser(t, pool)
	otherID := seedSized(t, pool, other, nil, "报告-别人的.pdf", "application/pdf", 10)
	if _, err := service.NewNodes(pool).Rename(ctx, other, otherID, "别人的.pdf"); err != nil {
		t.Fatal(err)
	}

	page, err := nodes.SearchOwn(ctx, owner, "报告", nil)
	if err != nil {
		t.Fatal(err)
	}
	got, former := hitNamesFormer(page)
	if int(page.Total) != len(got) || len(got) != 6 {
		t.Fatalf("应搜到 6 个,total %d:%v", page.Total, got)
	}
	if !sameSet(got[:3], []string{"季度报告.pdf", "报告B.txt", "周报告"}) || !sameSet(got[3:], []string{"总结.docx", "IMG_0001.png", "归档"}) {
		t.Fatalf("现在的名字命中应排前:%v", got)
	}
	want := map[string]string{"总结.docx": "年度报告v2.docx", "IMG_0001.png": "报告截图.png", "归档": "报告归档"}
	if fmt.Sprint(former) != fmt.Sprint(want) {
		t.Fatalf("曾用名 %v,应为 %v", former, want)
	}
	// 组内照旧按修改时间新到旧
	for i := 1; i < len(page.Items); i++ {
		a, b := page.Items[i-1], page.Items[i]
		if (a.FormerName == nil) == (b.FormerName == nil) && a.UpdatedAt.Time.Before(b.UpdatedAt.Time) {
			t.Fatalf("组内没按修改时间排:%v", got)
		}
	}
	// 不分大小写,和现在的名字一样
	if p, err := nodes.SearchOwn(ctx, owner, "img_0001", nil); err != nil || len(p.Items) != 1 || p.Items[0].FormerName != nil {
		t.Fatalf("按现在的名字不分大小写:%v %+v", err, p)
	}

	// MCP 走的 Search、分享访客走的 SearchInSubtree 只认现在的名字
	if p, err := nodes.Search(ctx, owner, "报告", nil); err != nil || !sameSet(names(p), []string{"季度报告.pdf", "报告B.txt", "周报告"}) {
		t.Fatalf("Search 不该认曾用名:%v %v", err, names(p))
	}
	if p, err := nodes.SearchInSubtree(ctx, work.ID, "报告", nil); err != nil || len(p.Items) != 1 || p.Items[0].Name != "周报告" {
		t.Fatalf("访客搜索不该认曾用名:%v %+v", err, p)
	}
	if p, err := nodes.SearchOwn(ctx, other, "报告", nil); err != nil || len(p.Items) != 1 || p.Items[0].Name != "别人的.pdf" {
		t.Fatalf("别人只该搜到自己的:%v %+v", err, p)
	}

	// 筛选:只搜「工作」里、按名字排;范围和总数照旧,仍是现在命中的排前
	fp, err := nodes.SearchOwnFiltered(ctx, owner, "报告", service.SearchFilter{Root: &work.ID, Order: "NAME"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	got, former = hitNamesFormer(fp)
	if fmt.Sprint(got) != "[周报告 归档 总结.docx]" || int(fp.Total) != 3 || former["总结.docx"] != "年度报告v2.docx" || former["归档"] != "报告归档" {
		t.Fatalf("只搜「工作」按名字:%v total %d former %v", got, fp.Total, former)
	}
	fp, err = nodes.SearchOwnFiltered(ctx, owner, "报告", service.SearchFilter{Types: []string{"image"}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got, former = hitNamesFormer(fp); fmt.Sprint(got) != "[IMG_0001.png]" || former["IMG_0001.png"] != "报告截图.png" || fp.Total != 1 {
		t.Fatalf("类型筛选:%v %v total %d", got, former, fp.Total)
	}
	// 关键词为空只按筛选找:不查历史,不给曾用名
	fp, err = nodes.SearchOwnFiltered(ctx, owner, "", service.SearchFilter{Root: &work.ID}, nil)
	if err != nil {
		t.Fatal(err)
	}
	got, former = hitNamesFormer(fp)
	if !sameSet(got, []string{"周报告", "归档", "总结.docx"}) || len(former) != 0 || fp.Total != 3 {
		t.Fatalf("空关键词:%v former %v total %d", got, former, fp.Total)
	}
	if p, err := nodes.SearchOwn(ctx, owner, "  ", nil); err != nil || len(p.Items) != 0 {
		t.Fatalf("没关键词也没筛选应该什么都没有:%v %+v", err, p)
	}
}

func TestSearchOwnPagesAcrossGroups(t *testing.T) {
	pool := setup(t)
	ctx := t.Context()
	nodes := service.NewNodes(pool)
	owner := newContentUser(t, pool)
	dir, err := nodes.CreateFolder(ctx, owner, nil, "很多")
	if err != nil {
		t.Fatal(err)
	}
	// 150 个现在叫 hit-*,150 个以前叫 hit-*、现在改成 x-*:一页 200,两组跨在第一页末尾
	const n = 150
	for i := range n {
		seedSized(t, pool, owner, &dir.ID, fmt.Sprintf("hit-%03d.txt", i), "text/plain", int64(i+1))
		id := seedSized(t, pool, owner, &dir.ID, fmt.Sprintf("hit-old-%03d.txt", i), "text/plain", int64(i+1))
		if _, err := nodes.Rename(ctx, owner, id, fmt.Sprintf("x-%03d.txt", i)); err != nil {
			t.Fatal(err)
		}
	}

	check := func(label string, fetch func(cursor *string) (*service.Page[service.NameHit], error)) []service.NameHit {
		t.Helper()
		seen := map[uuid.UUID]bool{}
		var all []service.NameHit
		var cursor *string
		pages := 0
		for {
			page, err := fetch(cursor)
			if err != nil {
				t.Fatal(err)
			}
			pages++
			if page.Total != 2*n {
				t.Fatalf("%s:total %d", label, page.Total)
			}
			for _, h := range page.Items {
				if seen[h.ID] {
					t.Fatalf("%s:%s 重复", label, h.Name)
				}
				seen[h.ID] = true
				all = append(all, h)
			}
			if page.NextCursor == nil {
				break
			}
			cursor = page.NextCursor
		}
		if len(all) != 2*n || pages != 2 {
			t.Fatalf("%s:翻完应 %d 个两页,got %d 个 %d 页", label, 2*n, len(all), pages)
		}
		for i, h := range all {
			if hist := h.FormerName != nil; hist != (i >= n) {
				t.Fatalf("%s:第 %d 个 %s 分组不对(现在命中的应全在前)", label, i, h.Name)
			}
			if h.FormerName != nil && *h.FormerName != "hit-old-"+h.Name[2:] {
				t.Fatalf("%s:%s 的曾用名 %s", label, h.Name, *h.FormerName)
			}
		}
		return all
	}

	all := check("键集", func(c *string) (*service.Page[service.NameHit], error) { return nodes.SearchOwn(ctx, owner, "HIT-", c) })
	for i := 1; i < len(all); i++ {
		a, b := all[i-1], all[i]
		if (a.FormerName == nil) == (b.FormerName == nil) && a.UpdatedAt.Time.Before(b.UpdatedAt.Time) {
			t.Fatalf("组内没按修改时间排:%s 在 %s 前", a.Name, b.Name)
		}
	}
	all = check("按名字", func(c *string) (*service.Page[service.NameHit], error) {
		return nodes.SearchOwnFiltered(ctx, owner, "hit-", service.SearchFilter{Root: &dir.ID, Order: "NAME"}, c)
	})
	for i := 1; i < len(all); i++ {
		if a, b := all[i-1], all[i]; (a.FormerName == nil) == (b.FormerName == nil) && a.Name > b.Name {
			t.Fatalf("组内没按名字排:%s 在 %s 前", a.Name, b.Name)
		}
	}
	// 拿旧搜索(不认曾用名)的游标来:从头开始,不报错
	old, err := nodes.SearchFiltered(ctx, owner, "", service.SearchFilter{Root: &dir.ID}, nil)
	if err != nil || old.NextCursor == nil {
		t.Fatalf("旧搜索应有下一页:%v", err)
	}
	if p, err := nodes.SearchOwnFiltered(ctx, owner, "hit-", service.SearchFilter{Root: &dir.ID}, old.NextCursor); err != nil || len(p.Items) != 200 || p.Items[0].FormerName != nil {
		t.Fatalf("旧游标应从头来:%v", err)
	}
	if p, err := nodes.SearchOwn(ctx, owner, "hit-", old.NextCursor); err != nil || len(p.Items) != 200 || p.Items[0].FormerName != nil {
		t.Fatalf("旧游标应从头来:%v", err)
	}
}
