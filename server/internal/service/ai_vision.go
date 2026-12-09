package service

// 图片识字(doc/37 三):截图、照片、扫描件里的字交给能看图的站点模型识别,写进内容搜索(blob_texts,method = vision)。
//
// 站点设置存在 instance_state 'ai.vision'(管理员打开、选模型、每天最多几张);每个人在 ai_prefs.vision 自己打开
// (默认关:图片会发给模型服务)。只有打开了的人的文件会排上;同一份内容识一次,大家都搜得到(内容一样,不泄露什么)。
//
// 队列是 tasks 里 kind = vision_text 的行,通用 worker 不领,由 Run 这一个循环领:同时只跑一个、新的先识。
// 停着(没选模型、模型或服务停用、今天的张数用完)的时候不领,队列不丢。模型出错记一次失败(blob_texts.vision_attempts),
// 第二天回填时再排上,连续 3 次不再试。用量记成 purpose = vision_text(doc/41),记在文件主人名下,不占聊天额度。

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/fulltext"
)

const (
	aiVisionKey        = "ai.vision"
	visionDefaultLimit = 200
	visionMaxLimit     = 10000
	visionMaxAttempts  = 3
	// visionVersion 识字结果的版本,存在 blob_texts.extractor(只比 method = vision 的行,和 fulltext.Version 无关)。
	// 提示词、请求、存法改了要重识就加一:旧版本的结果回填时从新到旧按每天张数重识,新结果出来前旧的照样能搜。
	// 2(3.33.1):保留换行、关思考、不要 Markdown;1 是 3.32.0 换行被折掉的那批
	visionVersion       = 2
	visionMaxPx         = 1568
	visionMaxPages      = 5
	visionEstInput      = 1500 // 估花费:每张按这么多输入、输出 token 算(不算缓存,宁可估高)
	visionEstOutput     = 300
	visionBackfillEvery = 10 * time.Minute
	visionNotReadyDelay = 5 * time.Minute // 预览图还没生成:过一会儿再来
	visionRetryDelay    = time.Minute     // 基础设施出错(对象存储、数据库):过一会儿再来
	visionMaxNotReady   = 20              // 一直没有预览图的,算失败一次
)

// AIMoney 一笔钱(按币种,不换算)。
type AIMoney struct {
	Amount   float64
	Currency string
}

// AIVisionSettings 站点设置。
type AIVisionSettings struct {
	Enabled    bool       `json:"enabled"`
	Provider   *uuid.UUID `json:"provider,omitempty"`
	Model      string     `json:"model,omitempty"`
	DailyLimit int        `json:"dailyLimit"`
}

// AIVisionCandidate 识字能选的模型。
type AIVisionCandidate struct {
	ProviderID   uuid.UUID
	ProviderName string
	Model        string
	Name         string
	Price        *AIPrice
}

type AIVisionStats struct {
	Recognized, Queued, Today, Failed int
}

// AIVisionView 管理员看的:设置、估花费、能选的模型、停着的原因、进度。
type AIVisionView struct {
	AIVisionSettings
	Estimate   *AIMoney
	Candidates []AIVisionCandidate
	Paused     string
	Stats      AIVisionStats
}

// AIVisionMine 每个人看的。
type AIVisionMine struct {
	SiteEnabled bool
	Enabled     bool
	Stats       AIVisionStats
}

type AIVision struct {
	pool  *pgxpool.Pool
	ai    *AI
	admin *Admin
	kick  chan struct{}
	// images 一份内容给模型看的图;默认 Uploads.BlobImages,测试换成假的(不用对象存储)
	images func(ctx context.Context, blob uuid.UUID, name string, maxPx, maxPages int) ([][]byte, error)
}

func NewAIVision(pool *pgxpool.Pool, ai *AI, uploads *Uploads, admin *Admin) *AIVision {
	v := &AIVision{pool: pool, ai: ai, admin: admin, kick: make(chan struct{}, 1)}
	if uploads != nil {
		v.images = uploads.BlobImages
	}
	return v
}

// SetImageSource 测试用:换掉取图(不读对象存储)。
func (v *AIVision) SetImageSource(f func(ctx context.Context, blob uuid.UUID, name string, maxPx, maxPages int) ([][]byte, error)) {
	v.images = f
}

func (v *AIVision) wake() {
	select {
	case v.kick <- struct{}{}:
	default:
	}
}

// ---------- 设置 ----------

func (v *AIVision) settings(ctx context.Context) (AIVisionSettings, error) {
	st := AIVisionSettings{DailyLimit: visionDefaultLimit}
	var raw []byte
	err := v.pool.QueryRow(ctx, `SELECT value FROM instance_state WHERE key = $1`, aiVisionKey).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, nil
	}
	if err != nil {
		return st, err
	}
	if json.Unmarshal(raw, &st) != nil || st.DailyLimit <= 0 {
		st.DailyLimit = visionDefaultLimit
	}
	return st, nil
}

// Candidates 启用着的 OpenAI 兼容站点服务里、启用的、资料里能看图的模型。
func (v *AIVision) Candidates(ctx context.Context) ([]AIVisionCandidate, error) {
	rows, err := v.pool.Query(ctx, `SELECT p.id, p.name, m.model, m.display_name, m.meta, m.override
		FROM ai_models m JOIN ai_providers p ON p.id = m.provider_id
		WHERE p.owner_id IS NULL AND p.state = 'on' AND p.kind = 'openai' AND m.enabled
		ORDER BY p.sort, p.created_at, m.sort, m.model`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AIVisionCandidate{}
	for rows.Next() {
		var c AIVisionCandidate
		var display string
		var meta, override AIModelMeta
		if err := rows.Scan(&c.ProviderID, &c.ProviderName, &c.Model, &display, &meta, &override); err != nil {
			return nil, err
		}
		eff := override.over(meta)
		if eff.Vision == nil || !*eff.Vision {
			continue
		}
		c.Name = c.Model
		if display != "" {
			c.Name = display
		}
		c.Price = eff.Price
		out = append(out, c)
	}
	return out, rows.Err()
}

// SetSettings 管理员改站点设置;打开时要选能选的模型。
func (v *AIVision) SetSettings(ctx context.Context, caller uuid.UUID, in AIVisionSettings) (AIVisionView, error) {
	if err := v.admin.Require(ctx, caller); err != nil {
		return AIVisionView{}, err
	}
	if in.DailyLimit < 1 || in.DailyLimit > visionMaxLimit {
		return AIVisionView{}, errf("INVALID_INPUT", "每天最多 1–%d 张", visionMaxLimit)
	}
	in.Model = strings.TrimSpace(in.Model)
	if in.Provider == nil || in.Model == "" {
		if in.Enabled {
			return AIVisionView{}, errf("INVALID_INPUT", "先选用哪个模型识字")
		}
		in.Provider, in.Model = nil, ""
	} else {
		cands, err := v.Candidates(ctx)
		if err != nil {
			return AIVisionView{}, err
		}
		ok := false
		for _, c := range cands {
			if c.ProviderID == *in.Provider && c.Model == in.Model {
				ok = true
			}
		}
		if !ok {
			return AIVisionView{}, errf("INVALID_INPUT", "要选启用着的、能看图的 OpenAI 兼容站点模型")
		}
	}
	raw, _ := json.Marshal(in)
	if _, err := v.pool.Exec(ctx, `INSERT INTO instance_state (key, value, updated_at) VALUES ($1, $2, now())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, aiVisionKey, raw); err != nil {
		return AIVisionView{}, err
	}
	v.wake()
	return v.Settings(ctx, caller)
}

// Settings 管理员看的设置、估花费、停着的原因、进度。
func (v *AIVision) Settings(ctx context.Context, caller uuid.UUID) (AIVisionView, error) {
	if err := v.admin.Require(ctx, caller); err != nil {
		return AIVisionView{}, err
	}
	st, err := v.settings(ctx)
	if err != nil {
		return AIVisionView{}, err
	}
	view := AIVisionView{AIVisionSettings: st}
	if view.Candidates, err = v.Candidates(ctx); err != nil {
		return view, err
	}
	if st.Provider != nil && st.Model != "" {
		price, err := v.ai.modelPrice(ctx, *st.Provider, st.Model)
		if err != nil {
			return view, err
		}
		view.Estimate = visionEstimate(price, st.DailyLimit)
	}
	if view.Paused, _, err = v.paused(ctx, st); err != nil {
		return view, err
	}
	view.Stats, err = v.stats(ctx, nil)
	return view, err
}

// visionEstimate 识满一天大概花多少;没有价格为 nil。
func visionEstimate(p *AIPrice, limit int) *AIMoney {
	if p == nil || (p.In == nil && p.Out == nil) {
		return nil
	}
	per := 0.0
	if p.In != nil {
		per += visionEstInput * *p.In
	}
	if p.Out != nil {
		per += visionEstOutput * *p.Out
	}
	cur := strings.ToUpper(p.Currency)
	if cur == "" {
		cur = "USD"
	}
	return &AIMoney{Amount: per * float64(limit) / 1e6, Currency: cur}
}

// RecognizedText 一个文件模型识出来的文字(预览里「识别出的文字」);不是自己的、没识过、不是模型识的都是 nil。
func (v *AIVision) RecognizedText(ctx context.Context, owner, nodeID uuid.UUID) (*string, error) {
	var text string
	err := v.pool.QueryRow(ctx, `SELECT bt.content FROM nodes n JOIN blob_texts bt ON bt.blob_id = n.blob_id
		WHERE n.id = $1 AND n.owner_id = $2 AND n.deleted_at IS NULL AND bt.method = 'vision' AND bt.status IN ('done', 'truncated')`, nodeID, owner).Scan(&text)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &text, nil
}

// Mine 每个人自己的开关和自己文件的进度。
func (v *AIVision) Mine(ctx context.Context, user uuid.UUID) (AIVisionMine, error) {
	st, err := v.settings(ctx)
	if err != nil {
		return AIVisionMine{}, err
	}
	out := AIVisionMine{SiteEnabled: st.Enabled}
	err = v.pool.QueryRow(ctx, `SELECT COALESCE((SELECT vision FROM ai_prefs WHERE user_id = $1), false)`, user).Scan(&out.Enabled)
	if err != nil {
		return out, err
	}
	out.Stats, err = v.stats(ctx, &user)
	return out, err
}

func (v *AIVision) SetMine(ctx context.Context, user uuid.UUID, enabled bool) (AIVisionMine, error) {
	if _, err := v.pool.Exec(ctx, `INSERT INTO ai_prefs (user_id, vision, updated_at) VALUES ($1, $2, now())
		ON CONFLICT (user_id) DO UPDATE SET vision = EXCLUDED.vision, updated_at = now()`, user, enabled); err != nil {
		return AIVisionMine{}, err
	}
	if enabled {
		v.wake() // 回填马上补一轮
	}
	return v.Mine(ctx, user)
}

// stats 站点合计(user 为空)或某人自己的文件。
func (v *AIVision) stats(ctx context.Context, user *uuid.UUID) (AIVisionStats, error) {
	var s AIVisionStats
	if user == nil {
		err := v.pool.QueryRow(ctx, `SELECT
			(SELECT count(*) FROM blob_texts WHERE method = 'vision'),
			(SELECT count(*) FROM tasks WHERE kind = 'vision_text' AND status IN ('pending', 'running')),
			(SELECT COALESCE(sum(requests), 0) FROM ai_usage WHERE purpose = 'vision_text' AND day = current_date),
			(SELECT count(*) FROM blob_texts WHERE method <> 'vision' AND vision_attempts >= $1)`, visionMaxAttempts).
			Scan(&s.Recognized, &s.Queued, &s.Today, &s.Failed)
		return s, err
	}
	err := v.pool.QueryRow(ctx, `WITH mine AS (
			SELECT DISTINCT blob_id FROM nodes WHERE owner_id = $1 AND kind = 'file' AND blob_id IS NOT NULL AND deleted_at IS NULL)
		SELECT
			(SELECT count(*) FROM blob_texts bt JOIN mine USING (blob_id) WHERE bt.method = 'vision'),
			(SELECT count(*) FROM tasks t JOIN mine USING (blob_id) WHERE t.kind = 'vision_text' AND t.status IN ('pending', 'running')),
			(SELECT COALESCE(sum(requests), 0) FROM ai_usage WHERE user_id = $1 AND purpose = 'vision_text' AND day = current_date),
			(SELECT count(*) FROM blob_texts bt JOIN mine USING (blob_id) WHERE bt.method <> 'vision' AND bt.vision_attempts >= $2)`,
		*user, visionMaxAttempts).Scan(&s.Recognized, &s.Queued, &s.Today, &s.Failed)
	return s, err
}

// paused 停着的原因;能跑时为空,并给出服务和模型。
func (v *AIVision) paused(ctx context.Context, st AIVisionSettings) (string, *AIProvider, error) {
	if !st.Enabled {
		return "还没打开", nil, nil
	}
	if st.Provider == nil || st.Model == "" {
		return "还没选用哪个模型识字", nil, nil
	}
	p, err := scanAIProvider(v.pool.QueryRow(ctx, `SELECT `+aiProviderCols+` FROM ai_providers p WHERE id = $1 AND owner_id IS NULL`, *st.Provider))
	if errors.Is(err, pgx.ErrNoRows) {
		return "选的模型服务已经删了,重新选一个", nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	switch {
	case p.State == "auto_off":
		return fmt.Sprintf("模型服务「%s」自动停用了:%s", p.Name, p.StateReason), nil, nil
	case p.State != "on":
		return fmt.Sprintf("模型服务「%s」停用了", p.Name), nil, nil
	case p.Kind != "openai":
		return "只支持 OpenAI 兼容的服务", nil, nil
	}
	var enabled bool
	var meta, override AIModelMeta
	err = v.pool.QueryRow(ctx, `SELECT enabled, meta, override FROM ai_models WHERE provider_id = $1 AND model = $2`, p.ID, st.Model).
		Scan(&enabled, &meta, &override)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Sprintf("模型「%s」不在「%s」的列表里了", st.Model, p.Name), nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	if !enabled {
		return fmt.Sprintf("模型「%s」停用了", st.Model), nil, nil
	}
	if vis := override.over(meta).Vision; vis == nil || !*vis {
		return fmt.Sprintf("模型「%s」看不了图", st.Model), nil, nil
	}
	var today int
	if err := v.pool.QueryRow(ctx, `SELECT COALESCE(sum(requests), 0) FROM ai_usage WHERE purpose = 'vision_text' AND day = current_date`).Scan(&today); err != nil {
		return "", nil, err
	}
	if today >= st.DailyLimit {
		return fmt.Sprintf("今天的 %d 张识完了,明天接着识", st.DailyLimit), nil, nil
	}
	return "", &p, nil
}

// ---------- 排队 ----------

// 要识的内容:打开了个人开关的人的文件(没在回收站),图片(文字提取记为「不支持」)或扫描版 PDF(提出来是空的);
// 还没识过、没满 3 次失败;已经在排的、今天刚失败过的不挑。
const visionVersionSQL = "2" // 和 visionVersion 一致(SQL 常量里拼不了 int 常量)

const visionEligibleSQL = `
	FROM blobs b
	JOIN blob_texts bt ON bt.blob_id = b.id
	WHERE b.verified AND b.ref_count > 0
	  AND bt.vision_attempts < $1
	  AND (
	    (bt.method <> 'vision' AND (
	      (bt.status = 'unsupported' AND (b.mime LIKE 'image/%' OR EXISTS (SELECT 1 FROM nodes x WHERE x.blob_id = b.id
	          AND x.name ~* '\.(jpe?g|png|webp|gif|heic|heif|bmp|tiff?|avif)$')))
	      OR (bt.status = 'empty' AND (b.mime = 'application/pdf' OR EXISTS (SELECT 1 FROM nodes x WHERE x.blob_id = b.id AND x.name ~* '\.pdf$')))
	    ))
	    -- 旧版本识出来的(见 visionVersion):重识
	    OR (bt.method = 'vision' AND bt.extractor <> ` + visionVersionSQL + `)
	  )
	  AND EXISTS (SELECT 1 FROM nodes n JOIN ai_prefs ap ON ap.user_id = n.owner_id AND ap.vision
	              WHERE n.blob_id = b.id AND n.kind = 'file' AND n.deleted_at IS NULL)
	  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.blob_id = b.id AND t.kind = 'vision_text'
	              AND (t.status IN ('pending', 'running') OR (t.status = 'failed' AND t.updated_at >= current_date)))`

func (v *AIVision) enqueue(ctx context.Context, blob uuid.UUID) error {
	_, err := v.pool.Exec(ctx, `INSERT INTO tasks (id, kind, blob_id) VALUES ($1, 'vision_text', $2)
		ON CONFLICT (kind, blob_id) DO UPDATE SET status = 'pending', attempts = 0, last_error = NULL, updated_at = now()
		WHERE tasks.status IN ('done', 'failed')`, uuid.Must(uuid.NewV7()), blob)
	return err
}

// MaybeEnqueue 文字提取刚写完(图片「不支持」、PDF「空」)时调:站点开着、这份内容该识就排上(随传随排)。
func (v *AIVision) MaybeEnqueue(ctx context.Context, blob uuid.UUID) {
	st, err := v.settings(ctx)
	if err != nil || !st.Enabled {
		return
	}
	var ok bool
	if err := v.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 `+visionEligibleSQL+` AND b.id = $2)`, visionMaxAttempts, blob).Scan(&ok); err != nil {
		slog.Warn("vision: eligible", "blob", blob, "err", err)
		return
	}
	if !ok {
		return
	}
	if err := v.enqueue(ctx, blob); err != nil {
		slog.Warn("vision: enqueue", "blob", blob, "err", err)
		return
	}
	v.wake()
}

// Backfill 按今天剩下的张数(减去已经排着的)从新到旧补。停着的时候不补(开着但张数用完时也不补)。
func (v *AIVision) Backfill(ctx context.Context) (int, error) {
	st, err := v.settings(ctx)
	if err != nil {
		return 0, err
	}
	reason, _, err := v.paused(ctx, st)
	if err != nil || reason != "" {
		return 0, err
	}
	var today, queued int
	if err := v.pool.QueryRow(ctx, `SELECT
		(SELECT COALESCE(sum(requests), 0) FROM ai_usage WHERE purpose = 'vision_text' AND day = current_date),
		(SELECT count(*) FROM tasks WHERE kind = 'vision_text' AND status IN ('pending', 'running'))`).Scan(&today, &queued); err != nil {
		return 0, err
	}
	room := st.DailyLimit - today - queued
	if room <= 0 {
		return 0, nil
	}
	rows, err := v.pool.Query(ctx, `SELECT b.id `+visionEligibleSQL+`
		ORDER BY (SELECT max(n.created_at) FROM nodes n WHERE n.blob_id = b.id AND n.deleted_at IS NULL) DESC NULLS LAST
		LIMIT $2`, visionMaxAttempts, room)
	if err != nil {
		return 0, err
	}
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, id := range ids {
		if err := v.enqueue(ctx, id); err != nil {
			return 0, err
		}
	}
	if len(ids) > 0 {
		slog.Info("vision backfill queued", "count", len(ids))
	}
	return len(ids), nil
}

// ---------- 识别 ----------

// Run 唯一的识字循环:每 10 分钟回填一次(被叫醒时马上补),有能识的就一个接一个识。
func (v *AIVision) Run(ctx context.Context) {
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	var lastFill time.Time
	for {
		if time.Since(lastFill) >= visionBackfillEvery {
			if _, err := v.Backfill(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("vision backfill", "err", err)
			}
			lastFill = time.Now()
		}
		for ctx.Err() == nil && v.Step(ctx) {
		}
		select {
		case <-ctx.Done():
			return
		case <-v.kick:
			lastFill = time.Time{}
		case <-tick.C:
		}
	}
}

// Step 领一个识掉;没有能识的(或停着)返回 false。
func (v *AIVision) Step(ctx context.Context) bool {
	st, err := v.settings(ctx)
	if err != nil {
		return false
	}
	reason, p, err := v.paused(ctx, st)
	if err != nil || reason != "" {
		return false
	}
	var taskID, blob uuid.UUID
	var attempts int
	err = v.pool.QueryRow(ctx, `UPDATE tasks SET status = 'running', attempts = attempts + 1, updated_at = now()
		WHERE id = (SELECT id FROM tasks WHERE kind = 'vision_text'
			AND ((status = 'pending' AND updated_at <= now()) OR (status = 'running' AND updated_at < now() - interval '10 minutes'))
			ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
		RETURNING id, blob_id, attempts`).Scan(&taskID, &blob, &attempts)
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
			slog.Warn("vision: claim", "err", err)
		}
		return false
	}
	out := v.recognize(ctx, p, st.Model, blob, attempts)
	fctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	v.finish(fctx, taskID, blob, out)
	return out.kind != outcomePaused
}

type visionOutcomeKind int

const (
	outcomeDone   visionOutcomeKind = iota // 识出来了,或者不用识了
	outcomeFailed                          // 模型出错:记一次失败,第二天再试
	outcomeGiveUp                          // 识不了(不是图、PDF 坏了):不再试
	outcomeLater                           // 预览图还没好、基础设施出错:过一会儿再来,不算失败
	outcomePaused                          // 这一次中途停了(服务刚被自动停用等):放回去
)

type visionOutcome struct {
	kind  visionOutcomeKind
	msg   string
	delay time.Duration
}

func (v *AIVision) finish(ctx context.Context, taskID, blob uuid.UUID, o visionOutcome) {
	var err error
	switch o.kind {
	case outcomeDone:
		_, err = v.pool.Exec(ctx, `UPDATE tasks SET status = 'done', last_error = NULL, updated_at = now() WHERE id = $1`, taskID)
	case outcomeFailed:
		if _, err = v.pool.Exec(ctx, `UPDATE blob_texts SET vision_attempts = vision_attempts + 1 WHERE blob_id = $1`, blob); err == nil {
			_, err = v.pool.Exec(ctx, `UPDATE tasks SET status = 'failed', last_error = $2, updated_at = now() WHERE id = $1`, taskID, o.msg)
		}
	case outcomeGiveUp:
		if _, err = v.pool.Exec(ctx, `UPDATE blob_texts SET vision_attempts = $2 WHERE blob_id = $1`, blob, visionMaxAttempts); err == nil {
			_, err = v.pool.Exec(ctx, `UPDATE tasks SET status = 'done', last_error = $2, updated_at = now() WHERE id = $1`, taskID, o.msg)
		}
	default:
		_, err = v.pool.Exec(ctx, `UPDATE tasks SET status = 'pending', last_error = NULLIF($2, ''), updated_at = now() + make_interval(secs => $3::float8) WHERE id = $1`,
			taskID, o.msg, o.delay.Seconds())
	}
	if err != nil {
		slog.Warn("vision: finish", "task", taskID, "err", err)
	}
	if o.kind == outcomeFailed || o.kind == outcomeGiveUp {
		slog.Info("vision failed", "blob", blob, "outcome", o.kind, "msg", o.msg)
	}
}

const visionPromptOne = `请识别这张图。只按下面的格式回答:
第一行:用一句中文说这张图是什么(比如「一张超市小票」「两只猫在沙发上」「报错截图」)。
从第二行起:把图里的文字原样抄出来,保留原来的换行和顺序;图里没有字就只写第一行。
不要分析、总结或解释,不要用 Markdown(不要加粗、标题、列表符号),除了第一行,不要写任何图里没有的字。`

const visionPromptPages = `下面是一份扫描文件的前 %d 页,按顺序。只按下面的格式回答:
第一行:用一句中文说这份文件是什么(比如「一份租房合同」「一张增值税发票」)。
从第二行起:把每一页的文字原样抄出来,按页的顺序,保留原来的换行;没有字就只写第一行。
不要分析、总结或解释,不要用 Markdown(不要加粗、标题、列表符号),除了第一行,不要写任何文件里没有的字。`

// recognize 取图、请求模型、写结果、记账和健康。
func (v *AIVision) recognize(ctx context.Context, p *AIProvider, model string, blob uuid.UUID, attempts int) visionOutcome {
	// 记在谁名下:打开了开关的人里,最近传这份内容的那个;都关了就不用识了
	var owner uuid.UUID
	var name string
	err := v.pool.QueryRow(ctx, `SELECT n.owner_id, n.name FROM nodes n JOIN ai_prefs ap ON ap.user_id = n.owner_id AND ap.vision
		WHERE n.blob_id = $1 AND n.kind = 'file' AND n.deleted_at IS NULL ORDER BY n.created_at DESC LIMIT 1`, blob).Scan(&owner, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return visionOutcome{kind: outcomeDone, msg: "没有打开识字的人的文件了"}
	}
	if err != nil {
		return visionOutcome{kind: outcomeLater, msg: err.Error(), delay: visionRetryDelay}
	}
	images, err := v.images(ctx, blob, name, visionMaxPx, visionMaxPages)
	if err != nil {
		var se *Error
		switch {
		case errors.As(err, &se) && se.Code == "NOT_READY" && attempts < visionMaxNotReady:
			return visionOutcome{kind: outcomeLater, msg: se.Message, delay: visionNotReadyDelay}
		case errors.As(err, &se) && se.Code == "NOT_READY":
			return visionOutcome{kind: outcomeFailed, msg: se.Message}
		case errors.As(err, &se):
			return visionOutcome{kind: outcomeGiveUp, msg: se.Message}
		}
		return visionOutcome{kind: outcomeLater, msg: err.Error(), delay: visionRetryDelay}
	}
	key, err := v.ai.providerSecret(ctx, p.ID)
	if err != nil {
		return visionOutcome{kind: outcomePaused, msg: err.Error(), delay: visionRetryDelay}
	}
	prompt := visionPromptOne
	if len(images) > 1 || strings.HasSuffix(strings.ToLower(name), ".pdf") {
		prompt = fmt.Sprintf(visionPromptPages, len(images))
	}
	ctx2, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	// 识字用不着思考(3.32.0 线上平均每张输出三千 token,多半是思考):先带上关思考的参数;
	// 上游回 400(不认这些参数)就去掉再发,被拒的请求不生成、不花钱。
	// 推理模型不认 max_tokens 的,换 max_completion_tokens(和「试一下」一样)。
	thinkOff, completion := true, false
	r, err := send(ctx2, v.ai.clientFor(p), http.MethodPost, p.BaseURL+"/chat/completions", p.Kind, key, visionRequest(model, prompt, images, completion, thinkOff), 4<<20)
	for retry := 0; retry < 2 && err == nil && r.status == http.StatusBadRequest; retry++ {
		switch {
		case !completion && bytes.Contains(r.body, []byte("max_completion_tokens")):
			completion = true
		case thinkOff:
			thinkOff = false
		default:
			retry = 2
			continue
		}
		r, err = send(ctx2, v.ai.clientFor(p), http.MethodPost, p.BaseURL+"/chat/completions", p.Kind, key, visionRequest(model, prompt, images, completion, thinkOff), 4<<20)
	}
	bg := context.WithoutCancel(ctx)
	if err != nil {
		v.ai.RecordFailure(bg, p.ID, 0, nil, err)
		if ctx.Err() != nil {
			return visionOutcome{kind: outcomePaused, msg: "停机", delay: 0}
		}
		return visionOutcome{kind: outcomeFailed, msg: failMessage(0, nil, err)}
	}
	if r.status >= 300 {
		v.ai.RecordFailure(bg, p.ID, r.status, r.body, nil)
		// 这一下让服务自动停用了(key 失效、欠费):不算这张图的错,放回去等服务恢复
		if reason, _, _ := v.paused(bg, AIVisionSettings{Enabled: true, Provider: &p.ID, Model: model, DailyLimit: visionMaxLimit}); reason != "" {
			return visionOutcome{kind: outcomePaused, msg: reason}
		}
		return visionOutcome{kind: outcomeFailed, msg: failMessage(r.status, r.body, nil)}
	}
	text, usage := visionReply(p.Kind, r.body)
	_ = v.ai.RecordUsage(bg, AIUsageRecord{User: owner, Provider: p.ID, Model: model, Purpose: PurposeVisionText, Usage: usage})
	v.ai.RecordOK(bg, p.ID, r.latency)
	if strings.TrimSpace(text) == "" {
		return visionOutcome{kind: outcomeFailed, msg: "模型没回任何字"}
	}
	if err := v.save(bg, blob, text); err != nil {
		return visionOutcome{kind: outcomeLater, msg: err.Error(), delay: visionRetryDelay}
	}
	slog.Info("vision recognized", "blob", blob, "images", len(images), "bytes", len(text))
	return visionOutcome{kind: outcomeDone}
}

// visionRequest OpenAI 兼容的 /chat/completions:一句说明 + 几张图(data URL)。
func visionRequest(model, prompt string, images [][]byte, completionField, thinkOff bool) []byte {
	parts := []any{map[string]any{"type": "text", "text": prompt}}
	for _, img := range images {
		parts = append(parts, map[string]any{"type": "image_url", "image_url": map[string]any{
			"url": "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(img),
		}})
	}
	body := map[string]any{
		"model":    model,
		"messages": []any{map[string]any{"role": "user", "content": parts}},
		"stream":   false,
	}
	if completionField {
		body["max_completion_tokens"] = 4096
	} else {
		body["max_tokens"] = 4096
	}
	if thinkOff {
		// OpenAI 一系认 reasoning_effort,DeepSeek / GLM / 豆包一系认 thinking.type;中转站多半原样转
		body["reasoning_effort"] = "none"
		body["thinking"] = map[string]any{"type": "disabled"}
	}
	b, _ := json.Marshal(body)
	return b
}

// visionReply 回的正文(只要 content,不要推理过程)和用量。
func visionReply(kind string, body []byte) (string, AIUsage) {
	_, usage := testReply(kind, body)
	var v struct {
		Choices []struct {
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(body, &v) != nil || len(v.Choices) == 0 {
		return "", usage
	}
	raw := v.Choices[0].Message.Content
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return strings.TrimSpace(s), usage
	}
	// 有的服务回一串片段:[{"type":"text","text":"…"}]
	var parts []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &parts) == nil {
		var b strings.Builder
		for _, p := range parts {
			b.WriteString(p.Text)
		}
		return strings.TrimSpace(b.String()), usage
	}
	return "", usage
}

// save 写进内容搜索:status done、method vision;同一份内容所有引用它的文件都搜得到。
func (v *AIVision) save(ctx context.Context, blob uuid.UUID, text string) error {
	// 按行交给 Build:每行照样归一化(搜索口径不变),行与行之间留换行(和 PDF 的页一样),
	// 预览里「识别出的文字」才分得出第一行描述和原文、原文也不挤成一段
	var lines []string
	for _, l := range strings.Split(text, "\n") {
		if l = cleanVisionLine(l); l != "" {
			lines = append(lines, l)
		}
	}
	content, _, cut := fulltext.Build(lines, fulltext.MaxContentBytes)
	terms, termsCut := fulltext.Terms(content, fulltext.MaxTerms)
	status := "done"
	if cut || termsCut {
		status = "truncated"
	}
	_, err := v.pool.Exec(ctx, `INSERT INTO blob_texts (blob_id, status, extractor, content, terms, page_starts, method, vision_attempts, updated_at)
		VALUES ($1, $2, $3, $4, $5, NULL, 'vision', 0, now())
		ON CONFLICT (blob_id) DO UPDATE SET status = EXCLUDED.status, extractor = EXCLUDED.extractor, content = EXCLUDED.content,
			terms = EXCLUDED.terms, page_starts = NULL, method = 'vision', vision_attempts = 0, updated_at = now()`,
		blob, status, visionVersion, content, terms)
	return err
}

var visionHeading = regexp.MustCompile(`^#{1,6}\s+`)

// cleanVisionLine 去掉模型顺手加的 Markdown:加粗(**、__)、行首的标题井号;别的照原样(引用的「>」可能就是图里的字)。
func cleanVisionLine(l string) string {
	l = strings.TrimSpace(l)
	l = visionHeading.ReplaceAllString(l, "")
	l = strings.ReplaceAll(l, "**", "")
	l = strings.ReplaceAll(l, "__", "")
	return strings.TrimSpace(l)
}
