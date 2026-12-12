package graph

// 管理记录(doc/52)的挂钩:别的服务里的管理操作、本人的账号操作做成之后补记一条。
// 记失败只打日志:操作已经做成了,不能因为记录写不进去就对用户报错。

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/service"
)

func (r *Resolver) auditRecord(ctx context.Context, e service.AuditEvent) {
	if r.Audit == nil {
		return
	}
	if err := r.Audit.Record(ctx, e); err != nil {
		slog.Warn("audit: record", "action", e.Action, "err", err)
	}
}

func (r *Resolver) auditSelf(ctx context.Context, user uuid.UUID, action, summary string, changes map[string]service.AuditChange) {
	r.auditRecord(ctx, service.AuditEvent{Actor: &user, Action: action, TargetID: &user, Changes: changes, Summary: summary})
}

// auditSiteProvider 站点提供的模型服务才记(自己的服务是个人设置,不算管理操作)
func (r *Resolver) auditSiteProvider(ctx context.Context, actor uuid.UUID, p service.AIProvider, summary string, changes map[string]service.AuditChange) {
	if p.OwnerID != nil {
		return
	}
	id := p.ID
	r.auditRecord(ctx, service.AuditEvent{Actor: &actor, Action: service.AuditAIProvider, TargetKind: "ai_provider",
		TargetID: &id, TargetName: p.Name, Changes: changes, Summary: fmt.Sprintf(summary, p.Name)})
}

func providerChanges(in service.AIProviderInput) map[string]service.AuditChange {
	ch := map[string]service.AuditChange{
		"name": {To: in.Name}, "baseUrl": {To: in.BaseURL}, "dailyTokens": {To: in.DailyTokens},
	}
	if in.Key != nil {
		ch["key"] = service.AuditChange{To: "已更改"}
	}
	return ch
}

func (r *Resolver) auditLink(ctx context.Context, actor, link uuid.UUID, summary string, changes map[string]service.AuditChange) {
	r.auditRecord(ctx, service.AuditEvent{Actor: &actor, Action: service.AuditLinkAdmin, TargetKind: "link",
		TargetID: &link, TargetName: "外链 " + link.String()[:8], Changes: changes, Summary: summary})
}

func (r *Resolver) auditAISite(ctx context.Context, actor uuid.UUID, name, summary string, changes map[string]service.AuditChange) {
	r.auditRecord(ctx, service.AuditEvent{Actor: &actor, Action: service.AuditAISiteSettings, TargetKind: "site",
		TargetName: name, Changes: changes, Summary: summary})
}

func visionSummary(enabled bool, daily int) string {
	state := "关"
	if enabled {
		state = "开"
	}
	return fmt.Sprintf("图片识字设置:%s,每天最多 %d 张", state, daily)
}
