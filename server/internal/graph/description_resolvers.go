package graph

// 文件描述(doc/51)的 resolver(schema.resolvers.go 里的生成桩只转调这里)。
// 只认登录用户自己(ScopeUser):分享访客、助手运行凭证读到的 description 一律是 null,写一律 FORBIDDEN。

import (
	"context"
	"time"

	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
)

func gqlNodeDescription(d *service.NodeDescription) *NodeDescription {
	if d == nil {
		return nil
	}
	src := NodeDescriptionSourceManual
	if d.Source == "ai" {
		src = NodeDescriptionSourceAi
	}
	return &NodeDescription{Text: d.Text, Source: src, AiModel: d.AIModel, UpdatedAt: d.UpdatedAt}
}

// descOf Node.description:属主本人的查询里才有;访客、运行凭证、别人的节点为 null(不报错,免得整个查询失败)。
func (r *Resolver) descOf(ctx context.Context, obj *Node) (*NodeDescription, error) {
	if r.Descriptions == nil {
		return nil, nil
	}
	ident, err := httpx.IdentityFrom(ctx)
	if err != nil || ident.Scope != service.ScopeUser {
		return nil, nil
	}
	nid, err := parseID(obj.ID)
	if err != nil {
		return nil, nil
	}
	d, err := r.Descriptions.Get(ctx, ident.UserID, nid)
	if err != nil {
		return nil, err
	}
	return gqlNodeDescription(d), nil
}

func (r *Resolver) descSet(ctx context.Context, nodeID, text string, aiModel *string, expectedUpdatedAt *time.Time) (*Node, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	nid, err := parseID(nodeID)
	if err != nil {
		return nil, err
	}
	if _, err := r.Descriptions.Set(ctx, ident.UserID, nid, text, aiModel, expectedUpdatedAt); err != nil {
		return nil, err
	}
	return r.getNodeFull(ctx, ident.UserID, nid)
}

func (r *Resolver) descClear(ctx context.Context, nodeID string) (*Node, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	nid, err := parseID(nodeID)
	if err != nil {
		return nil, err
	}
	if err := r.Descriptions.Clear(ctx, ident.UserID, nid); err != nil {
		return nil, err
	}
	return r.getNodeFull(ctx, ident.UserID, nid)
}

func (r *Resolver) descGenerate(ctx context.Context, nodeID, providerID, model string) (*NodeDescriptionDraft, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	nid, err := parseID(nodeID)
	if err != nil {
		return nil, err
	}
	pid, err := parseID(providerID)
	if err != nil {
		return nil, err
	}
	d, err := r.Descriptions.Generate(ctx, ident.UserID, nid, pid, model)
	if err != nil {
		return nil, err
	}
	out := &NodeDescriptionDraft{
		Text: d.Text, ProviderID: d.Provider.String(), Model: d.Model, Basis: d.Basis,
		InputTokens: d.Usage.Input, OutputTokens: d.Usage.Output,
	}
	if d.Cost != nil {
		out.Cost = &AiMoney{Amount: d.Cost.Amount, Currency: d.Cost.Currency}
	}
	return out, nil
}
