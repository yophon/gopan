package service_test

// 图片识字(doc/37 三)的集成测试:能选的模型和估花费、排队条件(只排打开了开关的人的文件、同一份内容只识一次)、
// 回填按今天剩下的张数、识出来写进内容搜索并按 vision_text 记账、每日张数、暂停原因、失败三次不再试、
// 服务被自动停用时放回去、预览图还没好过一会儿再来、不是图的不再试、文字提取不覆盖识出来的字。
// 模型服务是本机假的,取图换成假的(不用对象存储)。

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"crypto/rand"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/fulltext"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

// fakeVisionUpstream 假的 OpenAI 兼容服务:按排好的回应依次回(没排的回一张发票),记下每次请求的图张数和说明。
type fakeVisionUpstream struct {
	mu       sync.Mutex
	replies  []func(w http.ResponseWriter)
	images   []int
	prompts  []string
	bodies   []string
	requests int
}

func (f *fakeVisionUpstream) push(r func(w http.ResponseWriter)) {
	f.mu.Lock()
	f.replies = append(f.replies, r)
	f.mu.Unlock()
}

func (f *fakeVisionUpstream) handler(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/v1/chat/completions" {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	body, _ := io.ReadAll(r.Body)
	var req struct {
		Messages []struct {
			Content []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		} `json:"messages"`
	}
	_ = json.Unmarshal(body, &req)
	n, prompt := 0, ""
	if len(req.Messages) > 0 {
		for _, c := range req.Messages[0].Content {
			if c.Type == "image_url" {
				n++
			} else {
				prompt = c.Text
			}
		}
	}
	f.mu.Lock()
	f.requests++
	f.bodies = append(f.bodies, string(body))
	f.images = append(f.images, n)
	f.prompts = append(f.prompts, prompt)
	var reply func(w http.ResponseWriter)
	if len(f.replies) > 0 {
		reply, f.replies = f.replies[0], f.replies[1:]
	}
	f.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	if reply != nil {
		reply(w)
		return
	}
	_, _ = io.WriteString(w, `{"choices":[{"message":{"role":"assistant","content":"一张增值税发票\n发票号码 77881234\n金额 100 元"}}],
		"usage":{"prompt_tokens":1500,"completion_tokens":40}}`)
}

type visionFixture struct {
	pool       *pgxpool.Pool
	ai         *service.AI
	vision     *service.AIVision
	up         *fakeVisionUpstream
	site       service.AIProvider
	boss, kid  uuid.UUID
	other      uuid.UUID
	imageCalls map[uuid.UUID]int
	imgErr     map[uuid.UUID]error
	pages      map[uuid.UUID]int
	mu         sync.Mutex
}

func newVisionFixture(t *testing.T) *visionFixture {
	pool := setup(t)
	ctx := t.Context()
	auth := newAuth(pool)
	admin := service.NewAdmin(store.New(pool), 1<<30)
	ai := service.NewAI(pool, admin, []byte("test-secret-0123456789abcdef0123"))
	reg := func(name string, isAdmin bool) uuid.UUID {
		r, err := auth.Register(ctx, name+"_"+uuid.NewString()[:6], "password123", "1.1.1.1")
		if err != nil {
			t.Fatal(err)
		}
		if isAdmin {
			if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = true WHERE id = $1`, r.User.ID); err != nil {
				t.Fatal(err)
			}
		}
		return r.User.ID
	}
	f := &visionFixture{pool: pool, ai: ai, up: &fakeVisionUpstream{}, boss: reg("boss", true), kid: reg("kid", false), other: reg("other", false),
		imageCalls: map[uuid.UUID]int{}, imgErr: map[uuid.UUID]error{}, pages: map[uuid.UUID]int{}}
	srv := httptest.NewServer(http.HandlerFunc(f.up.handler))
	t.Cleanup(srv.Close)
	key := "sk-good"
	site, err := ai.CreateProvider(ctx, f.boss, true, service.AIProviderInput{Name: "看图的", Kind: "openai", BaseURL: srv.URL + "/v1", Models: []string{"vis-1", "txt-1"}, Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	yes, one, two := true, 1.0, 2.0
	if _, err := ai.UpdateModels(ctx, f.boss, site.ID, []service.AIModelChange{
		{Model: "vis-1", Override: &service.AIModelMeta{Vision: &yes, Price: &service.AIPrice{In: &one, Out: &two, Currency: "USD"}}},
	}); err != nil {
		t.Fatal(err)
	}
	f.site = site
	f.vision = service.NewAIVision(pool, ai, nil, admin)
	f.vision.SetImageSource(func(ctx context.Context, blob uuid.UUID, name string, maxPx, maxPages int) ([][]byte, error) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.imageCalls[blob]++
		if err := f.imgErr[blob]; err != nil {
			return nil, err
		}
		n := max(1, f.pages[blob])
		out := make([][]byte, n)
		for i := range out {
			out[i] = []byte{0xff, 0xd8, 0xff, byte(i)}
		}
		return out, nil
	})
	return f
}

// file 一份内容 + 一个文件,文字提取已经写过(status)。
func (f *visionFixture) file(t *testing.T, owner uuid.UUID, name, mime, status string, created time.Time) uuid.UUID {
	t.Helper()
	ctx := t.Context()
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	blob := uuid.New()
	if _, err := f.pool.Exec(ctx, `INSERT INTO blobs (id, sha256, size, mime, ref_count, verified) VALUES ($1, $2, 1000, $3, 1, true)`, blob, hex.EncodeToString(b), mime); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO nodes (id, owner_id, name, kind, blob_id, created_at, updated_at) VALUES ($1, $2, $3, 'file', $4, $5, $5)`,
		uuid.New(), owner, name, blob, created); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO blob_texts (blob_id, status, extractor) VALUES ($1, $2, $3)`, blob, status, fulltext.Version); err != nil {
		t.Fatal(err)
	}
	return blob
}

func (f *visionFixture) taskStatus(t *testing.T, blob uuid.UUID) string {
	t.Helper()
	var st string
	if err := f.pool.QueryRow(t.Context(), `SELECT status FROM tasks WHERE kind = 'vision_text' AND blob_id = $1`, blob).Scan(&st); err != nil {
		return ""
	}
	return st
}

func (f *visionFixture) text(t *testing.T, blob uuid.UUID) (status, method, content string, attempts int) {
	t.Helper()
	if err := f.pool.QueryRow(t.Context(), `SELECT status, method, content, vision_attempts FROM blob_texts WHERE blob_id = $1`, blob).
		Scan(&status, &method, &content, &attempts); err != nil {
		t.Fatal(err)
	}
	return
}

func TestAIVisionSettings(t *testing.T) {
	f := newVisionFixture(t)
	ctx := t.Context()
	v := f.vision

	// 能选的:只有资料里能看图的;普通用户看不了站点设置
	if _, err := v.Settings(ctx, f.kid); aiCode(err) != "FORBIDDEN" {
		t.Fatalf("kid reads settings: %v", err)
	}
	view, err := v.Settings(ctx, f.boss)
	if err != nil || view.Enabled || view.DailyLimit != 200 || view.Paused != "还没打开" || len(view.Candidates) != 1 || view.Candidates[0].Model != "vis-1" {
		t.Fatalf("initial: %+v %v", view, err)
	}
	pid := f.site.ID
	if _, err := v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, Provider: &pid, Model: "txt-1", DailyLimit: 10}); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("non-vision model: %v", err)
	}
	if _, err := v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, DailyLimit: 10}); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("enabled without model: %v", err)
	}
	if _, err := v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, Provider: &pid, Model: "vis-1", DailyLimit: 0}); aiCode(err) != "INVALID_INPUT" {
		t.Fatalf("zero limit: %v", err)
	}
	view, err = v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, Provider: &pid, Model: "vis-1", DailyLimit: 200})
	if err != nil || view.Paused != "" || !view.Enabled {
		t.Fatalf("enable: %+v %v", view, err)
	}
	// 估花费:每张 1500 输入 + 300 输出,200 张,输入 $1 / 输出 $2 每百万 → 0.42
	if view.Estimate == nil || view.Estimate.Currency != "USD" || view.Estimate.Amount < 0.4199 || view.Estimate.Amount > 0.4201 {
		t.Fatalf("estimate: %+v", view.Estimate)
	}
	// 停着的原因跟着服务和模型走
	if _, err := f.ai.SetProviderState(ctx, f.boss, f.site.ID, false); err != nil {
		t.Fatal(err)
	}
	if view, _ := v.Settings(ctx, f.boss); !strings.Contains(view.Paused, "停用") {
		t.Fatalf("paused when provider off: %q", view.Paused)
	}
	if _, err := f.ai.SetProviderState(ctx, f.boss, f.site.ID, true); err != nil {
		t.Fatal(err)
	}
	off := false
	if _, err := f.ai.UpdateModels(ctx, f.boss, f.site.ID, []service.AIModelChange{{Model: "vis-1", Enabled: &off}}); err != nil {
		t.Fatal(err)
	}
	if view, _ := v.Settings(ctx, f.boss); !strings.Contains(view.Paused, "模型「vis-1」停用了") {
		t.Fatalf("paused when model off: %q", view.Paused)
	}

	// 个人开关:默认关,站点开着能看到
	mine, err := v.Mine(ctx, f.kid)
	if err != nil || mine.Enabled || !mine.SiteEnabled {
		t.Fatalf("mine: %+v %v", mine, err)
	}
	if mine, err = v.SetMine(ctx, f.kid, true); err != nil || !mine.Enabled {
		t.Fatalf("set mine: %+v %v", mine, err)
	}
}

func TestAIVisionQueueAndRecognize(t *testing.T) {
	f := newVisionFixture(t)
	ctx := t.Context()
	v := f.vision
	pid := f.site.ID
	if _, err := v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, Provider: &pid, Model: "vis-1", DailyLimit: 2}); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	old := f.file(t, f.kid, "旧截图.png", "image/png", "unsupported", now.Add(-48*time.Hour))
	invoice := f.file(t, f.kid, "发票.jpg", "image/jpeg", "unsupported", now.Add(-time.Hour))
	scan := f.file(t, f.kid, "合同扫描.pdf", "application/pdf", "empty", now.Add(-2*time.Hour))
	notMine := f.file(t, f.other, "别人的.png", "image/png", "unsupported", now)
	textFile := f.file(t, f.kid, "笔记.txt", "text/plain", "done", now)
	f.pages[scan] = 3

	// 没打开个人开关:不排
	if n, err := v.Backfill(ctx); err != nil || n != 0 {
		t.Fatalf("backfill before opt-in: %d %v", n, err)
	}
	if _, err := v.SetMine(ctx, f.kid, true); err != nil {
		t.Fatal(err)
	}
	// 回填:今天能识 2 张,从新到旧(发票、扫描件),旧截图等明天
	if n, err := v.Backfill(ctx); err != nil || n != 2 {
		t.Fatalf("backfill: %d %v", n, err)
	}
	if f.taskStatus(t, invoice) != "pending" || f.taskStatus(t, scan) != "pending" || f.taskStatus(t, old) != "" {
		t.Fatalf("queued: invoice %q scan %q old %q", f.taskStatus(t, invoice), f.taskStatus(t, scan), f.taskStatus(t, old))
	}
	// 随传随排:别人没开的不排,不是图的不排
	v.MaybeEnqueue(ctx, notMine)
	v.MaybeEnqueue(ctx, textFile)
	if f.taskStatus(t, notMine) != "" || f.taskStatus(t, textFile) != "" {
		t.Fatalf("enqueued ineligible: %q %q", f.taskStatus(t, notMine), f.taskStatus(t, textFile))
	}

	// 识两张
	if !v.Step(ctx) || !v.Step(ctx) {
		t.Fatal("step should process")
	}
	st, method, content, _ := f.text(t, invoice)
	if st != "done" || method != "vision" || !strings.Contains(content, "77881234") || !strings.HasPrefix(content, "一张增值税发票") {
		t.Fatalf("invoice text: %s %s %q", st, method, content)
	}
	// 预览里「识别出的文字」:自己的有;别人看不到;普通文档提取的(纯文本文件)不算
	nodeOf := func(blob uuid.UUID) uuid.UUID {
		var id uuid.UUID
		if err := f.pool.QueryRow(t.Context(), `SELECT id FROM nodes WHERE blob_id = $1`, blob).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	// 行保留着:第一行是描述,之后是原文(全文归一化只在行内做)
	if got, err := f.vision.RecognizedText(t.Context(), f.kid, nodeOf(invoice)); err != nil || got == nil || *got != "一张增值税发票\n发票号码 77881234\n金额 100 元" {
		t.Fatalf("recognized text: %v %v", got, err)
	}
	if got, err := f.vision.RecognizedText(t.Context(), f.other, nodeOf(invoice)); err != nil || got != nil {
		t.Fatalf("someone else's recognized text: %v %v", got, err)
	}
	if got, err := f.vision.RecognizedText(t.Context(), f.kid, nodeOf(textFile)); err != nil || got != nil {
		t.Fatalf("parsed text counted as recognized: %v %v", got, err)
	}
	if f.taskStatus(t, invoice) != "done" || f.taskStatus(t, scan) != "done" {
		t.Fatalf("tasks after: %q %q", f.taskStatus(t, invoice), f.taskStatus(t, scan))
	}
	// 扫描件三页一起发,说明是「前 3 页」那一种
	f.up.mu.Lock()
	gotPages := false
	for i, n := range f.up.images {
		if n == 3 && strings.Contains(f.up.prompts[i], "前 3 页") {
			gotPages = true
		}
	}
	f.up.mu.Unlock()
	if !gotPages {
		t.Fatalf("scan pages not sent together: %v", f.up.images)
	}
	// 内容搜索搜得到识出来的字
	cs := service.NewContentSearch(f.pool, true)
	page, err := cs.Search(ctx, f.kid, nil, "77881234", nil, nil)
	if err != nil || len(page.Items) != 2 {
		t.Fatalf("content search: %+v %v", page, err)
	}
	// 记账:vision_text,记在文件主人名下,花费按当时价格存下;聊天的今日用量不受影响
	var purpose string
	var requests int
	var cost float64
	if err := f.pool.QueryRow(ctx, `SELECT purpose, requests, cost FROM ai_usage WHERE user_id = $1 AND provider_id = $2`, f.kid, f.site.ID).
		Scan(&purpose, &requests, &cost); err != nil || purpose != "vision_text" || requests != 2 || cost <= 0 {
		t.Fatalf("usage: %s %d %v %v", purpose, requests, cost, err)
	}
	if usage, err := f.ai.Usage(ctx, f.kid); err != nil || len(usage) != 0 {
		t.Fatalf("chat usage counted vision: %+v %v", usage, err)
	}
	// 今天两张满了:停着,不领
	view, _ := v.Settings(ctx, f.boss)
	if !strings.Contains(view.Paused, "今天的 2 张识完了") || view.Stats.Recognized != 2 || view.Stats.Today != 2 {
		t.Fatalf("limit reached: %+v", view)
	}
	v.MaybeEnqueue(ctx, old) // 随传随排照样排上,等明天
	if f.taskStatus(t, old) != "pending" || v.Step(ctx) {
		t.Fatalf("should wait for tomorrow: %q", f.taskStatus(t, old))
	}
	mine, _ := v.Mine(ctx, f.kid)
	if mine.Stats.Recognized != 2 || mine.Stats.Queued != 1 || mine.Stats.Today != 2 {
		t.Fatalf("mine stats: %+v", mine.Stats)
	}

	// 同一份内容只识一次:识过的不再排
	v.MaybeEnqueue(ctx, invoice)
	if f.taskStatus(t, invoice) != "done" {
		t.Fatalf("recognized blob re-queued: %q", f.taskStatus(t, invoice))
	}
	// 文字提取(包括提取器升级重提)不覆盖识出来的字,回填也不挑它
	q := store.New(f.pool)
	if err := q.UpsertBlobText(ctx, store.UpsertBlobTextParams{BlobID: invoice, Status: "unsupported", Extractor: fulltext.Version + 1, Terms: []string{}}); err != nil {
		t.Fatal(err)
	}
	if _, method, content, _ := f.text(t, invoice); method != "vision" || !strings.Contains(content, "77881234") {
		t.Fatalf("extraction overwrote vision text: %s %q", method, content)
	}
	ids, err := q.ListBlobsNeedingText(ctx, store.ListBlobsNeedingTextParams{Extractor: fulltext.Version + 1, Limit: 100})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range ids {
		if id == invoice || id == scan {
			t.Fatalf("text backfill picks vision blob %s", id)
		}
	}
}

func TestAIVisionFailures(t *testing.T) {
	f := newVisionFixture(t)
	ctx := t.Context()
	v := f.vision
	pid := f.site.ID
	if _, err := v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, Provider: &pid, Model: "vis-1", DailyLimit: 100}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.SetMine(ctx, f.kid, true); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	bad := f.file(t, f.kid, "糊图.png", "image/png", "unsupported", now)

	// 模型出错:记一次失败,今天不再排;到了第二天再排,满 3 次不再试
	for i := 1; i <= 3; i++ {
		f.up.push(func(w http.ResponseWriter) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, `{"error":{"message":"boom"}}`)
		})
		if n, err := v.Backfill(ctx); err != nil || n != 1 {
			t.Fatalf("round %d backfill: %d %v", i, n, err)
		}
		if !v.Step(ctx) {
			t.Fatalf("round %d step", i)
		}
		if _, _, _, attempts := f.text(t, bad); attempts != i || f.taskStatus(t, bad) != "failed" {
			t.Fatalf("round %d: attempts %d task %q", i, attempts, f.taskStatus(t, bad))
		}
		if n, _ := v.Backfill(ctx); n != 0 {
			t.Fatalf("round %d: re-queued the same day", i)
		}
		// 第二天
		if _, err := f.pool.Exec(ctx, `UPDATE tasks SET updated_at = now() - interval '1 day' WHERE blob_id = $1`, bad); err != nil {
			t.Fatal(err)
		}
	}
	if n, _ := v.Backfill(ctx); n != 0 {
		t.Fatal("retried after 3 failures")
	}
	if view, _ := v.Settings(ctx, f.boss); view.Stats.Failed != 1 {
		t.Fatalf("failed stat: %+v", view.Stats)
	}

	// 预览图还没好:放回去过一会儿再来,不算失败
	notReady := f.file(t, f.kid, "刚传的.heic", "image/heic", "unsupported", now)
	f.mu.Lock()
	f.imgErr[notReady] = &service.Error{Code: "NOT_READY", Message: "这张图还没生成预览图"}
	f.mu.Unlock()
	v.MaybeEnqueue(ctx, notReady)
	if !v.Step(ctx) {
		t.Fatal("not-ready step")
	}
	var later bool
	if err := f.pool.QueryRow(ctx, `SELECT status = 'pending' AND updated_at > now() FROM tasks WHERE kind = 'vision_text' AND blob_id = $1`, notReady).Scan(&later); err != nil || !later {
		t.Fatalf("not ready should wait: %v %v", later, err)
	}
	if _, _, _, attempts := f.text(t, notReady); attempts != 0 {
		t.Fatalf("not ready counted as failure: %d", attempts)
	}

	// 不是图(按名字和 mime 认错了):不再试
	notImage := f.file(t, f.kid, "其实不是图.png", "image/png", "unsupported", now)
	f.mu.Lock()
	f.imgErr[notImage] = &service.Error{Code: "NOT_IMAGE", Message: "不是图片或 PDF"}
	f.mu.Unlock()
	v.MaybeEnqueue(ctx, notImage)
	v.Step(ctx)
	if _, _, _, attempts := f.text(t, notImage); attempts != 3 || f.taskStatus(t, notImage) != "done" {
		t.Fatalf("not image: attempts %d task %q", attempts, f.taskStatus(t, notImage))
	}

	// key 失效:服务被自动停用,这张放回去(不算它的错),识字停着
	keyBad := f.file(t, f.kid, "key 失效那张.png", "image/png", "unsupported", now)
	f.up.push(func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = io.WriteString(w, `{"error":{"message":"Invalid API key","code":"invalid_api_key"}}`)
	})
	v.MaybeEnqueue(ctx, keyBad)
	if v.Step(ctx) {
		t.Fatal("step should stop when provider got auto-off")
	}
	if _, _, _, attempts := f.text(t, keyBad); attempts != 0 || f.taskStatus(t, keyBad) != "pending" {
		t.Fatalf("auto-off: attempts %d task %q", attempts, f.taskStatus(t, keyBad))
	}
	view, _ := v.Settings(ctx, f.boss)
	if !strings.Contains(view.Paused, "自动停用") {
		t.Fatalf("paused after auto-off: %q", view.Paused)
	}
	// 服务恢复后接着识
	if _, err := f.ai.SetProviderState(ctx, f.boss, f.site.ID, true); err != nil {
		t.Fatal(err)
	}
	if !v.Step(ctx) {
		t.Fatal("resume after provider back on")
	}
	if _, method, _, _ := f.text(t, keyBad); method != "vision" {
		t.Fatalf("not recognized after resume: %s", method)
	}

	// 文件主人把开关关了:排着的不用识了
	later2 := f.file(t, f.kid, "关了开关.png", "image/png", "unsupported", now)
	v.MaybeEnqueue(ctx, later2)
	if _, err := v.SetMine(ctx, f.kid, false); err != nil {
		t.Fatal(err)
	}
	before := f.up.requests
	v.Step(ctx)
	if f.up.requests != before || f.taskStatus(t, later2) != "done" {
		t.Fatalf("opted out but still recognized: %d → %d %q", before, f.up.requests, f.taskStatus(t, later2))
	}
}

// 3.33.1:识字请求先关思考,上游不认(400)就去掉再发;模型顺手加的 Markdown 去掉;
// 旧版本(3.32.0 换行被折掉的那批)的结果回填时重识,新结果出来前旧的照样在
func TestAIVisionThinkOffAndRedo(t *testing.T) {
	f := newVisionFixture(t)
	ctx := t.Context()
	v := f.vision
	pid := f.site.ID
	if _, err := v.SetSettings(ctx, f.boss, service.AIVisionSettings{Enabled: true, Provider: &pid, Model: "vis-1", DailyLimit: 10}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.SetMine(ctx, f.kid, true); err != nil {
		t.Fatal(err)
	}
	shot := f.file(t, f.kid, "截图.png", "image/png", "unsupported", time.Now())

	// 第一次请求被拒(不认 thinking),去掉关思考的参数再发一次;回的带 Markdown
	f.up.push(func(w http.ResponseWriter) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"error":{"message":"Unrecognized request argument supplied: thinking"}}`)
	})
	f.up.push(func(w http.ResponseWriter) {
		_, _ = io.WriteString(w, `{"choices":[{"message":{"role":"assistant","content":"## 一张**报错**截图\n**Error:** connection __timeout__\n> 重试"}}],"usage":{"prompt_tokens":1000,"completion_tokens":20}}`)
	})
	if n, err := v.Backfill(ctx); err != nil || n != 1 {
		t.Fatalf("backfill: %d %v", n, err)
	}
	if !v.Step(ctx) {
		t.Fatal("step should process")
	}
	f.up.mu.Lock()
	bodies := append([]string(nil), f.up.bodies...)
	f.up.mu.Unlock()
	if len(bodies) != 2 || !strings.Contains(bodies[0], `"reasoning_effort":"none"`) || !strings.Contains(bodies[0], `"thinking":{"type":"disabled"}`) ||
		strings.Contains(bodies[1], "reasoning_effort") || strings.Contains(bodies[1], "thinking") {
		t.Fatalf("think-off then plain: %d %v", len(bodies), bodies)
	}
	st, method, content, _ := f.text(t, shot)
	if st != "done" || method != "vision" || content != "一张报错截图\nError: connection timeout\n> 重试" {
		t.Fatalf("markdown stripped, lines kept: %s %s %q", st, method, content)
	}
	if n, _ := v.Backfill(ctx); n != 0 {
		t.Fatalf("current version re-queued: %d", n)
	}

	// 3.32.0 那批(extractor = 1、换行被折掉):回填时重识;重识前旧字照样在
	if _, err := f.pool.Exec(ctx, `UPDATE blob_texts SET extractor = 1, content = '一张报错截图 Error: connection timeout' WHERE blob_id = $1`, shot); err != nil {
		t.Fatal(err)
	}
	if n, err := v.Backfill(ctx); err != nil || n != 1 || f.taskStatus(t, shot) != "pending" {
		t.Fatalf("old version should be re-queued: %d %v %q", n, err, f.taskStatus(t, shot))
	}
	if _, _, content, _ := f.text(t, shot); content != "一张报错截图 Error: connection timeout" {
		t.Fatalf("old text gone before redo: %q", content)
	}
	if !v.Step(ctx) {
		t.Fatal("redo should process")
	}
	if _, _, content, _ := f.text(t, shot); content != "一张增值税发票\n发票号码 77881234\n金额 100 元" {
		t.Fatalf("redo result: %q", content)
	}
}
