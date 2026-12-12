package graph

// 账号、权限、用量与管理记录(doc/52)的 resolver(schema.resolvers.go 里的生成桩只转调这里)。
// 一律只认登录用户(httpx.UserFrom):分享访客、助手运行凭证 FORBIDDEN;admin* 由 service.Admin 再校验是没停用的管理员。

import (
	"context"
	"errors"
	"sort"
	"strconv"
	"strings"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

var errNotYet = errors.New("not implemented yet")

func gqlCapability(st service.CapabilityState) *CapabilityState {
	return &CapabilityState{
		Key: Capability(strings.ToUpper(string(st.Key))), Label: st.Label,
		SiteEnabled: st.SiteEnabled, AccountAllowed: st.AccountAllowed, SelfEnabled: st.SelfEnabled,
		Effective: st.Effective, Reason: st.Reason,
	}
}

func gqlCapabilities(in []service.CapabilityState) []*CapabilityState {
	out := make([]*CapabilityState, 0, len(in))
	for _, st := range in {
		out = append(out, gqlCapability(st))
	}
	return out
}

func capabilityKey(k Capability) service.Capability {
	return service.Capability(strings.ToLower(string(k)))
}

func gqlMoney(m map[string]float64) []*AiMoney {
	out := make([]*AiMoney, 0, len(m))
	for c, x := range m {
		out = append(out, &AiMoney{Amount: x, Currency: c})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Currency < out[j].Currency })
	return out
}

func gqlPurposes(in []service.AIPurposeUsage) []*AiPurposeUsage {
	out := make([]*AiPurposeUsage, 0, len(in))
	for _, u := range in {
		out = append(out, &AiPurposeUsage{Purpose: strings.ToUpper(u.Purpose), Requests: int(u.Requests),
			InputTokens: u.Input, OutputTokens: u.Output, Cost: gqlMoney(u.Cost)})
	}
	return out
}

func gqlAccountUsage(v service.AccountUsageView) *AccountUsage {
	return &AccountUsage{
		QuotaBytes: v.QuotaBytes, UsedBytes: v.UsedBytes,
		FileCount: int(v.FileCount), FolderCount: int(v.FolderCount), TrashCount: int(v.TrashCount), TrashBytes: v.TrashBytes,
		ShareCount: int(v.ShareCount), LinkCount: int(v.LinkCount),
		AiDays: v.AIDays, AiRequests: int(v.AIRequests), AiInputTokens: v.AIInput, AiOutputTokens: v.AIOutput,
		AiCost: gqlMoney(v.AICost), AiTokensToday: v.AITokensToday, AiByPurpose: gqlPurposes(v.AIByPurpose),
	}
}

func gqlAdminUserView(v service.AdminUserView) *AdminUser {
	return &AdminUser{
		ID: v.ID.String(), Username: v.Username, IsAdmin: v.IsAdmin, Disabled: v.Disabled,
		QuotaBytes: v.QuotaBytes, UsedBytes: v.UsedBytes, AiTokensToday: v.AITokensToday, CreatedAt: v.CreatedAt,
		LastSeenAt: v.LastSeenAt, FileCount: int(v.FileCount), ActiveSessions: int(v.ActiveSessions),
	}
}

func gqlAudit(e service.AuditEntry) *AuditEntry {
	return &AuditEntry{
		ID: strconv.FormatInt(e.ID, 10), At: e.At, ActorID: idPtrStr(e.ActorID), ActorName: e.ActorName,
		Via: strings.ToUpper(e.Via), Action: AuditAction(e.Action), TargetKind: strings.ToUpper(e.TargetKind),
		TargetID: idPtrStr(e.TargetID), TargetName: e.TargetName, Changes: e.Changes, Summary: e.Summary, IP: e.IP,
	}
}

func gqlAuditPage(items []service.AuditEntry, next *string) *AuditPage {
	out := &AuditPage{Items: make([]*AuditEntry, 0, len(items)), NextCursor: next}
	for _, e := range items {
		out.Items = append(out.Items, gqlAudit(e))
	}
	return out
}

// ---- 本人 ----

func (r *Resolver) acctMyAccount(ctx context.Context) (*MyAccount, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	u, err := r.Auth.GetUser(ctx, ident.UserID)
	if err != nil {
		return nil, err
	}
	usage, err := r.Policy.MyUsage(ctx, ident.UserID, 30)
	if err != nil {
		return nil, err
	}
	caps, err := r.Policy.States(ctx, ident.UserID)
	if err != nil {
		return nil, err
	}
	return &MyAccount{Username: u.Username, IsAdmin: u.IsAdmin, CreatedAt: u.CreatedAt.Time,
		Usage: gqlAccountUsage(usage), Capabilities: gqlCapabilities(caps)}, nil
}

func (r *Resolver) acctMyAuditLog(ctx context.Context, cursor *string, limit *int) (*AuditPage, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	items, next, err := r.Audit.Mine(ctx, ident.UserID, cursor, deref(limit, 50))
	if err != nil {
		return nil, err
	}
	return gqlAuditPage(items, next), nil
}

func (r *Resolver) acctSetMyCapability(ctx context.Context, key Capability, enabled bool) (*CapabilityState, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	st, err := r.Policy.SetSelfCapability(ctx, ident.UserID, capabilityKey(key), enabled)
	if err != nil {
		return nil, err
	}
	return gqlCapability(st), nil
}

// ---- 管理员 ----

func (r *Resolver) acctSiteSettings(ctx context.Context) (*SiteSettings, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	s, err := r.Admin.SiteSettings(ctx, ident.UserID)
	if err != nil {
		return nil, err
	}
	return &SiteSettings{AutoRename: s.AutoRename, AiDescribe: s.AIDescribe}, nil
}

func (r *Resolver) acctSetSiteSettings(ctx context.Context, input SiteSettingsInput) (*SiteSettings, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	s, err := r.Admin.SetSiteSettings(ctx, ident.UserID, input.AutoRename, input.AiDescribe)
	if err != nil {
		return nil, err
	}
	return &SiteSettings{AutoRename: s.AutoRename, AiDescribe: s.AIDescribe}, nil
}

func (r *Resolver) acctUserList(ctx context.Context, filter *AdminUserFilter, cursor *string, limit *int) (*AdminUserPage, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	var f service.AdminUserFilter
	if filter != nil {
		f.Q = deref(filter.Q, "")
		if filter.Role != nil {
			f.Role = string(*filter.Role)
		}
		if filter.Status != nil {
			f.Status = string(*filter.Status)
		}
		if filter.Order != nil {
			f.Order = string(*filter.Order)
		}
	}
	items, total, next, err := r.Admin.UserList(ctx, ident.UserID, f, cursor, deref(limit, 50))
	if err != nil {
		return nil, err
	}
	out := &AdminUserPage{Items: make([]*AdminUser, 0, len(items)), Total: int(total), NextCursor: next}
	for _, v := range items {
		out.Items = append(out.Items, gqlAdminUserView(v))
	}
	return out, nil
}

func (r *Resolver) acctUserDetail(ctx context.Context, id string) (*AdminUserDetail, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	target, err := uuid.Parse(id)
	if err != nil {
		return nil, service.ErrNotFound
	}
	d, err := r.Admin.UserDetail(ctx, ident.UserID, target)
	if err != nil {
		return nil, err
	}
	out := &AdminUserDetail{
		User: gqlAdminUserView(d.User), Usage: gqlAccountUsage(d.Usage), Capabilities: gqlCapabilities(d.Capabilities),
		Sessions: make([]*Session, 0, len(d.Sessions)), RecentAudit: make([]*AuditEntry, 0, len(d.RecentAudit)),
		RevokeAdminBlocked: d.RevokeAdminBlocked,
	}
	for _, s := range d.Sessions {
		s.IP = service.MaskIP(s.IP) // 管理员看别人的设备:IP 打码(本人「设备」页照旧看完整的)
		out.Sessions = append(out.Sessions, gqlAuthSession(s))
	}
	for _, e := range d.RecentAudit {
		out.RecentAudit = append(out.RecentAudit, gqlAudit(e))
	}
	return out, nil
}

func (r *Resolver) acctUsage(ctx context.Context, days *int) (*SiteUsage, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	v, err := r.Admin.SiteUsage(ctx, ident.UserID, deref(days, 30))
	if err != nil {
		return nil, err
	}
	out := &SiteUsage{
		UserCount: int(v.UserCount), DisabledCount: int(v.DisabledCount), AdminCount: int(v.AdminCount),
		QuotaBytes: v.QuotaBytes, UsedBytes: v.UsedBytes, BlobBytes: v.BlobBytes,
		FileCount: int(v.FileCount), FolderCount: int(v.FolderCount),
		AiDays: v.AIDays, AiRequests: int(v.AIRequests), AiInputTokens: v.AIInput, AiOutputTokens: v.AIOutput,
		AiCost: gqlMoney(v.AICost), AiByPurpose: gqlPurposes(v.AIByPurpose),
		TopStorage: make([]*AdminUser, 0, len(v.TopStorage)), TopAi: make([]*UserAiUsage, 0, len(v.TopAI)),
	}
	for _, u := range v.TopStorage {
		out.TopStorage = append(out.TopStorage, gqlAdminUserView(u))
	}
	for _, u := range v.TopAI {
		out.TopAi = append(out.TopAi, &UserAiUsage{User: gqlAdminUserView(u.User), Requests: int(u.Requests),
			InputTokens: u.Input, OutputTokens: u.Output, Cost: gqlMoney(u.Cost)})
	}
	return out, nil
}

func (r *Resolver) acctAuditLog(ctx context.Context, filter *AuditFilter, cursor *string, limit *int) (*AuditPage, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	var f service.AuditFilter
	if filter != nil {
		if f.ActorID, err = optUUID(filter.ActorID); err != nil {
			return nil, err
		}
		if f.TargetID, err = optUUID(filter.TargetID); err != nil {
			return nil, err
		}
		for _, a := range filter.Actions {
			f.Actions = append(f.Actions, string(a))
		}
		f.After, f.Before, f.Q = filter.After, filter.Before, deref(filter.Q, "")
	}
	items, next, err := r.Admin.AuditLog(ctx, ident.UserID, f, cursor, deref(limit, 50))
	if err != nil {
		return nil, err
	}
	return gqlAuditPage(items, next), nil
}

func optUUID(s *string) (*uuid.UUID, error) {
	if s == nil || *s == "" {
		return nil, nil
	}
	id, err := uuid.Parse(*s)
	if err != nil {
		return nil, &service.Error{Code: "INVALID_INPUT", Message: "非法 ID"}
	}
	return &id, nil
}

func (r *Resolver) acctSetAdmin(ctx context.Context, userID string, admin bool) (*AdminUser, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	target, err := uuid.Parse(userID)
	if err != nil {
		return nil, service.ErrNotFound
	}
	v, err := r.Admin.SetAdmin(ctx, ident.UserID, target, admin)
	if err != nil {
		return nil, err
	}
	return gqlAdminUserView(v), nil
}

func (r *Resolver) acctSetCapability(ctx context.Context, userID string, key Capability, allowed bool) (*CapabilityState, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return nil, err
	}
	target, err := uuid.Parse(userID)
	if err != nil {
		return nil, service.ErrNotFound
	}
	st, err := r.Admin.SetCapability(ctx, ident.UserID, target, capabilityKey(key), allowed)
	if err != nil {
		return nil, err
	}
	return gqlCapability(st), nil
}

// acctRevokeSession 吊销一个账号的一台登录设备;管理员自己当前这台不行(走退出登录)
func (r *Resolver) acctRevokeSession(ctx context.Context, userID, familyID string) (bool, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return false, err
	}
	if err := r.Admin.Require(ctx, ident.UserID); err != nil {
		return false, err
	}
	target, err := uuid.Parse(userID)
	if err != nil {
		return false, service.ErrNotFound
	}
	fam, err := uuid.Parse(familyID)
	if err != nil {
		return false, service.ErrNotFound
	}
	current := uuid.Nil
	if target == ident.UserID {
		current = ident.FamilyID
	}
	if err := r.Auth.RevokeSession(ctx, target, current, fam); err != nil {
		return false, err
	}
	if err := r.Audit.Record(ctx, service.AuditEvent{Actor: &ident.UserID, Action: service.AuditSessionRevoke, TargetID: &target,
		Changes: map[string]service.AuditChange{"session": {From: "在线", To: "已吊销"}},
		Summary: "吊销了这个账号的一台登录设备"}); err != nil {
		return false, err
	}
	return true, nil
}

// acctRevokeAllSessions 吊销全部登录设备;管理员对自己用时保留当前这台
func (r *Resolver) acctRevokeAllSessions(ctx context.Context, userID string) (int, error) {
	ident, err := httpx.UserFrom(ctx)
	if err != nil {
		return 0, err
	}
	if err := r.Admin.Require(ctx, ident.UserID); err != nil {
		return 0, err
	}
	target, err := uuid.Parse(userID)
	if err != nil {
		return 0, service.ErrNotFound
	}
	if _, err := r.Auth.GetUser(ctx, target); err != nil {
		return 0, service.ErrNotFound
	}
	keep := uuid.Nil
	if target == ident.UserID {
		keep = ident.FamilyID
	}
	n, err := r.Auth.RevokeUserSessions(ctx, target, keep)
	if err != nil {
		return n, err
	}
	if n > 0 {
		if err := r.Audit.Record(ctx, service.AuditEvent{Actor: &ident.UserID, Action: service.AuditSessionRevokeAll, TargetID: &target,
			Changes: map[string]service.AuditChange{"sessions": {From: n, To: 0}},
			Summary: "吊销了这个账号的全部登录设备(" + strconv.Itoa(n) + " 台)"}); err != nil {
			return n, err
		}
	}
	return n, nil
}

// adminUserOut 原有的管理接口(建号、配额、停用)返回的账号也带上新加的统计;取不到就只给原来那些
func (r *Resolver) adminUserOut(ctx context.Context, u store.User) *AdminUser {
	if vs, err := r.Admin.UserViews(ctx, []uuid.UUID{u.ID}); err == nil && len(vs) == 1 {
		return gqlAdminUserView(vs[0])
	}
	return gqlAdminUser(u)
}
