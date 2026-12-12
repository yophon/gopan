package service_test

// 名称历史(doc/45)的集成测试:要 TEST_DB_URL;上传那几条路径另要 TEST_S3_ENDPOINT。

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"image/color"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pressly/goose/v3"

	"github.com/yophon/gopan/server/db"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

// nameHistory 以 "kind:name" 的形式给出历史,新的在前。
func nameHistory(t *testing.T, nodes *service.Nodes, owner, id uuid.UUID) []string {
	t.Helper()
	rows, err := nodes.NameHistory(context.Background(), owner, id)
	if err != nil {
		t.Fatalf("NameHistory(%s): %v", id, err)
	}
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i] = r.Kind + ":" + r.Name
	}
	return out
}

func requireNames(t *testing.T, nodes *service.Nodes, owner, id uuid.UUID, want ...string) {
	t.Helper()
	got := nameHistory(t, nodes, owner, id)
	if strings.Join(got, " / ") != strings.Join(want, " / ") {
		t.Fatalf("名称历史\n got: %v\nwant: %v", got, want)
	}
}

func TestNameHistoryRenamePaths(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	auth := newAuth(pool)
	nodes := service.NewNodes(pool)
	acts := service.NewActivities(pool, nodes)
	res, err := auth.Register(ctx, "nh_owner", "password123", "1.1.1.1")
	if err != nil {
		t.Fatal(err)
	}
	owner := res.User.ID
	rows := func(ids ...uuid.UUID) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM node_names WHERE node_id = ANY($1::uuid[])`, ids).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// 新建:起点 initial;撞名自动改名的新建文件夹,起点就是落下来的名字(不是上传,没有原名可记)
	a, err := nodes.CreateFolder(ctx, owner, nil, "资料")
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, a.ID, "initial:资料")
	dup, err := nodes.CreateFolder(ctx, owner, nil, "资料")
	if err != nil || dup.Name != "资料 (1)" {
		t.Fatalf("撞名新建:%+v %v", dup, err)
	}
	requireNames(t, nodes, owner, dup.ID, "initial:资料 (1)")

	// 改名记一条;改成同样的名字不记;撞名失败的改名(事务回滚)不留痕
	child, err := nodes.CreateFolder(ctx, owner, &a.ID, "子")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := nodes.Rename(ctx, owner, a.ID, "资料2"); err != nil {
		t.Fatal(err)
	}
	if _, err := nodes.Rename(ctx, owner, a.ID, " 资料2 "); err != nil {
		t.Fatal(err)
	}
	_, err = nodes.Rename(ctx, owner, a.ID, "资料 (1)")
	requireCode(t, err, "NAME_CONFLICT")
	requireNames(t, nodes, owner, a.ID, "rename:资料2", "initial:资料")
	if _, err := nodes.Rename(ctx, owner, child.ID, "子2"); err != nil {
		t.Fatal(err)
	}

	// 撤回改名:改回去也是一次改名
	ra, _, err := acts.List(ctx, owner, service.ActivityFilter{Actions: []string{"rename"}, NodeID: &a.ID}, nil, 10)
	if err != nil || len(ra) != 1 {
		t.Fatalf("改名动态:%d %v", len(ra), err)
	}
	if r, err := acts.Undo(ctx, owner, service.UndoSelection{IDs: []int64{ra[0].ID}}); err != nil || r.Done != 1 {
		t.Fatalf("撤回:%+v %v", r, err)
	}
	requireNames(t, nodes, owner, a.ID, "rename:资料", "rename:资料2", "initial:资料")

	// 纯移动(名字没变)不记
	dst, err := nodes.CreateFolder(ctx, owner, nil, "归档")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := nodes.Move(ctx, owner, []uuid.UUID{a.ID}, &dst.ID); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, a.ID, "rename:资料", "rename:资料2", "initial:资料")

	// 复制:新节点从自己的起点记起,不带源的历史(子节点也一样)
	cp, err := nodes.Copy(ctx, owner, []uuid.UUID{a.ID}, nil)
	if err != nil || len(cp) != 1 || cp[0].Name != "资料" {
		t.Fatalf("复制:%+v %v", cp, err)
	}
	requireNames(t, nodes, owner, cp[0].ID, "initial:资料")
	kids, err := nodes.Children(ctx, owner, &cp[0].ID, nil, "NAME", false)
	if err != nil || len(kids.Items) != 1 {
		t.Fatalf("复制的子节点:%+v %v", kids, err)
	}
	requireNames(t, nodes, owner, kids.Items[0].ID, "initial:子2")
	requireNames(t, nodes, owner, child.ID, "rename:子2", "initial:子")

	// 回收站还原避重:原位置被同名占了,自动改的名字记成一次改名;回收站里的也能查
	if err := nodes.Delete(ctx, owner, []uuid.UUID{cp[0].ID}); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, cp[0].ID, "initial:资料")
	if _, err := nodes.CreateFolder(ctx, owner, nil, "资料"); err != nil {
		t.Fatal(err)
	}
	restored, err := nodes.Restore(ctx, owner, []uuid.UUID{cp[0].ID})
	if err != nil || !strings.HasPrefix(restored[0].Name, "资料 (还原 ") {
		t.Fatalf("还原:%+v %v", restored, err)
	}
	requireNames(t, nodes, owner, cp[0].ID, "rename:"+restored[0].Name, "initial:资料")

	// 批量改名:批内互换名字要先挪到临时名,临时名不进历史;整批失败的一条都不留
	x, _ := nodes.CreateFolder(ctx, owner, &dst.ID, "x")
	y, _ := nodes.CreateFolder(ctx, owner, &dst.ID, "y")
	if _, err := nodes.RenameMany(ctx, owner, []service.RenameItem{{ID: x.ID, Name: "y"}, {ID: y.ID, Name: "x"}}); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, x.ID, "rename:y", "initial:x")
	requireNames(t, nodes, owner, y.ID, "rename:x", "initial:y")
	_, err = nodes.RenameMany(ctx, owner, []service.RenameItem{{ID: x.ID, Name: "新"}, {ID: y.ID, Name: "资料"}})
	requireCode(t, err, "NAME_CONFLICT")
	requireNames(t, nodes, owner, x.ID, "rename:y", "initial:x")
	var temp int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM node_names WHERE name LIKE '.gopan-rename-%'`).Scan(&temp); err != nil || temp != 0 {
		t.Fatalf("临时名不该进历史:%d %v", temp, err)
	}

	// WebDAV MKCOL、Agent 建路径:都是 initial
	mk, err := nodes.CreateFolderExact(ctx, owner, &dst.ID, "dav")
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, mk.ID, "initial:dav")
	var deep uuid.UUID
	if _, err := nodes.MCPMutation(ctx, owner, "", []byte("mkdir"), false, func(tn *service.Nodes) (json.RawMessage, error) {
		n, err := tn.EnsurePath(ctx, owner, "/agent/深/层")
		if err != nil {
			return nil, err
		}
		deep = n.ID
		// 同一事务里连改两次(Agent 一次操作里的改名经过):只记最终结果
		if _, err := tn.Rename(ctx, owner, n.ID, "层2"); err != nil {
			return nil, err
		}
		if _, err := tn.Rename(ctx, owner, n.ID, "层3"); err != nil {
			return nil, err
		}
		return json.RawMessage(`{}`), nil
	}); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, deep, "rename:层3", "initial:层")

	// 时间从新到旧
	hist, err := nodes.NameHistory(ctx, owner, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i < len(hist); i++ {
		if hist[i].At.Time.After(hist[i-1].At.Time) {
			t.Fatalf("时间应从新到旧:%v", hist)
		}
	}

	// 只给属主:别人的、不存在的都是 NOT_FOUND
	other, err := auth.Register(ctx, "nh_other", "password123", "1.1.1.2")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := nodes.NameHistory(ctx, other.User.ID, a.ID); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("别人的应 NOT_FOUND:%v", err)
	}
	if _, err := nodes.NameHistory(ctx, owner, uuid.Must(uuid.NewV7())); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("不存在的应 NOT_FOUND:%v", err)
	}

	// 硬删:随节点一起删掉(含子树)
	if rows(a.ID, child.ID) == 0 {
		t.Fatal("删之前应有记录")
	}
	if err := nodes.Delete(ctx, owner, []uuid.UUID{a.ID}); err != nil {
		t.Fatal(err)
	}
	if err := nodes.Purge(ctx, owner, []uuid.UUID{a.ID}); err != nil {
		t.Fatal(err)
	}
	if n := rows(a.ID, child.ID); n != 0 {
		t.Fatalf("硬删后还剩 %d 条", n)
	}
}

// 本迁移之前就有的节点:只记「现在的名字」一个起点(initial),不编造上传名;之后的改名照常记。
func TestNameHistoryMigrationBackfill(t *testing.T) {
	url := os.Getenv("TEST_DB_URL")
	if url == "" {
		t.Skip("TEST_DB_URL 未设置,跳过集成测试")
	}
	sqlDB, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	if _, err := sqlDB.Exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); err != nil {
		t.Fatal(err)
	}
	goose.SetBaseFS(db.Migrations)
	goose.SetLogger(goose.NopLogger())
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}
	if err := goose.UpTo(sqlDB, "migrations", 38); err != nil {
		t.Fatal(err)
	}
	owner, folder, file := uuid.New(), uuid.New(), uuid.New()
	created := time.Date(2024, 3, 1, 8, 0, 0, 0, time.UTC)
	renamed := time.Date(2025, 6, 1, 8, 0, 0, 0, time.UTC)
	for _, stmt := range []struct {
		q    string
		args []any
	}{
		{`INSERT INTO users (id, username, password_hash) VALUES ($1, 'legacy', 'x')`, []any{owner}},
		{`INSERT INTO nodes (id, owner_id, name, kind, created_at, updated_at) VALUES ($1, $2, '老文件夹', 'folder', $3, $3)`, []any{folder, owner, created}},
		{`INSERT INTO nodes (id, owner_id, parent_id, name, kind, created_at, updated_at) VALUES ($1, $2, $3, '改过名.txt', 'file', $4, $5)`, []any{file, owner, folder, created, renamed}},
	} {
		if _, err := sqlDB.Exec(stmt.q, stmt.args...); err != nil {
			t.Fatal(err)
		}
	}
	if err := goose.Up(sqlDB, "migrations"); err != nil {
		t.Fatal(err)
	}
	pool := setupPoolOnly(t, url)
	ctx := context.Background()
	nodes := service.NewNodes(pool)

	hist, err := nodes.NameHistory(ctx, owner, file)
	if err != nil || len(hist) != 1 || hist[0].Kind != "initial" || hist[0].Name != "改过名.txt" || !hist[0].At.Time.Equal(renamed) {
		t.Fatalf("老文件:%+v %v", hist, err)
	}
	if h, _ := nodes.NameHistory(ctx, owner, folder); len(h) != 1 || !h[0].At.Time.Equal(created) {
		t.Fatalf("没改过的老文件夹,起点是建的时刻:%+v", h)
	}
	if _, err := nodes.Rename(ctx, owner, file, "新名.txt"); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, file, "rename:新名.txt", "initial:改过名.txt")

	// 万一有绕过触发器的节点(一行记录都没有):查的时候把现在的名字当起点,改名时先补上改名前的名字
	if _, err := pool.Exec(ctx, `DELETE FROM node_names WHERE node_id = $1`, folder); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, folder, "initial:老文件夹")
	if _, err := nodes.Rename(ctx, owner, folder, "新文件夹"); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, folder, "rename:新文件夹", "initial:老文件夹")

	// 回滚迁移:表、触发器、会话上的列都拿掉,再升回来不出错
	if err := goose.DownTo(sqlDB, "migrations", 38); err != nil {
		t.Fatal(err)
	}
	if err := goose.Up(sqlDB, "migrations"); err != nil {
		t.Fatal(err)
	}
}

func setupPoolOnly(t *testing.T, url string) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestNameHistoryUploadPaths(t *testing.T) {
	pool, obj := setup(t), setupS3(t)
	ctx := context.Background()
	uploads, nodes, owner := newUploads(t, pool, obj)
	stream := func(name, orig string, content []byte) *store.Node {
		t.Helper()
		tmp := "tmp/test/" + uuid.NewString()
		if _, err := obj.PutStream(ctx, tmp, bytes.NewReader(content), "application/octet-stream"); err != nil {
			t.Fatal(err)
		}
		n, err := uploads.CommitStreamed(ctx, owner, nil, name, orig, shaHex(content), int64(len(content)), tmp)
		if err != nil {
			t.Fatal(err)
		}
		return n
	}

	// WebDAV 新建文件:路径里的名字就是上传原名;同名覆盖只换内容,名字历史不动
	first := stream("报告.pdf", "报告.pdf", []byte("v1"))
	requireNames(t, nodes, owner, first.ID, "upload:报告.pdf")
	stream("报告.pdf", "报告.pdf", []byte("v2"))
	requireNames(t, nodes, owner, first.ID, "upload:报告.pdf")

	// 网页上传撞名:先记原名,再记自动改成的名字
	data := []byte("browser upload body")
	sess := stageBrowser(t, uploads, owner, " 报告.pdf ", shaHex(data), data)
	if sess.TargetName != "报告 (1).pdf" {
		t.Fatalf("会话目标名:%s", sess.TargetName)
	}
	n1, err := completeBrowser(t, uploads, owner, sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, n1.ID, "rename:报告 (1).pdf", "upload:报告.pdf")
	h, _ := nodes.NameHistory(ctx, owner, n1.ID)
	if !h[0].At.Time.Equal(h[1].At.Time) {
		t.Fatalf("自动改名与上传是同一时刻:%+v", h)
	}

	// 秒传撞名
	inst, err := uploads.Init(ctx, owner, nil, "报告.pdf", shaHex(data), int64(len(data)))
	if err != nil || !inst.Instant || inst.Node.Name != "报告 (2).pdf" {
		t.Fatalf("秒传:%+v %v", inst, err)
	}
	requireNames(t, nodes, owner, inst.Node.ID, "rename:报告 (2).pdf", "upload:报告.pdf")

	// 没撞名:只有原名一条;之后手动改名照常记
	plain := []byte("plain")
	n2, err := completeBrowser(t, uploads, owner, stageBrowser(t, uploads, owner, "清单.txt", shaHex(plain), plain).ID)
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, n2.ID, "upload:清单.txt")
	if _, err := nodes.Rename(ctx, owner, n2.ID, "清单-终稿.txt"); err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, n2.ID, "rename:清单-终稿.txt", "upload:清单.txt")

	// 本功能之前开的会话(没记原名):不编造上传名
	old := []byte("legacy session")
	ls := stageBrowser(t, uploads, owner, "报告.pdf", shaHex(old), old)
	if _, err := pool.Exec(ctx, `UPDATE upload_sessions SET upload_name = NULL WHERE id = $1`, ls.ID); err != nil {
		t.Fatal(err)
	}
	n3, err := completeBrowser(t, uploads, owner, ls.ID)
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, n3.ID, "initial:"+n3.Name)

	// Agent 直传(定稿在 worker 里)与 Agent 秒传
	ad := []byte("agent body")
	ai, err := uploads.PrepareAgentUpload(ctx, owner, nil, "报告.pdf", int64(len(ad)), "", nil, "single_put", nil)
	if err != nil {
		t.Fatal(err)
	}
	httpPut(t, ai.Transfer.PutURL, ad)
	if _, err := uploads.CompleteAgentTransfer(ctx, owner, ai.Transfer.Session.ID); err != nil {
		t.Fatal(err)
	}
	if ok, err := uploads.ProcessNextAgentTransfer(ctx); err != nil || !ok {
		t.Fatalf("Agent 定稿:%v %v", ok, err)
	}
	av, err := uploads.AgentTransfer(ctx, owner, ai.Transfer.Session.ID, 1, 1)
	if err != nil || av.Session.NodeID == nil {
		t.Fatalf("Agent 会话:%+v %v", av, err)
	}
	an, _ := nodes.Get(ctx, owner, *av.Session.NodeID)
	requireNames(t, nodes, owner, an.ID, "rename:"+an.Name, "upload:报告.pdf")
	sum := shaHex(data)
	ainst, err := uploads.PrepareAgentUpload(ctx, owner, nil, "报告.pdf", int64(len(data)), "", &sum, "auto", nil)
	if err != nil || ainst.Mode != "instant" {
		t.Fatalf("Agent 秒传:%+v %v", ainst, err)
	}
	requireNames(t, nodes, owner, ainst.Node.ID, "rename:"+ainst.Node.Name, "upload:报告.pdf")

	// 服务端自己落的文件(离线下载、解压):不是上传,起点 initial(撞名就是改后的名字)
	sd := []byte("staged")
	tmp := "tmp/test/" + uuid.NewString()
	if _, err := obj.PutStream(ctx, tmp, bytes.NewReader(sd), "application/octet-stream"); err != nil {
		t.Fatal(err)
	}
	sn, err := uploads.CommitStaged(ctx, service.StagedFile{Owner: owner, Name: "报告.pdf", Sha: shaHex(sd), Size: int64(len(sd)), TmpKey: tmp})
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, nodes, owner, sn.ID, "initial:"+sn.Name)
	if sn.Name == "报告.pdf" {
		t.Fatal("应撞名改名")
	}
}

func TestNameHistoryGuestUploads(t *testing.T) {
	f := newShareUploadFixture(t)

	// 收集链接:两个访客都传 IMG_0001.jpg,后到的落库时才改名
	r := f.create(t, service.FileRequestInput{Title: "照片"}, "")
	a, b := f.open(t, r.Token, "", ""), f.open(t, r.Token, "", "")
	if _, err := f.upload(t, a, "IMG_0001.jpg", []byte("a")); err != nil {
		t.Fatal(err)
	}
	if _, err := f.upload(t, b, "IMG_0001.jpg", []byte("b")); err != nil {
		t.Fatal(err)
	}
	kids := f.childNames(t, f.folder)
	requireNames(t, f.nodes, f.owner, kids["IMG_0001.jpg"].ID, "upload:IMG_0001.jpg")
	requireNames(t, f.nodes, f.owner, kids["IMG_0001 (1).jpg"].ID, "rename:IMG_0001 (1).jpg", "upload:IMG_0001.jpg")

	// 分享上传
	s1, err := f.put(t, f.folder, "笔记.md", "小王", []byte("1"))
	if err != nil {
		t.Fatal(err)
	}
	s2, err := f.put(t, f.folder, "笔记.md", "小李", []byte("2"))
	if err != nil {
		t.Fatal(err)
	}
	requireNames(t, f.nodes, f.owner, s1.ID, "upload:笔记.md")
	requireNames(t, f.nodes, f.owner, s2.ID, "rename:"+s2.Name, "upload:笔记.md")
}

func TestNameHistoryImageHost(t *testing.T) {
	f := newV34Fixture(t, nil)
	up := func(name string) *service.ImageResult {
		t.Helper()
		res, err := f.links.UploadImage(t.Context(), service.ImageUpload{Owner: f.owner, Name: name, Body: bytes.NewReader(pngBytes(t, color.White)), Meta: service.LinkMeta{Source: "api"}})
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	// 剪贴板的 image.png 换成时间戳名:原名照记,改成的名字记成一次改名
	r1 := up("image.png")
	requireNames(t, f.nodes, f.owner, r1.NodeID, "rename:"+r1.Name, "upload:image.png")
	// 客户端带了本机路径:只记文件名
	r2 := up(`D:\图\猫.png`)
	if r2.Name != "猫.png" {
		t.Fatalf("名字:%s", r2.Name)
	}
	requireNames(t, f.nodes, f.owner, r2.NodeID, "upload:猫.png")
}
