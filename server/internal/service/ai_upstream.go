package service

// 向模型服务发的请求(doc/40 三):拉模型列表、检查连接、查余额都是免费的 GET;「试一下」真发一句 hi(会花一点钱,
// 只有管理员点了才发)。自己的服务走挡内网的客户端,站点的不挡(和转发一样)。

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/fetcher"
)

const (
	aiListMaxBytes = 32 << 20
	aiListMaxPages = 10
	aiListMaxItems = 2000
)

// providerSecret 存着的 key(解密);没存为空串。
func (a *AI) providerSecret(ctx context.Context, id uuid.UUID) (string, error) {
	var sealed []byte
	if err := a.pool.QueryRow(ctx, `SELECT key_enc FROM ai_providers WHERE id = $1`, id).Scan(&sealed); err != nil {
		return "", err
	}
	if sealed == nil {
		return "", nil
	}
	return a.open(sealed)
}

// setUpstreamKey 各家放 key 的地方(和转发一样)。
func setUpstreamKey(req *http.Request, kind, key string) {
	if kind == "anthropic" {
		req.Header.Set("Anthropic-Version", "2023-06-01")
	}
	if key == "" {
		return
	}
	switch kind {
	case "anthropic":
		req.Header.Set("x-api-key", key)
	case "google":
		req.Header.Set("x-goog-api-key", key)
	default:
		req.Header.Set("Authorization", "Bearer "+key)
	}
}

type upstreamResp struct {
	status  int
	body    []byte
	latency time.Duration
}

// send 发一个请求,读回最多 limit 字节。连不上时 err 非空。
func send(ctx context.Context, c *http.Client, method, u, kind, key string, body []byte, limit int64) (upstreamResp, error) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, u, rd)
	if err != nil {
		return upstreamResp{}, err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("User-Agent", "gopan")
	setUpstreamKey(req, kind, key)
	start := time.Now()
	resp, err := c.Do(req)
	if err != nil {
		return upstreamResp{}, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit))
	r := upstreamResp{status: resp.StatusCode, body: data, latency: time.Since(start)}
	return r, err
}

// upstreamModel 上游列表里的一个模型和它自带的资料。
type upstreamModel struct {
	ID   string
	Meta AIModelMeta
}

// listURL 第一页 / 下一页的地址。
func listURL(kind, base, next string) string {
	switch kind {
	case "anthropic":
		u := base + "/v1/models?limit=1000"
		if next != "" {
			u += "&after_id=" + url.QueryEscape(next)
		}
		return u
	case "google":
		u := base + "/models?pageSize=1000"
		if next != "" {
			u += "&pageToken=" + url.QueryEscape(next)
		}
		return u
	}
	return base + "/models"
}

// fetchModelList 拉整个模型列表(翻页)。first 是第一页的回应(检查连接要看状态码和耗时)。
func (a *AI) fetchModelList(ctx context.Context, p *AIProvider, key string) (list []upstreamModel, first upstreamResp, err error) {
	c := a.clientFor(p)
	next := ""
	seen := map[string]bool{}
	for page := 0; page < aiListMaxPages; page++ {
		r, err := send(ctx, c, http.MethodGet, listURL(p.Kind, p.BaseURL, next), p.Kind, key, nil, aiListMaxBytes)
		if page == 0 {
			first = r
		}
		if err != nil {
			return list, first, err
		}
		if r.status != http.StatusOK {
			if page == 0 {
				return list, first, nil
			}
			break
		}
		items, nxt, ok := parseModelList(p.Kind, r.body)
		if !ok {
			if page == 0 {
				return nil, first, errNotAList
			}
			break
		}
		for _, it := range items {
			if !seen[it.ID] && len(list) < aiListMaxItems {
				seen[it.ID] = true
				list = append(list, it)
			}
		}
		if nxt == "" || (p.Kind != "anthropic" && p.Kind != "google") {
			break
		}
		next = nxt
	}
	return list, first, nil
}

var errNotAList = errors.New("not a model list")

// parseModelList 认几种写法:{"data": [...]}(OpenAI 兼容、Anthropic)、{"models": [...]}(Google、部分中转站)、直接一个数组。
func parseModelList(kind string, body []byte) (items []upstreamModel, next string, ok bool) {
	var raw any
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, "", false
	}
	var arr []any
	switch v := raw.(type) {
	case []any:
		arr = v
	case map[string]any:
		if d, isArr := v["data"].([]any); isArr {
			arr = d
		} else if d, isArr := v["models"].([]any); isArr {
			arr = d
		} else {
			return nil, "", false
		}
		switch kind {
		case "anthropic":
			if more, _ := v["has_more"].(bool); more {
				next, _ = v["last_id"].(string)
			}
		case "google":
			next, _ = v["nextPageToken"].(string)
		}
	default:
		return nil, "", false
	}
	for _, x := range arr {
		m, isMap := x.(map[string]any)
		if !isMap {
			if s, isStr := x.(string); isStr && s != "" {
				items = append(items, upstreamModel{ID: s})
			}
			continue
		}
		id, _ := m["id"].(string)
		if id == "" {
			id, _ = m["name"].(string)
		}
		id = strings.TrimPrefix(strings.TrimSpace(id), "models/")
		if id == "" || len(id) > maxAIModelID {
			continue
		}
		if kind == "google" {
			if methods, has := m["supportedGenerationMethods"].([]any); has && !containsStr(methods, "generateContent") {
				continue
			}
		}
		items = append(items, upstreamModel{ID: id, Meta: metaFromUpstream(kind, m)})
	}
	return items, next, true
}

func containsStr(arr []any, s string) bool {
	for _, x := range arr {
		if v, ok := x.(string); ok && v == s {
			return true
		}
	}
	return false
}

func strList(v any) ([]string, bool) {
	arr, ok := v.([]any)
	if !ok {
		return nil, false
	}
	out := []string{}
	for _, x := range arr {
		if s, ok := x.(string); ok {
			out = append(out, s)
		}
	}
	return out, true
}

// numOf 数字或数字字符串。
func numOf(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, !math.IsNaN(x) && !math.IsInf(x, 0)
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		return f, err == nil && !math.IsNaN(f) && !math.IsInf(f, 0)
	}
	return 0, false
}

func digAny(m map[string]any, path ...string) any {
	var cur any = m
	for _, k := range path {
		obj, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = obj[k]
	}
	return cur
}

func firstInt(m map[string]any, paths ...[]string) *int64 {
	for _, p := range paths {
		if f, ok := numOf(digAny(m, p...)); ok && f > 0 && f < 1e10 {
			n := int64(f)
			return &n
		}
	}
	return nil
}

func firstBool(m map[string]any, paths ...[]string) *bool {
	for _, p := range paths {
		if b, ok := digAny(m, p...).(bool); ok {
			return &b
		}
	}
	return nil
}

func hasImage(mods []string) bool {
	for _, x := range mods {
		if x == "image" || strings.HasPrefix(x, "image/") {
			return true
		}
	}
	return false
}

// metaFromUpstream 上游列表里每个模型自带的资料;各家字段不一,认常见的几种(doc/40 三)。
func metaFromUpstream(kind string, m map[string]any) AIModelMeta {
	var meta AIModelMeta
	meta.Context = firstInt(m, []string{"context_length"}, []string{"context_window"}, []string{"max_context_length"},
		[]string{"max_model_len"}, []string{"max_input_tokens"}, []string{"input_token_limit"}, []string{"inputTokenLimit"},
		[]string{"contextWindow"}, []string{"top_provider", "context_length"})
	outPaths := [][]string{{"max_output_tokens"}, {"max_completion_tokens"}, {"output_token_limit"}, {"outputTokenLimit"},
		{"maxOutputTokens"}, {"top_provider", "max_completion_tokens"}}
	if kind == "anthropic" {
		outPaths = append(outPaths, []string{"max_tokens"})
	}
	meta.Output = firstInt(m, outPaths...)

	meta.Vision = firstBool(m, []string{"vision"}, []string{"supports_vision"}, []string{"capabilities", "vision"})
	if meta.Vision == nil {
		for _, p := range [][]string{{"architecture", "input_modalities"}, {"modalities", "input"}, {"input_modalities"}} {
			if mods, ok := strList(digAny(m, p...)); ok {
				v := hasImage(mods)
				meta.Vision = &v
				break
			}
		}
	}

	params, hasParams := strList(m["supported_parameters"])
	meta.Tools = firstBool(m, []string{"tool_call"}, []string{"supports_tools"}, []string{"supports_function_calling"},
		[]string{"function_calling"}, []string{"capabilities", "function_calling"}, []string{"capabilities", "tools"})
	if meta.Tools == nil && hasParams {
		v := slices.Contains(params, "tools")
		meta.Tools = &v
	}

	if efforts, ok := strList(m["reasoning_efforts"]); ok {
		levels := []string{}
		for _, e := range efforts {
			if e != "off" && e != "none" && e != "" {
				levels = append(levels, e)
			}
		}
		meta.Reasoning = &levels
	} else if t, ok := m["thinking"].(bool); ok {
		levels := []string{}
		if t {
			levels = []string{"on"}
		}
		meta.Reasoning = &levels
	} else if hasParams {
		levels := []string{}
		if slices.Contains(params, "reasoning") || slices.Contains(params, "include_reasoning") {
			levels = []string{"on"}
		}
		meta.Reasoning = &levels
	}

	if pr, ok := m["pricing"].(map[string]any); ok {
		meta.Price = priceFromUpstream(pr)
	}
	return meta
}

// priceFromUpstream 两种常见写法:每百万(input_per_m…)、每 token 的字符串(OpenRouter 的 prompt / completion)。
func priceFromUpstream(pr map[string]any) *AIPrice {
	p := &AIPrice{Currency: "USD"}
	if c, ok := pr["currency"].(string); ok && c != "" {
		p.Currency = strings.ToUpper(c)
	}
	perM := func(keys ...string) *float64 {
		for _, k := range keys {
			if f, ok := numOf(pr[k]); ok && f >= 0 {
				return &f
			}
		}
		return nil
	}
	perToken := func(keys ...string) *float64 {
		for _, k := range keys {
			if f, ok := numOf(pr[k]); ok && f >= 0 {
				v := math.Round(f*1e6*1e6) / 1e6
				return &v
			}
		}
		return nil
	}
	p.In = perM("input_per_m", "input_per_million", "input")
	p.Out = perM("output_per_m", "output_per_million", "output")
	p.Cache = perM("cached_input_per_m", "cache_read_per_m", "cache_read")
	if p.In == nil && p.Out == nil {
		p.In = perToken("prompt")
		p.Out = perToken("completion")
		if p.Cache == nil {
			p.Cache = perToken("input_cache_read")
		}
	}
	if p.In == nil && p.Out == nil && p.Cache == nil {
		return nil
	}
	return p
}

// ---------- 检查连接(免费) ----------

// AICheckResult 检查连接 / 试一下的结果。
type AICheckResult struct {
	OK            bool
	Status        int
	Message       string
	LatencyMs     int
	Models        []AIModel
	KeyUnverified bool
	Reply         string
}

func secs(d time.Duration) string { return fmt.Sprintf("%.1f 秒", d.Seconds()) }

// failMessage 没成功时给人看的一句话。
func failMessage(status int, body []byte, err error) string {
	if err != nil {
		if errors.Is(err, fetcher.ErrBlocked) {
			return "地址不允许访问(内网地址)"
		}
		if errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "Timeout") {
			return "连不上:超时了"
		}
		return "连不上:" + shortErr(err)
	}
	switch status {
	case http.StatusUnauthorized:
		return "key 不对(401)"
	case http.StatusForbidden:
		return "没有权限(403)" + excerptSuffix(body)
	case http.StatusNotFound:
		return "地址不对(404)"
	case http.StatusPaymentRequired:
		return "余额不足(402)"
	case http.StatusTooManyRequests:
		return "请求太多,被限流了(429)"
	}
	return fmt.Sprintf("上游出错(%d)", status) + excerptSuffix(body)
}

func shortErr(err error) string {
	s := err.Error()
	if i := strings.LastIndex(s, ": "); i >= 0 && i+2 < len(s) {
		s = s[i+2:]
	}
	return truncRunes(s, 120)
}

func excerptSuffix(body []byte) string {
	e := upstreamExcerpt(body, 120)
	if e == "" {
		return ""
	}
	return ":" + e
}

// upstreamExcerpt 上游回的错误里给人看的那句(有 message 取 message),截到 n 个字。
func upstreamExcerpt(body []byte, n int) string {
	var v map[string]any
	if json.Unmarshal(body, &v) == nil {
		for _, p := range [][]string{{"error", "message"}, {"message"}, {"error"}, {"detail"}, {"msg"}} {
			if s, ok := digAny(v, p...).(string); ok && strings.TrimSpace(s) != "" {
				return truncRunes(strings.TrimSpace(s), n)
			}
		}
	}
	s := strings.Join(strings.Fields(string(body)), " ")
	if strings.HasPrefix(s, "<") { // HTML 错误页没什么可看的
		return ""
	}
	return truncRunes(s, n)
}

func truncRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}

// CheckProvider 检查连接(doc/40):请求一次模型列表;再不带 key 请求一次同一个地址,拿得到就说明列表不验 key。
// 给 id 查已存的;给 draft 查还没存的(和 id 一起给时 draft 盖上去,key 为 nil 用存着的)。
// 不带 id 的 draft:管理员按站点服务查(不挡地址),别人按自己的服务查。
func (a *AI) CheckProvider(ctx context.Context, caller uuid.UUID, id *uuid.UUID, draft *AIProviderInput) (AICheckResult, error) {
	var p AIProvider
	key := ""
	if id != nil {
		cur, err := a.editable(ctx, caller, *id)
		if err != nil {
			return AICheckResult{}, err
		}
		p = cur
		if key, err = a.providerSecret(ctx, cur.ID); err != nil {
			return AICheckResult{}, err
		}
	} else if draft == nil {
		return AICheckResult{}, errf("INVALID_INPUT", "要给服务或者填好的表单")
	} else if a.admin.Require(ctx, caller) != nil {
		owner := caller
		p.OwnerID = &owner
	}
	if draft != nil {
		in := *draft
		in.Models = nil
		if strings.TrimSpace(in.Name) == "" {
			in.Name = "draft"
		}
		if err := normalizeAIInput(&in, p.Site()); err != nil {
			return AICheckResult{}, err
		}
		p.Kind, p.BaseURL = in.Kind, in.BaseURL
		if in.Key != nil {
			key = *in.Key
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	list, first, err := a.fetchModelList(ctx, &p, key)
	res := AICheckResult{Status: first.status, LatencyMs: int(first.latency.Milliseconds()), Models: []AIModel{}}
	switch {
	case errors.Is(err, errNotAList):
		res.Message = "连上了,但回来的不是模型列表(地址可能不对)"
		return res, nil
	case err != nil || first.status != http.StatusOK:
		res.Message = failMessage(first.status, first.body, err)
		return res, nil
	}
	res.OK = true
	res.Message = fmt.Sprintf("通了 · %d 个模型 · %s", len(list), secs(first.latency))
	if len(list) == 0 {
		// 有的中转站不公开模型列表(接口通、列表空),模型其实能用:手动添加
		res.Message = fmt.Sprintf("通了 · %s;但上游的模型列表是空的,这家可能不公开列表,模型要手动添加", secs(first.latency))
	}
	if key != "" {
		if r, err := send(ctx, a.clientFor(&p), http.MethodGet, listURL(p.Kind, p.BaseURL, ""), p.Kind, "", nil, aiListMaxBytes); err == nil && r.status == http.StatusOK {
			if _, _, ok := parseModelList(p.Kind, r.body); ok {
				res.KeyUnverified = true
				res.Message += ";不带 key 也拿得到列表,key 对不对这里看不出来"
			}
		}
	}
	metas, srcs := a.resolveMeta(ctx, p.BaseURL, list)
	for _, it := range list {
		res.Models = append(res.Models, AIModel{ProviderID: p.ID, Model: it.ID, Source: "upstream", Meta: metas[it.ID], MetaSrc: srcs[it.ID]})
	}
	return res, nil
}

// resolveMeta 每个模型的资料:上游自带的逐项优先,缺的用 models.dev 补。meta_src:上游给了任何一项就算上游。
func (a *AI) resolveMeta(ctx context.Context, baseURL string, list []upstreamModel) (map[string]AIModelMeta, map[string]string) {
	ids := make([]string, 0, len(list))
	for _, it := range list {
		ids = append(ids, it.ID)
	}
	cat := a.catalogMeta(ctx, aiHostOf(baseURL), ids)
	metas := make(map[string]AIModelMeta, len(list))
	srcs := make(map[string]string, len(list))
	for _, it := range list {
		c, inCat := cat[it.ID]
		metas[it.ID] = it.Meta.over(c)
		switch {
		case !it.Meta.empty():
			srcs[it.ID] = "upstream"
		case inCat && !c.empty():
			srcs[it.ID] = "models.dev"
		default:
			srcs[it.ID] = ""
		}
	}
	return metas, srcs
}

func aiHostOf(base string) string {
	u, err := url.Parse(base)
	if err != nil {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

// ---------- 拉取模型(免费) ----------

// SyncModels 从上游拉模型列表(doc/40):新的加进来不启用,上游没了的标出来,资料更新(手改的不动)。
func (a *AI) SyncModels(ctx context.Context, caller, id uuid.UUID) (AIProvider, error) {
	p, err := a.editable(ctx, caller, id)
	if err != nil {
		return p, err
	}
	if err := a.syncProvider(ctx, &p); err != nil {
		return p, err
	}
	return a.getProvider(ctx, a.pool, id)
}

func (a *AI) syncProvider(ctx context.Context, p *AIProvider) error {
	key, err := a.providerSecret(ctx, p.ID)
	if err != nil {
		return err
	}
	ctx2, cancel := context.WithTimeout(ctx, 60*time.Second)
	list, first, err := a.fetchModelList(ctx2, p, key)
	cancel()
	switch {
	case errors.Is(err, errNotAList):
		return &Error{Code: "AI_UPSTREAM", Message: "拉不到模型列表:回来的不是模型列表(地址可能不对)"}
	case err != nil || first.status != http.StatusOK:
		return &Error{Code: "AI_UPSTREAM", Message: "拉不到模型列表:" + failMessage(first.status, first.body, err)}
	}
	a.ensureCatalog(ctx)
	metas, srcs := a.resolveMeta(ctx, p.BaseURL, list)

	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	rows, _, err := countModels(ctx, tx, p.ID)
	if err != nil {
		return err
	}
	ids := make([]string, 0, len(list))
	for _, it := range list {
		ids = append(ids, it.ID)
		tag, err := tx.Exec(ctx, `UPDATE ai_models SET missing_since = NULL, meta = $3, meta_src = $4, updated_at = now()
			WHERE provider_id = $1 AND model = $2`, p.ID, it.ID, metas[it.ID], srcs[it.ID])
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 || rows >= maxAIModelRows {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO ai_models (provider_id, model, enabled, sort, source, meta, meta_src)
			VALUES ($1, $2, false, (SELECT COALESCE(max(sort) + 1, 0) FROM ai_models WHERE provider_id = $1), 'upstream', $3, $4)`,
			p.ID, it.ID, metas[it.ID], srcs[it.ID]); err != nil {
			return err
		}
		rows++
	}
	// 上游列表是空的(有的中转站不公开列表):看不出谁下架了,不标;以前误标的也清掉
	if len(ids) == 0 {
		if _, err := tx.Exec(ctx, `UPDATE ai_models SET missing_since = NULL WHERE provider_id = $1 AND missing_since IS NOT NULL`, p.ID); err != nil {
			return err
		}
	} else if _, err := tx.Exec(ctx, `UPDATE ai_models SET missing_since = now()
		WHERE provider_id = $1 AND missing_since IS NULL AND NOT (model = ANY($2))`, p.ID, ids); err != nil {
		return err
	}
	// 上游列表里没有的(手填的):资料还空着就用 models.dev 补
	var bare []string
	r, err := tx.Query(ctx, `SELECT model FROM ai_models WHERE provider_id = $1 AND meta_src = '' AND NOT (model = ANY($2))`, p.ID, ids)
	if err != nil {
		return err
	}
	for r.Next() {
		var m string
		if err := r.Scan(&m); err != nil {
			r.Close()
			return err
		}
		bare = append(bare, m)
	}
	r.Close()
	if len(bare) > 0 {
		for id, meta := range a.catalogMeta(ctx, aiHostOf(p.BaseURL), bare) {
			if _, err := tx.Exec(ctx, `UPDATE ai_models SET meta = $3, meta_src = 'models.dev', updated_at = now()
				WHERE provider_id = $1 AND model = $2`, p.ID, id, meta); err != nil {
				return err
			}
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE ai_providers SET synced_at = now() WHERE id = $1`, p.ID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ---------- 试一下(会花一点钱,点了才发) ----------

// testRequest 各家「hi,最多回 1 个 token」的请求。
func testRequest(kind, base, model string, completionField bool) (string, []byte) {
	switch kind {
	case "anthropic":
		b, _ := json.Marshal(map[string]any{"model": model, "max_tokens": 1, "messages": []any{map[string]any{"role": "user", "content": "hi"}}})
		return base + "/v1/messages", b
	case "google":
		b, _ := json.Marshal(map[string]any{
			"contents":         []any{map[string]any{"role": "user", "parts": []any{map[string]any{"text": "hi"}}}},
			"generationConfig": map[string]any{"maxOutputTokens": 1},
		})
		return base + "/models/" + url.PathEscape(model) + ":generateContent", b
	case "openai-responses":
		b, _ := json.Marshal(map[string]any{"model": model, "input": "hi", "max_output_tokens": 16})
		return base + "/responses", b
	}
	field := "max_tokens"
	if completionField {
		field = "max_completion_tokens"
	}
	b, _ := json.Marshal(map[string]any{"model": model, "messages": []any{map[string]any{"role": "user", "content": "hi"}}, field: 1, "stream": false})
	return base + "/chat/completions", b
}

// testReply 从回应里抠出回的字和用量。
func testReply(kind string, body []byte) (reply string, in, out int64) {
	var v map[string]any
	if json.Unmarshal(body, &v) != nil {
		return "", 0, 0
	}
	switch kind {
	case "anthropic":
		if arr, ok := v["content"].([]any); ok && len(arr) > 0 {
			reply, _ = digAny(map[string]any{"x": arr[0]}, "x", "text").(string)
		}
	case "google":
		if arr, ok := v["candidates"].([]any); ok && len(arr) > 0 {
			if parts, ok := digAny(map[string]any{"x": arr[0]}, "x", "content", "parts").([]any); ok && len(parts) > 0 {
				reply, _ = digAny(map[string]any{"x": parts[0]}, "x", "text").(string)
			}
		}
	case "openai-responses":
		reply, _ = v["output_text"].(string)
		if reply == "" {
			if arr, ok := v["output"].([]any); ok {
				for _, o := range arr {
					if content, ok := digAny(map[string]any{"x": o}, "x", "content").([]any); ok {
						for _, c := range content {
							if t, ok := digAny(map[string]any{"x": c}, "x", "text").(string); ok {
								reply += t
							}
						}
					}
				}
			}
		}
	default:
		if arr, ok := v["choices"].([]any); ok && len(arr) > 0 {
			reply, _ = digAny(map[string]any{"x": arr[0]}, "x", "message", "content").(string)
			if reply == "" {
				reply, _ = digAny(map[string]any{"x": arr[0]}, "x", "message", "reasoning_content").(string)
			}
		}
	}
	for _, u := range []any{v["usage"], v["usageMetadata"]} {
		obj, ok := u.(map[string]any)
		if !ok {
			continue
		}
		for _, k := range []string{"prompt_tokens", "input_tokens", "promptTokenCount"} {
			if f, ok := numOf(obj[k]); ok {
				in = int64(f)
				break
			}
		}
		for _, k := range []string{"completion_tokens", "output_tokens", "candidatesTokenCount"} {
			if f, ok := numOf(obj[k]); ok {
				out = int64(f)
				break
			}
		}
	}
	return strings.TrimSpace(reply), in, out
}

// TestModel 试一下(doc/40,会花一点钱):真发一句 hi,最多回 1 个 token。记用量(记在 caller 名下)和健康。
func (a *AI) TestModel(ctx context.Context, caller, provider uuid.UUID, model string) (AICheckResult, error) {
	p, err := a.editable(ctx, caller, provider)
	if err != nil {
		return AICheckResult{}, err
	}
	model = strings.TrimSpace(model)
	var exists bool
	if err := a.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM ai_models WHERE provider_id = $1 AND model = $2)`, provider, model).Scan(&exists); err != nil {
		return AICheckResult{}, err
	}
	if !exists {
		return AICheckResult{}, errf("NOT_FOUND", "没有「%s」这个模型", model)
	}
	key, err := a.providerSecret(ctx, provider)
	if err != nil {
		return AICheckResult{}, err
	}
	ctx2, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	u, body := testRequest(p.Kind, p.BaseURL, model, false)
	r, err := send(ctx2, a.clientFor(&p), http.MethodPost, u, p.Kind, key, body, 1<<20)
	// 推理模型不认 max_tokens 的,换 max_completion_tokens 再试一次
	if err == nil && p.Kind == "openai" && r.status == http.StatusBadRequest && bytes.Contains(r.body, []byte("max_completion_tokens")) {
		u, body = testRequest(p.Kind, p.BaseURL, model, true)
		r, err = send(ctx2, a.clientFor(&p), http.MethodPost, u, p.Kind, key, body, 1<<20)
	}
	res := AICheckResult{Status: r.status, LatencyMs: int(r.latency.Milliseconds()), Models: []AIModel{}}
	if err != nil {
		res.Message = failMessage(0, nil, err)
		a.RecordFailure(context.WithoutCancel(ctx), p.ID, 0, nil, err)
		return res, nil
	}
	if r.status >= 300 {
		res.Message = failMessage(r.status, r.body, nil)
		a.RecordFailure(context.WithoutCancel(ctx), p.ID, r.status, r.body, nil)
		return res, nil
	}
	reply, in, out := testReply(p.Kind, r.body)
	res.OK, res.Reply = true, reply
	if reply != "" {
		res.Message = fmt.Sprintf("能用 · 回了「%s」· %s", truncRunes(reply, 20), secs(r.latency))
	} else {
		res.Message = "能用 · " + secs(r.latency)
	}
	bg := context.WithoutCancel(ctx)
	_ = a.RecordUsage(bg, caller, p.ID, model, in, out)
	a.RecordOK(bg, p.ID, r.latency)
	return res, nil
}
