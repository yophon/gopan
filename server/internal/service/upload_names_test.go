package service_test

// 上传撞名(要 TEST_DB_URL + TEST_S3_ENDPOINT):
// 同一个文件夹同时传好几个同名文件都要成功(落库时重新挑名字,名称历史记成 [rename x (n), upload x]);
// 超长名字撞名后自动改出的名字不超过 255 字节,之后还能复制、改名。

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

// drainBrowserUploads 几个 worker 同时把待定稿的网页上传都处理掉。
func drainBrowserUploads(t *testing.T, u *service.Uploads, workers int) {
	t.Helper()
	var wg sync.WaitGroup
	errs := make(chan error, workers)
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				ok, err := u.ProcessNextBrowserUpload(t.Context())
				if err != nil {
					errs <- err
					return
				}
				if !ok {
					return
				}
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("定稿出错:%v", err)
	}
}

func TestConcurrentSameNameBrowserUploads(t *testing.T) {
	pool, obj := setup(t), setupS3(t)
	u, nodes, owner := newUploads(t, pool, obj)
	const n = 5
	// 先都开好会话、传完分片:开会话时还没有同名文件,五个会话挑到的都是「同名.txt」
	sessions := make([]store.UploadSession, n)
	for i := range n {
		data := []byte(fmt.Sprintf("content %d", i))
		sessions[i] = stageBrowser(t, u, owner, "同名.txt", shaHex(data), data)
		if sessions[i].TargetName != "同名.txt" {
			t.Fatalf("会话 %d 目标名:%s", i, sessions[i].TargetName)
		}
	}
	// 五个一起「完成」,再由几个 worker 同时定稿
	var wg sync.WaitGroup
	for _, s := range sessions {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := u.Complete(t.Context(), owner, s.ID, nil)
			var se *service.Error
			if !errors.As(err, &se) || se.Code != "UPLOAD_PROCESSING" {
				t.Errorf("complete %s: %v", s.ID, err)
			}
		}()
	}
	wg.Wait()
	drainBrowserUploads(t, u, 3)

	names := map[string]uuid.UUID{}
	for _, s := range sessions {
		node, err := u.Complete(t.Context(), owner, s.ID, nil)
		if err != nil {
			t.Fatalf("会话 %s 应成功:%v", s.ID, err)
		}
		names[node.Name] = node.ID
	}
	got := make([]string, 0, len(names))
	for name := range names {
		got = append(got, name)
	}
	sort.Strings(got)
	want := []string{"同名 (1).txt", "同名 (2).txt", "同名 (3).txt", "同名 (4).txt", "同名.txt"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("名字:%v", got)
	}
	requireNames(t, nodes, owner, names["同名.txt"], "upload:同名.txt")
	for i := 1; i < n; i++ {
		name := fmt.Sprintf("同名 (%d).txt", i)
		requireNames(t, nodes, owner, names[name], "rename:"+name, "upload:同名.txt")
	}
}

func TestConcurrentSameNameInstantUploads(t *testing.T) {
	pool, obj := setup(t), setupS3(t)
	u, nodes, owner := newUploads(t, pool, obj)
	data := []byte("instant body")
	first, err := completeBrowser(t, u, owner, stageBrowser(t, u, owner, "秒传.bin", shaHex(data), data).ID)
	if err != nil {
		t.Fatal(err)
	}
	// 同一份内容同时再传 4 次:都走秒传,挑名字时都看到「秒传 (1).bin」空着
	const n = 4
	var wg sync.WaitGroup
	results := make([]*service.InitResult, n)
	errs := make([]error, n)
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i], errs[i] = u.Init(t.Context(), owner, nil, "秒传.bin", shaHex(data), int64(len(data)))
		}()
	}
	wg.Wait()
	seen := map[string]bool{first.Name: true}
	for i := range n {
		if errs[i] != nil || results[i] == nil || !results[i].Instant {
			t.Fatalf("秒传 %d:%+v %v", i, results[i], errs[i])
		}
		name := results[i].Node.Name
		if seen[name] {
			t.Fatalf("名字重复:%s", name)
		}
		seen[name] = true
		requireNames(t, nodes, owner, results[i].Node.ID, "rename:"+name, "upload:秒传.bin")
	}
	if len(seen) != n+1 {
		t.Fatalf("应有 %d 个文件:%v", n+1, seen)
	}
}

func TestConcurrentSameNameAgentUploads(t *testing.T) {
	pool, obj := setup(t), setupS3(t)
	u, nodes, owner := newUploads(t, pool, obj)
	// 两次 Agent 直传都在准备时挑到「a.bin」
	var ids []uuid.UUID
	for i := range 2 {
		body := []byte(fmt.Sprintf("agent %d", i))
		init, err := u.PrepareAgentUpload(t.Context(), owner, nil, "a.bin", int64(len(body)), "", nil, "single_put", nil)
		if err != nil || init.Transfer == nil {
			t.Fatalf("prepare %d: %+v %v", i, init, err)
		}
		if init.Transfer.Session.TargetName != "a.bin" {
			t.Fatalf("目标名:%s", init.Transfer.Session.TargetName)
		}
		httpPut(t, init.Transfer.PutURL, body)
		if _, err := u.CompleteAgentTransfer(t.Context(), owner, init.Transfer.Session.ID); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, init.Transfer.Session.ID)
	}
	for range 2 {
		if ok, err := u.ProcessNextAgentTransfer(t.Context()); err != nil || !ok {
			t.Fatalf("定稿:%v %v", ok, err)
		}
	}
	got := map[string]uuid.UUID{}
	for _, id := range ids {
		v, err := u.AgentTransfer(t.Context(), owner, id, 1, 1)
		if err != nil || v.Session.NodeID == nil {
			t.Fatalf("会话 %s 应成功:%+v %v", id, v, err)
		}
		n, err := nodes.Get(t.Context(), owner, *v.Session.NodeID)
		if err != nil {
			t.Fatal(err)
		}
		got[n.Name] = n.ID
	}
	if len(got) != 2 || got["a.bin"] == uuid.Nil || got["a (1).bin"] == uuid.Nil {
		t.Fatalf("名字:%v", got)
	}
	requireNames(t, nodes, owner, got["a (1).bin"], "rename:a (1).bin", "upload:a.bin")
	requireNames(t, nodes, owner, got["a.bin"], "upload:a.bin")
}

func TestLongNameAutoRenameStaysValid(t *testing.T) {
	pool, obj := setup(t), setupS3(t)
	u, nodes, owner := newUploads(t, pool, obj)
	ctx := t.Context()
	for _, long := range []string{
		strings.Repeat("x", 250) + ".txt", // 254 字节
		strings.Repeat("中", 83) + ".txt",  // 253 字节,截短时不能截坏字符
	} {
		var made []*store.Node
		for i := range 2 {
			data := []byte(fmt.Sprintf("%s-%d", long[:3], i))
			n, err := completeBrowser(t, u, owner, stageBrowser(t, u, owner, long, shaHex(data), data).ID)
			if err != nil {
				t.Fatalf("第 %d 次上传:%v", i, err)
			}
			made = append(made, n)
		}
		second := made[1]
		if len(second.Name) > 255 || !utf8.ValidString(second.Name) || !strings.HasSuffix(second.Name, " (1).txt") {
			t.Fatalf("自动改名:%d 字节 %q", len(second.Name), second.Name)
		}
		requireNames(t, nodes, owner, second.ID, "rename:"+second.Name, "upload:"+long)
		// 能复制(复制到同一个文件夹会再撞名一次)、能改名、能改回
		copies, err := nodes.Copy(ctx, owner, []uuid.UUID{second.ID}, nil)
		if err != nil || len(copies) != 1 || len(copies[0].Name) > 255 || !utf8.ValidString(copies[0].Name) {
			t.Fatalf("复制:%+v %v", copies, err)
		}
		if _, err := nodes.Rename(ctx, owner, second.ID, "改个短名.txt"); err != nil {
			t.Fatalf("改名:%v", err)
		}
		if _, err := nodes.Rename(ctx, owner, second.ID, second.Name); err != nil {
			t.Fatalf("改回原名:%v", err)
		}
	}
}
