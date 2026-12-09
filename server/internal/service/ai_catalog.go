package service

// models.dev 的模型资料(doc/40 三):每天最多下一次 api.json(约 7 MB,带 ETag),只留要用的几项,整表替换进
// ai_catalog_*。查的时候先找 api 地址和这家服务同一个域名的那一家,按模型 id 精确匹配;找不到再在所有家里
// 按 id 精确匹配,每项取出现最多的值(价格不取:各家转卖的价不一样,拿别家的价当这家的价会误导)。不按名字猜。

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	modelsDevURL    = "https://models.dev/api.json"
	aiCatalogKey    = "ai.catalog"
	aiCatalogMaxAge = 24 * time.Hour
)

type mdModel struct {
	Reasoning        *bool `json:"reasoning"`
	ReasoningOptions []struct {
		Type   string   `json:"type"`
		Values []string `json:"values"`
	} `json:"reasoning_options"`
	ToolCall   *bool `json:"tool_call"`
	Modalities *struct {
		Input []string `json:"input"`
	} `json:"modalities"`
	Limit *struct {
		Context float64 `json:"context"`
		Output  float64 `json:"output"`
	} `json:"limit"`
	Cost *struct {
		Input      *float64 `json:"input"`
		Output     *float64 `json:"output"`
		CacheRead  *float64 `json:"cache_read"`
		CacheWrite *float64 `json:"cache_write"`
	} `json:"cost"`
}

type mdProvider struct {
	Name   string             `json:"name"`
	API    string             `json:"api"`
	Models map[string]mdModel `json:"models"`
}

func (m mdModel) meta() AIModelMeta {
	var out AIModelMeta
	if m.Modalities != nil {
		v := hasImage(m.Modalities.Input)
		out.Vision = &v
	}
	out.Tools = m.ToolCall
	if m.Reasoning != nil {
		levels := []string{}
		if *m.Reasoning {
			for _, o := range m.ReasoningOptions {
				if o.Type == "effort" && len(o.Values) > 0 {
					// 「不思考」不算一个档位(和上游列表的 reasoning_efforts 一样去掉)
					for _, v := range o.Values {
						if v != "none" && v != "off" && v != "" {
							levels = append(levels, v)
						}
					}
					break
				}
			}
			if len(levels) == 0 {
				levels = []string{"on"}
			}
		}
		out.Reasoning = &levels
	}
	if m.Limit != nil {
		if m.Limit.Context > 0 {
			n := int64(m.Limit.Context)
			out.Context = &n
		}
		if m.Limit.Output > 0 {
			n := int64(m.Limit.Output)
			out.Output = &n
		}
	}
	if c := m.Cost; c != nil && (c.Input != nil || c.Output != nil) {
		out.Price = &AIPrice{In: c.Input, Out: c.Output, Cache: c.CacheRead, CacheWrite: c.CacheWrite, Currency: "USD"}
	}
	return out
}

// SetCatalogURL 换 models.dev 的地址(测试用假的)。
func (a *AI) SetCatalogURL(u string) { a.catalogURL = u }

type catalogState struct {
	ETag string    `json:"etag"`
	At   time.Time `json:"at"`
}

func (a *AI) catalogState(ctx context.Context) (catalogState, int, error) {
	var st catalogState
	err := a.pool.QueryRow(ctx, `SELECT value FROM instance_state WHERE key = $1`, aiCatalogKey).Scan(&st)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return st, 0, err
	}
	var n int
	if err := a.pool.QueryRow(ctx, `SELECT count(*) FROM ai_catalog_models`).Scan(&n); err != nil {
		return st, 0, err
	}
	return st, n, nil
}

// ensureCatalog 拉取前调:目录是空的就现在下(最多等 90 秒);过期了就在后台刷,这次先用旧的。下载失败不影响拉取。
func (a *AI) ensureCatalog(ctx context.Context) {
	st, n, err := a.catalogState(ctx)
	if err != nil {
		slog.Warn("ai catalog state", "err", err)
		return
	}
	if n == 0 {
		c, cancel := context.WithTimeout(context.WithoutCancel(ctx), 90*time.Second)
		defer cancel()
		if err := a.RefreshCatalog(c, false); err != nil {
			slog.Warn("ai catalog", "err", err)
		}
		return
	}
	if time.Since(st.At) > aiCatalogMaxAge {
		go func() {
			c, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Minute)
			defer cancel()
			if err := a.RefreshCatalog(c, false); err != nil {
				slog.Warn("ai catalog", "err", err)
			}
		}()
	}
}

// RefreshCatalog 下 models.dev 的 api.json;24 小时内下过就不下(force 除外),ETag 没变只更新时间。
// 同一时间只刷一次,别的调用直接返回。
func (a *AI) RefreshCatalog(ctx context.Context, force bool) error {
	if !a.catalogMu.TryLock() {
		return nil
	}
	defer a.catalogMu.Unlock()
	st, n, err := a.catalogState(ctx)
	if err != nil {
		return err
	}
	if !force && n > 0 && time.Since(st.At) < aiCatalogMaxAge {
		return nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.catalogURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "gopan")
	if n > 0 && st.ETag != "" {
		req.Header.Set("If-None-Match", st.ETag)
	}
	resp, err := a.openClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotModified {
		st.At = time.Now()
		_, err := a.pool.Exec(ctx, `INSERT INTO instance_state (key, value, updated_at) VALUES ($1, $2, now())
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, aiCatalogKey, st)
		return err
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("models.dev: HTTP %d", resp.StatusCode)
	}
	// 直接从响应流里解码成只含需要字段的结构,不留整份原文
	var data map[string]mdProvider
	if err := json.NewDecoder(http.MaxBytesReader(nil, resp.Body, 64<<20)).Decode(&data); err != nil {
		return fmt.Errorf("models.dev: %w", err)
	}
	if len(data) == 0 {
		return errors.New("models.dev: 空的")
	}
	provRows := make([][]any, 0, len(data))
	modelRows := make([][]any, 0, 12000)
	for id, p := range data {
		host := ""
		if u, err := url.Parse(p.API); err == nil {
			host = strings.ToLower(u.Hostname())
		}
		provRows = append(provRows, []any{id, p.Name, p.API, host})
		for mid, m := range p.Models {
			if mid == "" || len(mid) > maxAIModelID {
				continue
			}
			modelRows = append(modelRows, []any{id, mid, m.meta()})
		}
	}
	data = nil
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `DELETE FROM ai_catalog_models`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM ai_catalog_providers`); err != nil {
		return err
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"ai_catalog_providers"}, []string{"id", "name", "api", "host"}, pgx.CopyFromRows(provRows)); err != nil {
		return err
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"ai_catalog_models"}, []string{"provider", "model", "data"}, pgx.CopyFromRows(modelRows)); err != nil {
		return err
	}
	st = catalogState{ETag: resp.Header.Get("ETag"), At: time.Now()}
	if _, err := tx.Exec(ctx, `INSERT INTO instance_state (key, value, updated_at) VALUES ($1, $2, now())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, aiCatalogKey, st); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	slog.Info("ai catalog refreshed", "providers", len(provRows), "models", len(modelRows))
	return nil
}

// catalogMeta 按 host 和模型 id 查 models.dev 的资料;查不到的不在结果里。出错只记日志。
func (a *AI) catalogMeta(ctx context.Context, host string, ids []string) map[string]AIModelMeta {
	out := map[string]AIModelMeta{}
	if len(ids) == 0 {
		return out
	}
	if host != "" {
		rows, err := a.pool.Query(ctx, `SELECT m.model, m.data FROM ai_catalog_models m JOIN ai_catalog_providers p ON p.id = m.provider
			WHERE p.host = $1 AND m.model = ANY($2) ORDER BY p.id`, host, ids)
		if err != nil {
			slog.Warn("ai catalog lookup", "err", err)
			return out
		}
		for rows.Next() {
			var id string
			var meta AIModelMeta
			if err := rows.Scan(&id, &meta); err != nil {
				rows.Close()
				return out
			}
			if _, done := out[id]; !done {
				out[id] = meta
			}
		}
		rows.Close()
	}
	// 没按域名找到的:全库按 id(带 / 的再试最后一段)
	want := map[string][]string{} // 目录里的 id → 我们的 id
	var keys []string
	for _, id := range ids {
		if _, done := out[id]; done {
			continue
		}
		cands := []string{id}
		if i := strings.LastIndex(id, "/"); i >= 0 && i+1 < len(id) {
			cands = append(cands, id[i+1:])
		}
		for _, c := range cands {
			if _, seen := want[c]; !seen {
				keys = append(keys, c)
			}
			want[c] = append(want[c], id)
		}
	}
	if len(keys) == 0 {
		return out
	}
	rows, err := a.pool.Query(ctx, `SELECT model, data FROM ai_catalog_models WHERE model = ANY($1) ORDER BY provider`, keys)
	if err != nil {
		slog.Warn("ai catalog lookup", "err", err)
		return out
	}
	byKey := map[string][]AIModelMeta{}
	for rows.Next() {
		var k string
		var meta AIModelMeta
		if err := rows.Scan(&k, &meta); err != nil {
			rows.Close()
			return out
		}
		byKey[k] = append(byKey[k], meta)
	}
	rows.Close()
	for _, id := range ids {
		if _, done := out[id]; done {
			continue
		}
		// 先认完整 id,再认最后一段
		for _, k := range append([]string{id}, func() []string {
			if i := strings.LastIndex(id, "/"); i >= 0 && i+1 < len(id) {
				return []string{id[i+1:]}
			}
			return nil
		}()...) {
			if ms := byKey[k]; len(ms) > 0 {
				out[id] = modeMeta(ms)
				break
			}
		}
	}
	return out
}

// modeMeta 多家的资料每项取出现最多的值(一样多取先出现的);价格不取。
func modeMeta(ms []AIModelMeta) AIModelMeta {
	var out AIModelMeta
	pick := func(vals []string) (string, bool) {
		count := map[string]int{}
		best, bestN := "", 0
		for _, v := range vals {
			count[v]++
			if count[v] > bestN {
				best, bestN = v, count[v]
			}
		}
		return best, bestN > 0
	}
	var vis, tools, reas, ctx, outp []string
	for _, m := range ms {
		if m.Vision != nil {
			vis = append(vis, fmt.Sprint(*m.Vision))
		}
		if m.Tools != nil {
			tools = append(tools, fmt.Sprint(*m.Tools))
		}
		if m.Reasoning != nil {
			b, _ := json.Marshal(*m.Reasoning)
			reas = append(reas, string(b))
		}
		if m.Context != nil {
			ctx = append(ctx, fmt.Sprint(*m.Context))
		}
		if m.Output != nil {
			outp = append(outp, fmt.Sprint(*m.Output))
		}
	}
	if v, ok := pick(vis); ok {
		b := v == "true"
		out.Vision = &b
	}
	if v, ok := pick(tools); ok {
		b := v == "true"
		out.Tools = &b
	}
	if v, ok := pick(reas); ok {
		var r []string
		if json.Unmarshal([]byte(v), &r) == nil {
			out.Reasoning = &r
		}
	}
	if v, ok := pick(ctx); ok {
		var n int64
		if _, err := fmt.Sscan(v, &n); err == nil {
			out.Context = &n
		}
	}
	if v, ok := pick(outp); ok {
		var n int64
		if _, err := fmt.Sscan(v, &n); err == nil {
			out.Output = &n
		}
	}
	return out
}
