package graph

// 自动规则(doc/49)的解析器与转换。schema.resolvers.go 里的入口只转调这里。
// 只给登录用户自己(httpx.UserFrom:分享访客、助手运行凭证、MCP 凭据都是 FORBIDDEN)。

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
)

func autoRuleID(s string) (uuid.UUID, error) {
	id, err := uuid.Parse(s)
	if err != nil {
		return uuid.Nil, service.ErrNotFound
	}
	return id, nil
}

func autoRuleIDPtr(s *string) (*uuid.UUID, error) {
	if s == nil {
		return nil, nil
	}
	id, err := autoRuleID(*s)
	return &id, err
}

func autoRuleInput(in AutoRuleInput) (service.AutoRuleInput, error) {
	folder, err := autoRuleID(in.FolderID)
	if err != nil {
		return service.AutoRuleInput{}, err
	}
	archive, err := autoRuleIDPtr(in.ArchiveFolderID)
	if err != nil {
		return service.AutoRuleInput{}, err
	}
	out := service.AutoRuleInput{
		Name: in.Name, FolderID: folder, Extensions: in.Extensions,
		NamePattern: deref(in.NamePattern, ""), RenameTemplate: deref(in.RenameTemplate, ""),
		ArchiveFolderID: archive, ArchiveByType: deref(in.ArchiveByType, false),
	}
	if a := in.Assistant; a != nil {
		pid, err := autoRuleID(a.ProviderID)
		if err != nil {
			return out, err
		}
		out.Assistant = &service.AutoRuleAssistant{ProviderID: &pid, Model: a.Model, Prompt: a.Prompt}
	}
	if d := in.Describe; d != nil {
		pid, err := autoRuleID(d.ProviderID)
		if err != nil {
			return out, err
		}
		out.Describe = &service.AutoRuleDescribe{ProviderID: &pid, Model: d.Model}
	}
	return out, nil
}

func gqlAutoRule(r service.AutoRule) *AutoRule {
	out := &AutoRule{
		ID: r.ID.String(), Name: r.Name, Enabled: r.Enabled,
		FolderID: idPtrStr(r.FolderID), FolderPath: r.FolderPath,
		Extensions: r.Extensions, NamePattern: r.NamePattern, RenameTemplate: r.RenameTemplate,
		ArchiveFolderID: idPtrStr(r.ArchiveFolderID), ArchiveFolderPath: r.ArchiveFolderPath, ArchiveByType: r.ArchiveByType,
		EnabledAt: r.EnabledAt, LastRunAt: r.LastRunAt, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
	if a := r.Assistant; a != nil {
		out.Assistant = &AutoRuleAssistant{ProviderID: idPtrStr(a.ProviderID), Model: a.Model, Prompt: a.Prompt}
	}
	if d := r.Describe; d != nil {
		out.Describe = &AutoRuleDescribe{ProviderID: idPtrStr(d.ProviderID), Model: d.Model}
	}
	out.RenameBlocked = r.RenameBlocked
	return out
}

func gqlAutoRuleRun(v service.AutoRuleRun) *AutoRuleRun {
	return &AutoRuleRun{
		ID: v.ID.String(), RuleID: v.RuleID.String(), RuleName: v.RuleName, NodeID: v.NodeID.String(),
		Status:       AutoRuleRunStatus(strings.ToUpper(v.Status)),
		OriginalName: v.OriginalName, FinalName: v.FinalName, FromPath: v.FromPath, ToPath: v.ToPath,
		Error: optStr(v.Error), Attempts: v.Attempts, BatchID: idPtrStr(v.BatchID),
		AiConversationID: idPtrStr(v.AIConversationID), AiStatus: v.AIStatus, AiError: optStr(v.AIError),
		CreatedAt: v.CreatedAt, FinishedAt: v.FinishedAt, Undoable: v.Undoable,
		RenameNote: optStr(v.RenameNote), DescribeStatus: upperPtr(v.DescribeStatus), DescribeNote: optStr(v.DescribeNote),
	}
}

func upperPtr(s *string) *string {
	if s == nil {
		return nil
	}
	u := strings.ToUpper(*s)
	return &u
}

func gqlAutoRulePreview(p service.AutoRulePreview) *AutoRulePreview {
	return &AutoRulePreview{
		Matched: p.Matched, Reason: optStr(p.Reason), InFolder: p.InFolder, FromPath: p.FromPath, ToPath: p.ToPath,
		NewFolder: optStr(p.NewFolder), Assistant: p.Assistant, AssistantNote: optStr(p.AssistantNote),
		RenameNote: optStr(p.RenameNote), Describe: p.Describe, DescribeNote: optStr(p.DescribeNote),
	}
}

func (r *Resolver) autoRules(ctx context.Context) ([]*AutoRule, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	list, err := r.AutoRules.List(ctx, ident.UserID)
	if err != nil {
		return nil, err
	}
	out := make([]*AutoRule, 0, len(list))
	for _, v := range list {
		out = append(out, gqlAutoRule(v))
	}
	return out, nil
}

func (r *Resolver) autoRuleRuns(ctx context.Context, ruleID, cursor *string, limit *int) (*AutoRuleRunPage, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	rid, err := autoRuleIDPtr(ruleID)
	if err != nil {
		return nil, err
	}
	list, next, err := r.AutoRules.Runs(ctx, ident.UserID, rid, cursor, deref(limit, 50))
	if err != nil {
		return nil, err
	}
	out := &AutoRuleRunPage{Items: make([]*AutoRuleRun, 0, len(list)), NextCursor: next}
	for _, v := range list {
		out.Items = append(out.Items, gqlAutoRuleRun(v))
	}
	return out, nil
}

func (r *Resolver) previewAutoRule(ctx context.Context, nodeID string, ruleID *string, input *AutoRuleInput) (*AutoRulePreview, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	nid, err := autoRuleID(nodeID)
	if err != nil {
		return nil, err
	}
	rid, err := autoRuleIDPtr(ruleID)
	if err != nil {
		return nil, err
	}
	var in *service.AutoRuleInput
	if input != nil {
		v, err := autoRuleInput(*input)
		if err != nil {
			return nil, err
		}
		in = &v
	}
	p, err := r.AutoRules.Preview(ctx, ident.UserID, nid, rid, in)
	if err != nil {
		return nil, err
	}
	return gqlAutoRulePreview(p), nil
}

func (r *Resolver) saveAutoRule(ctx context.Context, id *string, input AutoRuleInput) (*AutoRule, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	in, err := autoRuleInput(input)
	if err != nil {
		return nil, err
	}
	var v service.AutoRule
	if id == nil {
		v, err = r.AutoRules.Create(ctx, ident.UserID, in)
	} else {
		var rid uuid.UUID
		if rid, err = autoRuleID(*id); err != nil {
			return nil, err
		}
		v, err = r.AutoRules.Update(ctx, ident.UserID, rid, in)
	}
	if err != nil {
		return nil, err
	}
	return gqlAutoRule(v), nil
}

func (r *Resolver) setAutoRuleEnabled(ctx context.Context, id string, enabled bool) (*AutoRule, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	rid, err := autoRuleID(id)
	if err != nil {
		return nil, err
	}
	v, err := r.AutoRules.SetEnabled(ctx, ident.UserID, rid, enabled)
	if err != nil {
		return nil, err
	}
	return gqlAutoRule(v), nil
}

func (r *Resolver) deleteAutoRule(ctx context.Context, id string) (bool, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return false, err
	}
	rid, err := autoRuleID(id)
	if err != nil {
		return false, err
	}
	return true, r.AutoRules.Delete(ctx, ident.UserID, rid)
}

func (r *Resolver) undoAutoRuleRun(ctx context.Context, id string) (*UndoResult, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	rid, err := autoRuleID(id)
	if err != nil {
		return nil, err
	}
	res, err := r.AutoRules.Undo(ctx, ident.UserID, rid)
	if err != nil {
		return nil, err
	}
	return gqlUndo(res), nil
}
