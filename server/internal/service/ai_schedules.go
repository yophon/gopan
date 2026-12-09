package service

// 助手的定时任务(doc/37 二):写一句要做的事和什么时候做(每天 / 每周几 / 每月几号,几点几分),到点由服务器跑一轮(doc/34)。
//
// 调度挂在 AIRuns.Run 的循环里,每分钟看一次到点的;到点先算好下一次(按任务的时区,月份没有那天用最后一天)再起,
// 所以停机错过的只补跑一次。每一次是一段新对话(标题「名字 · 12月10日」,schedule_id 指过去),跑完发 assistant_schedule_done
// 通知,带这一次的花费(doc/41 的对话花费);要确认的照常停下等(assistant_wait)。
// 到点时服务或模型停用了(含自动停用),这一次跳过(SKIPPED)并通知,任务本身不暂停。

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	maxAISchedules      = 20
	maxAIScheduleTitle  = 60
	maxAISchedulePrompt = 4000
)

var (
	scheduleTimeRe  = regexp.MustCompile(`^([01]\d|2[0-3]):([0-5]\d)$`)
	errScheduleBusy = &Error{Code: "AI_RUN_BUSY", Message: "上一次还没跑完"}
)

// AIScheduleRule 什么时候跑。Weekdays 1–7 是周一到周日;Day 1–31(没有这天的月份用最后一天)。
type AIScheduleRule struct {
	Kind     string `json:"kind"` // daily / weekly / monthly
	Time     string `json:"time"`
	Weekdays []int  `json:"weekdays,omitempty"`
	Day      int    `json:"day,omitempty"`
}

type AISchedule struct {
	ID         uuid.UUID
	Title      string
	Prompt     string
	ProviderID *uuid.UUID
	Model      string
	Rule       AIScheduleRule
	TZ         string
	Enabled    bool
	NextRunAt  *time.Time
	LastRunAt  *time.Time
	// LastStatus queued / running / waiting / done / failed / stopped / skipped;没跑过为空
	LastStatus         *string
	LastError          string
	LastConversationID *uuid.UUID
	// LastCost 上一次那段对话的花费(按币种)
	LastCost  map[string]float64
	CreatedAt time.Time
	UpdatedAt time.Time
}

type AIScheduleInput struct {
	Title, Prompt string
	ProviderID    uuid.UUID
	Model         string
	Rule          AIScheduleRule
	TZ            string
	Enabled       bool
}

type AISchedules struct {
	pool     *pgxpool.Pool
	runs     *AIRuns
	chats    *AIChats
	notifier *Notifier
	now      func() time.Time
}

func NewAISchedules(pool *pgxpool.Pool, runs *AIRuns, chats *AIChats, notifier *Notifier) *AISchedules {
	return &AISchedules{pool: pool, runs: runs, chats: chats, notifier: notifier, now: time.Now}
}

// SetClock 测试用:换掉「现在」。
func (s *AISchedules) SetClock(now func() time.Time) { s.now = now }

const aiScheduleCols = `s.id, s.title, s.prompt, s.provider_id, s.model, s.rule, s.tz, s.enabled, s.next_run_at, s.last_run_at,
	CASE WHEN s.last_status = 'skipped' OR r.id IS NULL THEN s.last_status ELSE r.status END,
	s.last_error, s.last_conversation_id,
	CASE WHEN s.last_status = 'skipped' THEN '{}'::jsonb ELSE COALESCE(c.cost, '{}'::jsonb) END, -- 跳过的那次没花钱,别带上更早那次的
	s.created_at, s.updated_at`

const aiScheduleFrom = ` FROM ai_schedules s
	LEFT JOIN ai_runs r ON r.id = s.last_run_id
	LEFT JOIN ai_conversations c ON c.id = s.last_conversation_id`

func scanAISchedule(row pgx.Row) (AISchedule, error) {
	var v AISchedule
	var rule []byte
	err := row.Scan(&v.ID, &v.Title, &v.Prompt, &v.ProviderID, &v.Model, &rule, &v.TZ, &v.Enabled, &v.NextRunAt, &v.LastRunAt,
		&v.LastStatus, &v.LastError, &v.LastConversationID, &v.LastCost, &v.CreatedAt, &v.UpdatedAt)
	if err == nil {
		_ = json.Unmarshal(rule, &v.Rule)
	}
	return v, err
}

// List 自己的,按下次运行时间排(停着的在后)。
func (s *AISchedules) List(ctx context.Context, user uuid.UUID) ([]AISchedule, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+aiScheduleCols+aiScheduleFrom+` WHERE s.user_id = $1
		ORDER BY s.next_run_at NULLS LAST, s.created_at`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AISchedule{}
	for rows.Next() {
		v, err := scanAISchedule(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *AISchedules) get(ctx context.Context, user, id uuid.UUID) (AISchedule, error) {
	v, err := scanAISchedule(s.pool.QueryRow(ctx, `SELECT `+aiScheduleCols+aiScheduleFrom+` WHERE s.id = $1 AND s.user_id = $2`, id, user))
	if errors.Is(err, pgx.ErrNoRows) {
		return v, ErrNotFound
	}
	return v, err
}

// normalizeRule 校验并整理(周几去重排序)。
func normalizeRule(r AIScheduleRule) (AIScheduleRule, error) {
	r.Kind = strings.ToLower(strings.TrimSpace(r.Kind))
	r.Time = strings.TrimSpace(r.Time)
	if !scheduleTimeRe.MatchString(r.Time) {
		return r, errf("INVALID_INPUT", "时间要写成 08:00 这样")
	}
	switch r.Kind {
	case "daily":
		r.Weekdays, r.Day = nil, 0
	case "weekly":
		r.Day = 0
		seen := map[int]bool{}
		var days []int
		for _, d := range r.Weekdays {
			if d < 1 || d > 7 {
				return r, errf("INVALID_INPUT", "周几要是 1–7(周一到周日)")
			}
			if !seen[d] {
				seen[d] = true
				days = append(days, d)
			}
		}
		if len(days) == 0 {
			return r, errf("INVALID_INPUT", "每周至少选一天")
		}
		sort.Ints(days)
		r.Weekdays = days
	case "monthly":
		r.Weekdays = nil
		if r.Day < 1 || r.Day > 31 {
			return r, errf("INVALID_INPUT", "每月几号要是 1–31")
		}
	default:
		return r, errf("INVALID_INPUT", "只能每天、每周或每月")
	}
	return r, nil
}

// NextRunAfter after 之后(不含)的下一次。按 loc 的墙上时间算;月份没有那天用最后一天。
func NextRunAfter(r AIScheduleRule, loc *time.Location, after time.Time) time.Time {
	var h, m int
	if _, err := fmt.Sscanf(r.Time, "%d:%d", &h, &m); err != nil {
		return time.Time{}
	}
	t := after.In(loc)
	y, mo, d := t.Date()
	switch r.Kind {
	case "daily":
		for i := 0; i <= 2; i++ {
			if c := wallClock(y, mo, d+i, h, m, loc); c.After(after) {
				return c
			}
		}
	case "weekly":
		for i := 0; i <= 8; i++ {
			c := wallClock(y, mo, d+i, h, m, loc)
			wd := int(c.Weekday())
			if wd == 0 {
				wd = 7
			}
			if slices.Contains(r.Weekdays, wd) && c.After(after) {
				return c
			}
		}
	case "monthly":
		for i := 0; i <= 13; i++ {
			first := time.Date(y, mo+time.Month(i), 1, 0, 0, 0, 0, loc)
			yy, mm, _ := first.Date()
			last := time.Date(yy, mm+1, 0, 0, 0, 0, 0, loc).Day()
			if c := wallClock(yy, mm, min(r.Day, last), h, m, loc); c.After(after) {
				return c
			}
		}
	}
	return time.Time{}
}

// wallClock 当地某天的某个钟点。夏令时开始那天这个钟点不存在(比如 02:30):取跳过之后的同一刻(03:30),
// 不提前到跳过之前(Go 的 time.Date 这时会给出 01:30)。
func wallClock(y int, mo time.Month, d, h, m int, loc *time.Location) time.Time {
	c := time.Date(y, mo, d, h, m, 0, 0, loc)
	if c.Hour() == h && c.Minute() == m {
		return c
	}
	_, off := time.Date(y, mo, d, 0, 0, 0, 0, loc).Zone()
	return time.Date(y, mo, d, h, m, 0, 0, time.FixedZone("", off)).In(loc)
}

// modelUsable 服务和模型现在能不能用;不能用返回原因(给人看)。
func (s *AISchedules) modelUsable(ctx context.Context, user uuid.UUID, provider *uuid.UUID, model string) (string, error) {
	if provider == nil {
		return "模型服务已经删了", nil
	}
	var name, state, reason string
	var enabled *bool
	err := s.pool.QueryRow(ctx, `SELECT p.name, p.state, p.state_reason,
			(SELECT m.enabled FROM ai_models m WHERE m.provider_id = p.id AND m.model = $3)
		FROM ai_providers p WHERE p.id = $1 AND (p.owner_id = $2 OR p.owner_id IS NULL)`, *provider, user, model).
		Scan(&name, &state, &reason, &enabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return "模型服务已经删了", nil
	}
	if err != nil {
		return "", err
	}
	switch {
	case state == "auto_off":
		return fmt.Sprintf("模型服务「%s」自动停用了(%s)", name, reason), nil
	case state != "on":
		return fmt.Sprintf("模型服务「%s」停用了", name), nil
	case enabled == nil:
		return fmt.Sprintf("模型「%s」不在「%s」的列表里了", model, name), nil
	case !*enabled:
		return fmt.Sprintf("模型「%s」停用了", model), nil
	}
	return "", nil
}

func (s *AISchedules) normalizeInput(ctx context.Context, user uuid.UUID, in *AIScheduleInput) (*time.Location, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.Prompt = strings.TrimSpace(in.Prompt)
	in.Model = strings.TrimSpace(in.Model)
	if n := len([]rune(in.Title)); n == 0 || n > maxAIScheduleTitle {
		return nil, errf("INVALID_INPUT", "名字要 1–%d 个字", maxAIScheduleTitle)
	}
	if n := len([]rune(in.Prompt)); n == 0 || n > maxAISchedulePrompt {
		return nil, errf("INVALID_INPUT", "要做的事要 1–%d 个字", maxAISchedulePrompt)
	}
	rule, err := normalizeRule(in.Rule)
	if err != nil {
		return nil, err
	}
	in.Rule = rule
	in.TZ = strings.TrimSpace(in.TZ)
	loc, err := time.LoadLocation(in.TZ)
	if in.TZ == "" || in.TZ == "Local" || err != nil {
		return nil, errf("INVALID_INPUT", "时区不对(要像 Asia/Shanghai 这样)")
	}
	reason, err := s.modelUsable(ctx, user, &in.ProviderID, in.Model)
	if err != nil {
		return nil, err
	}
	if reason != "" {
		return nil, errf("INVALID_INPUT", "%s,换一个模型", reason)
	}
	return loc, nil
}

func (s *AISchedules) nextFor(enabled bool, rule AIScheduleRule, loc *time.Location) *time.Time {
	if !enabled {
		return nil
	}
	t := NextRunAfter(rule, loc, s.now())
	return &t
}

// Create 每人最多 20 个;服务器上没装运行环境的跑不了。
func (s *AISchedules) Create(ctx context.Context, user uuid.UUID, in AIScheduleInput) (AISchedule, error) {
	if !s.runs.Available() {
		return AISchedule{}, errf("AI_RUN_UNAVAILABLE", "服务器上没装助手的运行环境,定时任务跑不了")
	}
	loc, err := s.normalizeInput(ctx, user, &in)
	if err != nil {
		return AISchedule{}, err
	}
	var n int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM ai_schedules WHERE user_id = $1`, user).Scan(&n); err != nil {
		return AISchedule{}, err
	}
	if n >= maxAISchedules {
		return AISchedule{}, errf("INVALID_INPUT", "最多 %d 个定时任务", maxAISchedules)
	}
	rule, _ := json.Marshal(in.Rule)
	id := uuid.Must(uuid.NewV7())
	if _, err := s.pool.Exec(ctx, `INSERT INTO ai_schedules (id, user_id, title, prompt, provider_id, model, rule, tz, enabled, next_run_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		id, user, in.Title, in.Prompt, in.ProviderID, in.Model, rule, in.TZ, in.Enabled, s.nextFor(in.Enabled, in.Rule, loc)); err != nil {
		return AISchedule{}, err
	}
	return s.get(ctx, user, id)
}

func (s *AISchedules) Update(ctx context.Context, user, id uuid.UUID, in AIScheduleInput) (AISchedule, error) {
	if _, err := s.get(ctx, user, id); err != nil {
		return AISchedule{}, err
	}
	loc, err := s.normalizeInput(ctx, user, &in)
	if err != nil {
		return AISchedule{}, err
	}
	rule, _ := json.Marshal(in.Rule)
	if _, err := s.pool.Exec(ctx, `UPDATE ai_schedules SET title = $3, prompt = $4, provider_id = $5, model = $6, rule = $7, tz = $8,
		enabled = $9, next_run_at = $10, updated_at = now() WHERE id = $1 AND user_id = $2`,
		id, user, in.Title, in.Prompt, in.ProviderID, in.Model, rule, in.TZ, in.Enabled, s.nextFor(in.Enabled, in.Rule, loc)); err != nil {
		return AISchedule{}, err
	}
	return s.get(ctx, user, id)
}

// SetEnabled 暂停 / 恢复;恢复时从现在算下一次。
func (s *AISchedules) SetEnabled(ctx context.Context, user, id uuid.UUID, enabled bool) (AISchedule, error) {
	cur, err := s.get(ctx, user, id)
	if err != nil {
		return cur, err
	}
	loc, err := time.LoadLocation(cur.TZ)
	if err != nil {
		loc = time.UTC
	}
	if _, err := s.pool.Exec(ctx, `UPDATE ai_schedules SET enabled = $3, next_run_at = $4, updated_at = now() WHERE id = $1 AND user_id = $2`,
		id, user, enabled, s.nextFor(enabled, cur.Rule, loc)); err != nil {
		return cur, err
	}
	return s.get(ctx, user, id)
}

func (s *AISchedules) Delete(ctx context.Context, user, id uuid.UUID) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM ai_schedules WHERE id = $1 AND user_id = $2`, id, user)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// RunNow 现在跑一次,不改下次时间;上一次还在跑(排队、运行、等确认)的不能再起。
func (s *AISchedules) RunNow(ctx context.Context, user, id uuid.UUID) (AISchedule, error) {
	cur, err := s.get(ctx, user, id)
	if err != nil {
		return cur, err
	}
	if cur.LastStatus != nil && slices.Contains([]string{RunQueued, RunRunning, RunWaiting}, *cur.LastStatus) {
		return cur, errScheduleBusy
	}
	if !s.runs.Available() {
		return cur, errf("AI_RUN_UNAVAILABLE", "服务器上没装助手的运行环境,定时任务跑不了")
	}
	s.fire(ctx, user, cur)
	return s.get(ctx, user, id)
}

// Tick 到点的起一轮(AIRuns.Run 每分钟调一次)。先把下一次算好写回再起:停机错过的几次只补一次。
func (s *AISchedules) Tick(ctx context.Context) {
	now := s.now()
	rows, err := s.pool.Query(ctx, `SELECT s.id, s.user_id FROM ai_schedules s WHERE s.enabled AND s.next_run_at <= $1 ORDER BY s.next_run_at LIMIT 50`, now)
	if err != nil {
		if ctx.Err() == nil {
			slog.Warn("ai schedules: due", "err", err)
		}
		return
	}
	type due struct{ id, user uuid.UUID }
	var list []due
	for rows.Next() {
		var d due
		if rows.Scan(&d.id, &d.user) == nil {
			list = append(list, d)
		}
	}
	rows.Close()
	for _, d := range list {
		cur, err := s.get(ctx, d.user, d.id)
		if err != nil || !cur.Enabled || cur.NextRunAt == nil || cur.NextRunAt.After(now) {
			continue
		}
		loc, err := time.LoadLocation(cur.TZ)
		if err != nil {
			loc = time.UTC
		}
		next := NextRunAfter(cur.Rule, loc, now)
		// 只有还是这个 next_run_at 的才认领(防重复起)
		tag, err := s.pool.Exec(ctx, `UPDATE ai_schedules SET next_run_at = $3, updated_at = now() WHERE id = $1 AND next_run_at = $2 AND enabled`,
			cur.ID, *cur.NextRunAt, next)
		if err != nil || tag.RowsAffected() == 0 {
			continue
		}
		s.fire(ctx, d.user, cur)
	}
}

// fire 起一轮:模型不能用就跳过并通知;起不来记失败并通知。
func (s *AISchedules) fire(ctx context.Context, user uuid.UUID, cur AISchedule) {
	now := s.now()
	loc, err := time.LoadLocation(cur.TZ)
	if err != nil {
		loc = time.UTC
	}
	reason, err := s.modelUsable(ctx, user, cur.ProviderID, cur.Model)
	if err != nil {
		slog.Warn("ai schedules: model", "schedule", cur.ID, "err", err)
		return
	}
	if reason != "" {
		s.record(ctx, cur.ID, "skipped", reason, nil, nil, now)
		s.notify(ctx, user, Event{Kind: EvAssistantScheduleDone, Level: LvWarn,
			Title: fmt.Sprintf("定时任务「%s」没跑", cur.Title), Body: reason + "。任务没暂停,换个模型或把它打开后下次照常跑。",
			Target: &Target{Kind: TgAssistant}})
		return
	}
	local := now.In(loc)
	title := fmt.Sprintf("%s · %d月%d日", cur.Title, int(local.Month()), local.Day())
	conv, err := s.chats.Create(ctx, user, title, cur.ProviderID, cur.Model)
	if err == nil {
		_, err = s.pool.Exec(ctx, `UPDATE ai_conversations SET schedule_id = $2 WHERE id = $1`, conv.ID, cur.ID)
	}
	if err != nil {
		slog.Warn("ai schedules: conversation", "schedule", cur.ID, "err", err)
		return
	}
	contextText := fmt.Sprintf("这是定时任务「%s」,在 %s 自动运行;没有人在看,做完把结果写清楚。", cur.Title, local.Format("2006-01-02 15:04"))
	run, _, err := s.runs.Start(ctx, user, &conv.ID, cur.Prompt, contextText, nil, *cur.ProviderID, cur.Model)
	if err != nil {
		status, msg := "failed", err.Error()
		var se *Error
		if errors.As(err, &se) {
			msg = se.Message
			if se.Code == "AI_PROVIDER_OFF" || se.Code == "AI_MODEL_OFF" {
				status = "skipped"
			}
		}
		// 没起来:那段空对话不留(对话记录里不出现一段什么都没有的)
		if derr := s.chats.Delete(ctx, user, conv.ID); derr != nil {
			slog.Warn("ai schedules: drop empty conversation", "conversation", conv.ID, "err", derr)
		}
		s.record(ctx, cur.ID, status, msg, nil, nil, now)
		title := fmt.Sprintf("定时任务「%s」出错了", cur.Title)
		if status == "skipped" {
			title = fmt.Sprintf("定时任务「%s」没跑", cur.Title)
		}
		s.notify(ctx, user, Event{Kind: EvAssistantScheduleDone, Level: LvWarn, Title: title, Body: msg,
			Target: &Target{Kind: TgAssistant}})
		return
	}
	s.record(ctx, cur.ID, RunQueued, "", &run.ID, &conv.ID, now)
}

func (s *AISchedules) record(ctx context.Context, id uuid.UUID, status, msg string, run, conv *uuid.UUID, at time.Time) {
	if _, err := s.pool.Exec(ctx, `UPDATE ai_schedules SET last_status = $2, last_error = $3, last_run_id = $4,
		last_conversation_id = COALESCE($5, last_conversation_id), last_run_at = $6, updated_at = now() WHERE id = $1`,
		id, status, msg, run, conv, at); err != nil {
		slog.Warn("ai schedules: record", "schedule", id, "err", err)
	}
}

func (s *AISchedules) notify(ctx context.Context, user uuid.UUID, ev Event) {
	if s.notifier != nil {
		s.notifier.Notify(ctx, user, ev)
	}
}

// RunFinished 一轮结束时 AIRuns 调:是定时任务起的就记下结果并发通知(带花费),返回 true(调用方就不发通用的「助手做完了」)。
// 定时任务的通知不分组合并:每一次都是一件事,合并了就不推到手机了。
func (s *AISchedules) RunFinished(ctx context.Context, user, conv uuid.UUID, status, msg string) bool {
	var id uuid.UUID
	var title string
	var cost map[string]float64
	err := s.pool.QueryRow(ctx, `SELECT sc.id, sc.title, c.cost FROM ai_conversations c JOIN ai_schedules sc ON sc.id = c.schedule_id
		WHERE c.id = $1 AND c.user_id = $2`, conv, user).Scan(&id, &title, &cost)
	if err != nil {
		return false
	}
	if _, err := s.pool.Exec(ctx, `UPDATE ai_schedules SET last_status = $2, last_error = $3, updated_at = now()
		WHERE id = $1 AND last_conversation_id = $4`, id, status, msg, conv); err != nil {
		slog.Warn("ai schedules: finished", "schedule", id, "err", err)
	}
	if status == RunStopped {
		return true // 自己点的停,不用通知
	}
	ev := Event{Kind: EvAssistantScheduleDone, Level: LvInfo, Title: fmt.Sprintf("定时任务「%s」做完了", title),
		Target: &Target{Kind: TgAssistant, ID: conv.String()}}
	parts := []string{}
	if status == RunFailed {
		ev.Level, ev.Title = LvWarn, fmt.Sprintf("定时任务「%s」出错了", title)
		parts = append(parts, msg)
	}
	if c := costText(cost); c != "" {
		parts = append(parts, "这次"+c)
	}
	ev.Body = strings.Join(parts, ";")
	s.notify(ctx, user, ev)
	return true
}

var currencySymbols = map[string]string{"USD": "$", "CNY": "¥", "RMB": "¥", "EUR": "€", "GBP": "£", "JPY": "¥"}

// costText 「约 $0.02」「约 < $0.01」;几种币就用 + 连起来;没花钱为空。
func costText(cost map[string]float64) string {
	keys := make([]string, 0, len(cost))
	for k, v := range cost {
		if v > 0 {
			keys = append(keys, k)
		}
	}
	if len(keys) == 0 {
		return ""
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		code := strings.ToUpper(k)
		sym, ok := currencySymbols[code]
		amount := cost[k]
		var num string
		switch {
		case amount < 0.01:
			num = "< " + moneyNum(0.01)
		default:
			num = moneyNum(amount)
		}
		if ok {
			if strings.HasPrefix(num, "< ") {
				parts = append(parts, "< "+sym+strings.TrimPrefix(num, "< "))
			} else {
				parts = append(parts, sym+num)
			}
		} else {
			parts = append(parts, num+" "+code)
		}
	}
	return "约 " + strings.Join(parts, " + ")
}

func moneyNum(v float64) string {
	digits := 2
	if v >= 100 {
		digits = 0
	}
	s := fmt.Sprintf("%.*f", digits, v)
	if strings.Contains(s, ".") {
		s = strings.TrimRight(strings.TrimRight(s, "0"), ".")
	}
	return s
}
