package graph

// 助手(doc/33)的 GraphQL 转换。

import (
	"context"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
)

func aiKindToGQL(k string) AiProviderKind {
	return AiProviderKind(strings.ToUpper(strings.ReplaceAll(k, "-", "_")))
}

func aiKindFromGQL(k AiProviderKind) string {
	return strings.ToLower(strings.ReplaceAll(string(k), "_", "-"))
}

// gqlAiProvider manage = 当前用户能管这家:健康、余额、新模型数、模型总数只给能管的人。
func gqlAiProvider(p service.AIProvider, used map[uuid.UUID]int64, manage bool) *AiProvider {
	out := &AiProvider{
		ID: p.ID.String(), Name: p.Name, Kind: aiKindToGQL(p.Kind), BaseURL: p.BaseURL,
		Models: p.Models, HasKey: p.HasKey, Site: p.Site(), DailyTokens: p.DailyTokens,
		UsedTokens: used[p.ID], State: AiProviderState(strings.ToUpper(p.State)), StateReason: p.StateReason,
		StateAt: p.StateAt, Sort: int(p.Sort), UpdatedAt: p.UpdatedAt,
		ModelCount: len(p.Models), SyncedAt: p.SyncedAt, Manage: manage,
	}
	if out.Models == nil {
		out.Models = []string{}
	}
	if manage {
		out.ModelCount = int(p.ModelCount)
		out.NewModels = int(p.NewModels)
		h := &AiHealth{LastOkAt: p.Health.LastOKAt, LastErrorAt: p.Health.LastErrorAt, LastError: p.Health.LastError}
		if p.Health.LatencyMs != nil {
			ms := int(*p.Health.LatencyMs)
			h.LatencyMs = &ms
		}
		out.Health = h
		if b := p.Balance; b != nil {
			out.Balance = &AiBalance{Amount: b.Amount, Used: b.Used, Currency: b.Currency, Unlimited: b.Unlimited, At: b.At,
				Alert: service.BalanceAlertLine(&p), Low: service.BalanceLow(&p)}
		}
	}
	return out
}

func intPtr(n *int64) *int {
	if n == nil {
		return nil
	}
	v := int(*n)
	return &v
}

func gqlAiModel(m service.AIModel) *AiModel {
	e := m.Effective()
	out := &AiModel{
		ID: m.Model, Name: m.Name(), Enabled: m.Enabled, Source: AiModelSource(strings.ToUpper(m.Source)),
		IsNew: m.IsNew, Missing: m.MissingSince != nil,
		Vision: e.Vision, Tools: e.Tools, ContextWindow: intPtr(e.Context), MaxOutput: intPtr(e.Output),
		Thinking: m.Override.Thinking, Overridden: m.Override.Keys(),
	}
	if e.Reasoning != nil {
		out.Reasoning = append([]string{}, *e.Reasoning...)
	}
	if pr := e.Price; pr != nil {
		cur := pr.Currency
		if cur == "" {
			cur = "USD"
		}
		out.Price = &AiPrice{Input: pr.In, Output: pr.Out, CacheRead: pr.Cache, Currency: cur}
	}
	switch m.MetaSrc {
	case "upstream":
		out.MetaSource = "UPSTREAM"
	case "models.dev":
		out.MetaSource = "MODELS_DEV"
	}
	return out
}

func gqlAiModels(ms []service.AIModel) []*AiModel {
	out := make([]*AiModel, 0, len(ms))
	for _, m := range ms {
		out = append(out, gqlAiModel(m))
	}
	return out
}

func gqlAiCheck(r service.AICheckResult) *AiCheckResult {
	return &AiCheckResult{Ok: r.OK, Status: r.Status, Message: r.Message, LatencyMs: r.LatencyMs,
		Models: gqlAiModels(r.Models), KeyUnverified: r.KeyUnverified, Reply: r.Reply}
}

// aiOverride 手改资料:给了就整份替换。
func aiOverride(in *AiModelOverrideInput) *service.AIModelMeta {
	if in == nil {
		return nil
	}
	o := &service.AIModelMeta{Vision: in.Vision, Tools: in.Tools, Thinking: in.Thinking}
	if in.Reasoning != nil {
		r := append([]string{}, in.Reasoning...)
		o.Reasoning = &r
	}
	if in.ContextWindow != nil {
		n := int64(*in.ContextWindow)
		o.Context = &n
	}
	if in.MaxOutput != nil {
		n := int64(*in.MaxOutput)
		o.Output = &n
	}
	if in.PriceInput != nil || in.PriceOutput != nil || in.PriceCacheRead != nil {
		o.Price = &service.AIPrice{In: in.PriceInput, Out: in.PriceOutput, Cache: in.PriceCacheRead}
		if in.PriceCurrency != nil {
			o.Price.Currency = *in.PriceCurrency
		}
	}
	return o
}

func gqlAiUsage(r service.AIUsageRow) *AiUsageRow {
	out := &AiUsageRow{Day: r.Day.Format("2006-01-02"), UserID: r.UserID.String(), UserName: r.UserName, Model: r.Model,
		Purpose: strings.ToUpper(r.Purpose), Requests: int(r.Requests), InputTokens: r.InputTokens, CachedTokens: r.CachedTokens,
		OutputTokens: r.OutputTokens, Cost: r.Cost, Estimated: r.Estimated}
	if r.Cost != nil {
		cur := r.Currency
		if cur == "" {
			cur = "USD"
		}
		out.Currency = &cur
	}
	return out
}

func gqlAiModelRef(r *service.AIModelRef) *AiModelRef {
	if r == nil {
		return nil
	}
	return &AiModelRef{ProviderID: r.ProviderID.String(), Model: r.Model}
}

func aiInput(in AiProviderInput) service.AIProviderInput {
	out := service.AIProviderInput{Name: in.Name, Kind: aiKindFromGQL(in.Kind), BaseURL: in.BaseURL, Models: in.Models, Key: in.Key,
		BalanceAlert: in.BalanceAlert}
	if in.DailyTokens != nil {
		out.DailyTokens = *in.DailyTokens
	}
	return out
}

func gqlAssistantAccess(a service.AssistantAccess) *AssistantAccess {
	out := &AssistantAccess{Disabled: a.Disabled}
	for _, g := range service.AssistantGroups {
		out.Groups = append(out.Groups, &AssistantGroup{
			Key: g.Key, Label: g.Label, Scopes: g.Scopes, Outbound: g.Outbound,
			Permission:        AssistantPermission(strings.ToUpper(a.Policy[g.Key])),
			DefaultPermission: AssistantPermission(strings.ToUpper(g.Default)),
		})
	}
	return out
}

func gqlAiConversation(c service.AIConversation) *AiConversation {
	out := &AiConversation{
		ID: c.ID.String(), Title: c.Title, Model: c.Model, Entries: int(c.Entries), Runner: AiRunner(strings.ToUpper(c.Runner)),
		InputTokens: c.InputTokens, OutputTokens: c.OutputTokens, CachedTokens: c.CachedTokens, Direct: c.Direct,
		Cost: []*AiMoney{}, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
	// 按币种分开,币种排好序(界面上顺序稳定)
	curs := make([]string, 0, len(c.Cost))
	for cur := range c.Cost {
		curs = append(curs, cur)
	}
	slices.Sort(curs)
	for _, cur := range curs {
		out.Cost = append(out.Cost, &AiMoney{Amount: c.Cost[cur], Currency: cur})
	}
	if c.ProviderID != nil {
		s := c.ProviderID.String()
		out.ProviderID = &s
	}
	return out
}

// aiProviderArg 登录用户和服务 id。
func aiProviderArg(ctx context.Context, id string) (*service.Identity, uuid.UUID, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, uuid.Nil, err
	}
	pid, err := uuid.Parse(id)
	if err != nil {
		return nil, uuid.Nil, service.ErrNotFound
	}
	return ident, pid, nil
}

func optionalUUID(s *string) (*uuid.UUID, error) {
	if s == nil || *s == "" {
		return nil, nil
	}
	id, err := uuid.Parse(*s)
	if err != nil {
		return nil, service.ErrNotFound
	}
	return &id, nil
}

// assistantConversation 助手运行时读写对话:登录用户随意;服务器上跑的一轮只能碰它自己那个对话(doc/34)。
func assistantConversation(ctx context.Context, raw string) (*service.Identity, uuid.UUID, error) {
	ident, only, err := httpx.AssistantFrom(ctx)
	if err != nil {
		return nil, uuid.Nil, err
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return nil, uuid.Nil, service.ErrNotFound
	}
	if only != uuid.Nil && only != id {
		return nil, uuid.Nil, service.ErrForbidden
	}
	return ident, id, nil
}

func gqlAiRun(v service.AIRunView) *AiRun {
	out := &AiRun{
		ID: v.ID.String(), ConversationID: v.ConversationID.String(), Status: AiRunStatus(strings.ToUpper(v.Status)),
		Error: v.Error, CreatedAt: v.CreatedAt, StartedAt: v.StartedAt, FinishedAt: v.FinishedAt,
	}
	if len(v.Approval) > 0 {
		s := string(v.Approval)
		out.Approval = &s
	}
	return out
}
