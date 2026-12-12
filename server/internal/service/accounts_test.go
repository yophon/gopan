package service_test

// 账号、权限、用量与管理记录(doc/52)的集成测试:能力三道开关与原因;授予 / 撤销管理员防锁死(含并发互撤、互停);
// 管理记录(谁、对谁、什么时候、改了什么,密码不留值,IP 打码,筛选与翻页,本人只看自己的);用户筛选与详情;
// 用量(管理员只看站点服务的 AI 用量);自动改名策略(关着只是不改名、排队的也拦、试运行与记录说明原因、
// 不补改);自动整理写描述只填空白;无人值守的助手改名要策略生效。

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

type acctFixture struct {
	pool   *pgxpool.Pool
	admin  *service.Admin
	policy *service.Policy
	audit  *service.Audit
	auth   *service.Auth
}

func newAcctFixture(t *testing.T) *acctFixture {
	t.Helper()
	pool := setup(t)
	return &acctFixture{
		pool: pool, admin: service.NewAdmin(store.New(pool), 1<<30).SetPool(pool),
		policy: service.NewPolicy(pool), audit: service.NewAudit(pool), auth: newAuth(pool),
	}
}

func (f *acctFixture) user(t *testing.T, name string, admin bool) uuid.UUID {
	t.Helper()
	b := uuid.New() // 每个账号一个来源 IP:注册按 IP 限流
	r, err := f.auth.Register(t.Context(), name, "password123", fmt.Sprintf("10.%d.%d.%d", b[0], b[1], b[2]))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(t.Context(), `UPDATE users SET is_admin = $2 WHERE id = $1`, r.User.ID, admin); err != nil {
		t.Fatal(err)
	}
	return r.User.ID
}

func (f *acctFixture) site(t *testing.T, autoRename, aiDescribe bool) {
	t.Helper()
	if _, err := f.pool.Exec(t.Context(), `INSERT INTO instance_state (key, value) VALUES ('site.policy', jsonb_build_object('auto_rename', $1::bool, 'ai_describe', $2::bool))
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, autoRename, aiDescribe); err != nil {
		t.Fatal(err)
	}
}

func webCtx(t *testing.T) context.Context {
	return service.WithClientMeta(t.Context(), service.ClientMeta{IP: "203.0.113.45", UA: "test"})
}

func TestCapabilityStates(t *testing.T) {
	f := newAcctFixture(t)
	ctx := webCtx(t)
	admin := f.user(t, "cap_admin", true)
	u := f.user(t, "cap_user", false)

	st, err := f.policy.State(ctx, u, service.CapAutoRename)
	if err != nil || st.Effective || st.SiteEnabled || !st.AccountAllowed || st.SelfEnabled == nil || *st.SelfEnabled || !strings.Contains(st.Reason, "站点没开") {
		t.Fatalf("默认:站点关 %+v %v", st, err)
	}
	if st, _ := f.policy.State(ctx, u, service.CapAIDescribe); !st.Effective || st.SelfEnabled != nil {
		t.Fatalf("AI 描述默认生效、不用本人打开:%+v", st)
	}
	if _, err := f.admin.SetSiteSettings(ctx, u, ptr(true), nil); errCode(err) != "FORBIDDEN" {
		t.Fatalf("普通用户改站点设置:%v", err)
	}
	if s, err := f.admin.SetSiteSettings(ctx, admin, ptr(true), nil); err != nil || !s.AutoRename || !s.AIDescribe {
		t.Fatalf("开站点自动改名:%+v %v", s, err)
	}
	if st, _ := f.policy.State(ctx, u, service.CapAutoRename); st.Effective || !strings.Contains(st.Reason, "本人没打开") {
		t.Fatalf("本人没开:%+v", st)
	}
	if _, err := f.policy.SetSelfCapability(ctx, u, service.CapAIDescribe, true); errCode(err) != "INVALID_INPUT" {
		t.Fatalf("AI 描述没有本人开关:%v", err)
	}
	if st, err := f.policy.SetSelfCapability(ctx, u, service.CapAutoRename, true); err != nil || !st.Effective {
		t.Fatalf("本人打开:%+v %v", st, err)
	}
	if _, err := f.admin.SetCapability(ctx, u, u, service.CapAutoRename, false); errCode(err) != "FORBIDDEN" {
		t.Fatalf("普通用户改能力:%v", err)
	}
	if st, err := f.admin.SetCapability(ctx, admin, u, service.CapAutoRename, false); err != nil || st.Effective || !strings.Contains(st.Reason, "管理员没允许") {
		t.Fatalf("管理员不允许:%+v %v", st, err)
	}
	if err := f.policy.Check(ctx, u, service.CapAutoRename); errCode(err) != "CAPABILITY_OFF" {
		t.Fatalf("Check:%v", err)
	}
	if _, err := f.admin.SetCapability(ctx, admin, u, service.CapAutoRename, true); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetDisabled(ctx, admin, u, true); err != nil {
		t.Fatal(err)
	}
	if st, _ := f.policy.State(ctx, u, service.CapAutoRename); st.Effective || st.Reason != "账号已停用" {
		t.Fatalf("停用的账号:%+v", st)
	}
}

func TestAdminRolesNoLockout(t *testing.T) {
	f := newAcctFixture(t)
	ctx := webCtx(t)
	a := f.user(t, "role_a", true)
	b := f.user(t, "role_b", true)
	c := f.user(t, "role_c", false)

	if _, err := f.admin.SetAdmin(ctx, c, a, false); errCode(err) != "FORBIDDEN" {
		t.Fatalf("普通用户撤管理员:%v", err)
	}
	if _, err := f.admin.SetAdmin(ctx, a, a, false); errCode(err) != "CANNOT_REVOKE_SELF" {
		t.Fatalf("撤自己:%v", err)
	}
	if v, err := f.admin.SetAdmin(ctx, a, c, true); err != nil || !v.IsAdmin {
		t.Fatalf("授予:%+v %v", v, err)
	}
	if v, err := f.admin.SetAdmin(ctx, a, c, false); err != nil || v.IsAdmin {
		t.Fatalf("撤销:%+v %v", v, err)
	}
	if _, err := f.admin.SetDisabled(ctx, a, c, true); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetAdmin(ctx, a, c, true); errCode(err) != "USER_DISABLED" {
		t.Fatalf("停用的不能授予:%v", err)
	}
	if _, err := f.admin.SetAdmin(ctx, a, uuid.New(), true); errCode(err) != "NOT_FOUND" {
		t.Fatalf("不存在:%v", err)
	}
	d, err := f.admin.UserDetail(ctx, a, a)
	if err != nil || d.RevokeAdminBlocked == nil || !strings.Contains(*d.RevokeAdminBlocked, "自己") {
		t.Fatalf("详情里说明不能撤自己:%+v %v", d, err)
	}
	if d, _ := f.admin.UserDetail(ctx, a, b); d.RevokeAdminBlocked != nil {
		t.Fatalf("另一个管理员能撤:%v", *d.RevokeAdminBlocked)
	}

	// 两个管理员同时互相撤销 / 互相停用:不管谁先,站点上总留着至少一个没停用的管理员
	active := func() int {
		var n int
		if err := f.pool.QueryRow(t.Context(), `SELECT count(*) FROM users WHERE is_admin AND disabled_at IS NULL`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for round := range 6 {
		x := f.user(t, "race_x"+string(rune('a'+round)), true)
		y := f.user(t, "race_y"+string(rune('a'+round)), true)
		// 把 a、b 撤掉,只剩 x、y 两个管理员
		for _, id := range []uuid.UUID{a, b} {
			if _, err := f.pool.Exec(t.Context(), `UPDATE users SET is_admin = false WHERE id = $1`, id); err != nil {
				t.Fatal(err)
			}
		}
		var wg sync.WaitGroup
		wg.Add(2)
		go func() {
			defer wg.Done()
			if round%2 == 0 {
				_, _ = f.admin.SetAdmin(ctx, x, y, false)
			} else {
				_, _ = f.admin.SetDisabled(ctx, x, y, true)
			}
		}()
		go func() {
			defer wg.Done()
			if round%2 == 0 {
				_, _ = f.admin.SetAdmin(ctx, y, x, false)
			} else {
				_, _ = f.admin.SetDisabled(ctx, y, x, true)
			}
		}()
		wg.Wait()
		if n := active(); n != 1 {
			t.Fatalf("第 %d 轮互相%s后还剩 %d 个可用的管理员,应为 1", round, map[bool]string{true: "撤销", false: "停用"}[round%2 == 0], n)
		}
		if _, err := f.pool.Exec(t.Context(), `UPDATE users SET is_admin = false WHERE id = ANY($1)`, []uuid.UUID{x, y}); err != nil {
			t.Fatal(err)
		}
		if _, err := f.pool.Exec(t.Context(), `UPDATE users SET is_admin = true WHERE id = $1`, a); err != nil {
			t.Fatal(err)
		}
	}
}

func TestAccountAudit(t *testing.T) {
	f := newAcctFixture(t)
	ctx := webCtx(t)
	admin := f.user(t, "audit_admin", true)
	u := f.user(t, "audit_user", false)
	other := f.user(t, "audit_other", false)

	created, err := f.admin.CreateUser(ctx, admin, "audit_new", "password123", ptr[int64](1<<20))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetQuota(ctx, admin, u, 2<<30); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetQuota(ctx, admin, u, 2<<30); err != nil { // 没变化不记
		t.Fatal(err)
	}
	plain, err := f.admin.ResetPassword(ctx, admin, u)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetDisabled(ctx, admin, u, true); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetDisabled(ctx, admin, u, false); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetAdmin(ctx, admin, u, true); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetCapability(ctx, admin, other, service.CapAIDescribe, false); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetSiteSettings(ctx, admin, ptr(true), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := f.policy.SetSelfCapability(service.WithClientMeta(t.Context(), service.ClientMeta{IP: "2001:db8:1:2::9"}), u, service.CapAutoRename, true); err != nil {
		t.Fatal(err)
	}

	all, _, err := f.admin.AuditLog(ctx, admin, service.AuditFilter{}, nil, 200)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, e := range all {
		got = append(got, e.Action)
		if strings.Contains(e.Changes, plain) || strings.Contains(e.Summary, plain) || strings.Contains(e.Changes, "password123") {
			t.Fatalf("记录里有密码:%+v", e)
		}
	}
	want := []string{"SELF_CAPABILITY", "SITE_SETTINGS", "CAPABILITY_SET", "ADMIN_GRANT", "USER_ENABLE", "USER_DISABLE",
		"USER_PASSWORD_RESET", "USER_QUOTA", "USER_CREATE"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("记录:%v\n应为:%v", got, want)
	}
	quota := all[7]
	var ch map[string]map[string]any
	if err := json.Unmarshal([]byte(quota.Changes), &ch); err != nil || ch["quotaBytes"]["to"] != float64(2<<30) {
		t.Fatalf("配额的变化:%s %v", quota.Changes, err)
	}
	if quota.ActorName != "audit_admin" || quota.TargetName != "audit_user" || quota.Via != "web" || quota.IP != "203.0.113.x" ||
		quota.ActorID == nil || *quota.ActorID != admin || quota.TargetID == nil || *quota.TargetID != u {
		t.Fatalf("谁对谁:%+v", quota)
	}
	if !strings.Contains(all[6].Changes, "已更改") || all[6].Summary == "" {
		t.Fatalf("重置密码只写已更改:%+v", all[6])
	}
	if all[0].IP != "2001:db8:1::x" {
		t.Fatalf("IPv6 打码:%q", all[0].IP)
	}
	if all[8].TargetID == nil || *all[8].TargetID != created.ID {
		t.Fatalf("建号的目标:%+v", all[8])
	}

	// 筛选与翻页
	page, next, err := f.admin.AuditLog(ctx, admin, service.AuditFilter{TargetID: &u}, nil, 3)
	if err != nil || len(page) != 3 || next == nil {
		t.Fatalf("按目标第一页:%d %v %v", len(page), next, err)
	}
	rest, next2, err := f.admin.AuditLog(ctx, admin, service.AuditFilter{TargetID: &u}, next, 3)
	if err != nil || len(rest) != 3 || next2 == nil || rest[0].ID >= page[2].ID {
		t.Fatalf("第二页:%d %v", len(rest), err)
	}
	if l, _, _ := f.admin.AuditLog(ctx, admin, service.AuditFilter{Actions: []string{"ADMIN_GRANT", "USER_QUOTA"}}, nil, 50); len(l) != 2 {
		t.Fatalf("按动作:%d", len(l))
	}
	if l, _, _ := f.admin.AuditLog(ctx, admin, service.AuditFilter{ActorID: &u}, nil, 50); len(l) != 1 || l[0].Action != "SELF_CAPABILITY" {
		t.Fatalf("按操作者:%+v", l)
	}
	if l, _, _ := f.admin.AuditLog(ctx, admin, service.AuditFilter{Q: "audit_oth"}, nil, 50); len(l) != 1 {
		t.Fatalf("按名字:%d", len(l))
	}
	future := time.Now().Add(time.Hour)
	if l, _, _ := f.admin.AuditLog(ctx, admin, service.AuditFilter{After: &future}, nil, 50); len(l) != 0 {
		t.Fatalf("时间范围:%d", len(l))
	}
	if _, _, err := f.admin.AuditLog(ctx, admin, service.AuditFilter{Actions: []string{"DROP"}}, nil, 50); errCode(err) != "INVALID_INPUT" {
		t.Fatalf("不认识的动作:%v", err)
	}
	if _, _, err := f.admin.AuditLog(ctx, other, service.AuditFilter{}, nil, 50); errCode(err) != "FORBIDDEN" {
		t.Fatalf("普通用户看管理记录:%v", err)
	}
}

func TestMyAuditOnlyMine(t *testing.T) {
	f := newAcctFixture(t)
	ctx := webCtx(t)
	admin := f.user(t, "mine_admin", true)
	u := f.user(t, "mine_user", false)
	other := f.user(t, "mine_other", false)
	if _, err := f.admin.SetQuota(ctx, admin, u, 5<<30); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.SetQuota(ctx, admin, other, 5<<30); err != nil {
		t.Fatal(err)
	}
	if _, err := f.policy.SetSelfCapability(ctx, u, service.CapAutoRename, true); err != nil {
		t.Fatal(err)
	}
	items, _, err := f.audit.Mine(ctx, u, nil, 50)
	if err != nil || len(items) != 2 {
		t.Fatalf("自己的:%d %v", len(items), err)
	}
	for _, e := range items {
		if e.TargetID == nil || *e.TargetID != u {
			t.Fatalf("混进了别人的:%+v", e)
		}
		if e.Action == "USER_QUOTA" && e.IP != "" {
			t.Fatalf("管理员的 IP 不给本人看:%q", e.IP)
		}
		if e.Action == "SELF_CAPABILITY" && e.IP == "" {
			t.Fatal("自己的 IP 留着(打码的)")
		}
	}
}

func TestAdminUserListDetailUsage(t *testing.T) {
	f := newAcctFixture(t)
	ctx := webCtx(t)
	admin := f.user(t, "list_admin", true)
	alice := f.user(t, "list_alice", false)
	bob := f.user(t, "list_bob", false)
	if _, err := f.admin.SetDisabled(ctx, admin, bob, true); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := f.admin.UserList(ctx, alice, service.AdminUserFilter{}, nil, 50); errCode(err) != "FORBIDDEN" {
		t.Fatalf("普通用户:%v", err)
	}
	names := func(f2 service.AdminUserFilter) []string {
		t.Helper()
		items, total, _, err := f.admin.UserList(ctx, admin, f2, nil, 50)
		if err != nil {
			t.Fatal(err)
		}
		if int(total) != len(items) {
			t.Fatalf("total %d 与条数 %d", total, len(items))
		}
		var out []string
		for _, v := range items {
			out = append(out, v.Username)
		}
		return out
	}
	if got := names(service.AdminUserFilter{Order: "USERNAME"}); strings.Join(got, ",") != "list_admin,list_alice,list_bob" {
		t.Fatalf("按名字:%v", got)
	}
	if got := names(service.AdminUserFilter{Q: "ALI"}); strings.Join(got, ",") != "list_alice" {
		t.Fatalf("搜名字:%v", got)
	}
	if got := names(service.AdminUserFilter{Q: "%"}); len(got) != 0 {
		t.Fatalf("百分号按字面:%v", got)
	}
	if got := names(service.AdminUserFilter{Role: "ADMIN"}); strings.Join(got, ",") != "list_admin" {
		t.Fatalf("管理员:%v", got)
	}
	if got := names(service.AdminUserFilter{Status: "DISABLED"}); strings.Join(got, ",") != "list_bob" {
		t.Fatalf("停用:%v", got)
	}
	for _, o := range []string{"CREATED", "USED", "LAST_SEEN", "AI_TOKENS"} {
		if got := names(service.AdminUserFilter{Order: o}); len(got) != 3 {
			t.Fatalf("排序 %s:%v", o, got)
		}
	}
	if _, _, _, err := f.admin.UserList(ctx, admin, service.AdminUserFilter{Order: "x"}, nil, 50); errCode(err) != "INVALID_INPUT" {
		t.Fatalf("坏排序:%v", err)
	}
	p1, total, next, err := f.admin.UserList(ctx, admin, service.AdminUserFilter{Order: "USERNAME"}, nil, 2)
	if err != nil || len(p1) != 2 || total != 3 || next == nil {
		t.Fatalf("翻页第一页:%d %d %v", len(p1), total, err)
	}
	p2, _, next2, err := f.admin.UserList(ctx, admin, service.AdminUserFilter{Order: "USERNAME"}, next, 2)
	if err != nil || len(p2) != 1 || p2[0].Username != "list_bob" || next2 != nil {
		t.Fatalf("第二页:%+v %v", p2, err)
	}

	// 用量:文件、文件夹、回收站、分享;AI 管理员只看站点服务的,本人看全部
	nodes := service.NewNodes(f.pool)
	dir, err := nodes.CreateFolder(ctx, alice, nil, "资料")
	if err != nil {
		t.Fatal(err)
	}
	seedSized(t, f.pool, alice, &dir.ID, "a.pdf", "application/pdf", 100)
	gone := seedSized(t, f.pool, alice, nil, "b.pdf", "application/pdf", 40)
	if err := nodes.Delete(ctx, alice, []uuid.UUID{gone}); err != nil {
		t.Fatal(err)
	}
	siteP, ownP := uuid.New(), uuid.New()
	if _, err := f.pool.Exec(t.Context(), `INSERT INTO ai_providers (id, owner_id, name, kind, base_url) VALUES ($1, NULL, 'site', 'openai', 'http://x'), ($2, $3, 'mine', 'openai', 'http://y')`,
		siteP, ownP, alice); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(t.Context(), `INSERT INTO ai_usage (user_id, provider_id, day, model, purpose, requests, input_tokens, output_tokens, cost, currency)
		VALUES ($1, $2, current_date, 'm', 'chat', 3, 100, 50, 0.5, 'USD'), ($1, $2, current_date, 'm', 'describe', 1, 10, 5, 0.1, 'USD'),
		       ($1, $3, current_date, 'm', 'chat', 7, 1000, 500, 9, 'USD')`, alice, siteP, ownP); err != nil {
		t.Fatal(err)
	}
	d, err := f.admin.UserDetail(ctx, admin, alice)
	if err != nil {
		t.Fatal(err)
	}
	u := d.Usage
	if u.FileCount != 1 || u.FolderCount != 1 || u.TrashCount != 1 || u.TrashBytes != 40 || u.AIRequests != 4 || u.AIInput != 110 ||
		len(u.AIByPurpose) != 2 || u.AITokensToday != 165 || u.AICost["USD"] < 0.59 || u.AICost["USD"] > 0.61 {
		t.Fatalf("管理员看到的用量(只含站点服务):%+v", u)
	}
	if d.User.FileCount != 1 || d.User.AITokensToday != 150 || len(d.Capabilities) != 2 || len(d.Sessions) != 1 || d.RevokeAdminBlocked != nil {
		t.Fatalf("详情:%+v", d)
	}
	mine, err := f.policy.MyUsage(ctx, alice, 30)
	if err != nil || mine.AIRequests != 11 || mine.AIInput != 1110 {
		t.Fatalf("本人看全部:%+v %v", mine, err)
	}
	su, err := f.admin.SiteUsage(ctx, admin, 7)
	if err != nil || su.UserCount != 3 || su.DisabledCount != 1 || su.AdminCount != 1 || su.AIRequests != 4 || len(su.TopAI) != 1 ||
		su.TopAI[0].User.ID != alice || len(su.TopStorage) != 3 || su.FileCount != 1 {
		t.Fatalf("站点用量:%+v %v", su, err)
	}
	if _, err := f.admin.SiteUsage(ctx, alice, 7); errCode(err) != "FORBIDDEN" {
		t.Fatalf("普通用户看站点用量:%v", err)
	}
}

func TestAdminRevokeSessions(t *testing.T) {
	f := newAcctFixture(t)
	ctx := webCtx(t)
	u := f.user(t, "sess_user", false)
	for range 2 {
		if _, err := f.auth.Login(ctx, "sess_user", "password123", "10.0.0.9"); err != nil {
			t.Fatal(err)
		}
	}
	list, err := f.auth.ListSessions(ctx, u, uuid.Nil)
	if err != nil || len(list) != 3 {
		t.Fatalf("三台:%d %v", len(list), err)
	}
	if err := f.auth.RevokeSession(ctx, u, uuid.Nil, list[0].FamilyID); err != nil {
		t.Fatal(err)
	}
	n, err := f.auth.RevokeUserSessions(ctx, u, list[1].FamilyID)
	if err != nil || n != 1 {
		t.Fatalf("留一台、吊销其余:%d %v", n, err)
	}
	after, _ := f.auth.ListSessions(ctx, u, uuid.Nil)
	active := 0
	for _, s := range after {
		if s.Active {
			active++
			if s.FamilyID != list[1].FamilyID {
				t.Fatal("留下的不是指定那台")
			}
		}
	}
	if active != 1 {
		t.Fatalf("还在线的:%d", active)
	}
	if n, err := f.auth.RevokeUserSessions(ctx, u, uuid.Nil); err != nil || n != 1 {
		t.Fatalf("全部吊销:%d %v", n, err)
	}
}

// ---- 自动改名策略 ----

func TestAutoRuleRenamePolicy(t *testing.T) {
	f := newAutoFixture(t)
	ctx := t.Context()
	inbox := f.mkdir(t, nil, "收件箱")
	archive := f.mkdir(t, nil, "归档")
	r := f.create(t, service.AutoRuleInput{Name: "改名加归档", FolderID: inbox.ID, RenameTemplate: "已整理-{name}", ArchiveFolderID: &archive.ID})
	plain := f.create(t, service.AutoRuleInput{Name: "只归档", FolderID: archive.ID, ArchiveFolderID: &inbox.ID})
	f.enable(t, r.ID)

	// 站点关着:规则照存照开,只是不改名;归档照做;记录和试运行都说原因
	f.renamePolicy(t, false, true)
	got, err := f.rules.List(ctx, f.owner)
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range got {
		switch x.ID {
		case r.ID:
			if x.RenameBlocked == nil || !strings.Contains(*x.RenameBlocked, "站点没开") || !x.Enabled {
				t.Fatalf("规则上说明自动改名没生效:%+v", x)
			}
		case plain.ID:
			if x.RenameBlocked != nil {
				t.Fatal("没有模板的规则不提示")
			}
		}
	}
	a := f.put(t, f.web, f.owner, inbox.ID, "甲.pdf", "application/pdf")
	pv, err := f.rules.Preview(ctx, f.owner, a.ID, &r.ID, nil)
	if err != nil || !strings.Contains(pv.RenameNote, "站点没开") || !strings.HasSuffix(pv.ToPath, "/归档/甲.pdf") {
		t.Fatalf("试运行:%+v %v", pv, err)
	}
	f.tick(t)
	f.at(t, a.ID, archive.ID, "甲.pdf")
	if run := f.runOf(t, r.ID, a.ID); run.Status != "done" || !strings.Contains(run.RenameNote, "站点没开") || run.FinalName != "甲.pdf" {
		t.Fatalf("执行记录:%+v", run)
	}

	// 都开着:改名
	f.renamePolicy(t, true, true)
	b := f.put(t, f.web, f.owner, inbox.ID, "乙.pdf", "application/pdf")
	f.tick(t)
	f.at(t, b.ID, archive.ID, "已整理-乙.pdf")
	if run := f.runOf(t, r.ID, b.ID); run.RenameNote != "" {
		t.Fatalf("改了名就没有说明:%+v", run)
	}
	// 不补改:之前没改名的那个还是原名
	f.at(t, a.ID, archive.ID, "甲.pdf")

	// 开着时认领、排着队的,本人关掉之后再执行:拦下
	c := f.put(t, f.web, f.owner, inbox.ID, "丙.pdf", "application/pdf")
	if _, err := f.pool.Exec(ctx, `INSERT INTO auto_rule_runs (id, rule_id, owner_id, node_id, activity_id, actor_kind, original_name)
		SELECT $1, $2, $3, $4, (SELECT max(id) FROM activities WHERE node_id = $4), 'web', '丙.pdf'`,
		uuid.Must(uuid.NewV7()), r.ID, f.owner, c.ID); err != nil {
		t.Fatal(err)
	}
	f.renamePolicy(t, true, false)
	f.tick(t)
	f.at(t, c.ID, archive.ID, "丙.pdf")
	if run := f.runOf(t, r.ID, c.ID); !strings.Contains(run.RenameNote, "本人没打开") {
		t.Fatalf("排队的也拦:%+v", run)
	}

	// 手动改名、上传撞名避让不受影响
	if _, err := f.nodes.Rename(f.web, f.owner, c.ID, "手动改的.pdf"); err != nil {
		t.Fatalf("手动改名:%v", err)
	}
	dup := f.put(t, f.web, f.owner, archive.ID, "手动改的.pdf", "application/pdf")
	if n := f.node(t, dup.ID); n.Name == "手动改的.pdf" {
		t.Fatal("上传撞名照样避让")
	}
}

// fakeDescriber 记下调用;已有描述就 skipped(真实现由 NodeDescriptions 提供,见 node_descriptions_test.go)
type fakeDescriber struct {
	mu    sync.Mutex
	calls []uuid.UUID
}

func (d *fakeDescriber) FillBlank(ctx context.Context, owner, node, provider uuid.UUID, model string) (string, string, error) {
	d.mu.Lock()
	d.calls = append(d.calls, node)
	d.mu.Unlock()
	return "done", "", nil
}

func TestAutoRuleDescribeOption(t *testing.T) {
	f := newAutoFixture(t)
	ctx := t.Context()
	desc := &fakeDescriber{}
	f.rules.SetDescriber(desc)
	inbox := f.mkdir(t, nil, "收件箱")
	prov := uuid.New()
	if _, err := f.pool.Exec(ctx, `INSERT INTO ai_providers (id, owner_id, name, kind, base_url) VALUES ($1, $2, 'mine', 'openai', 'http://127.0.0.1:9')`, prov, f.owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO ai_models (provider_id, model, enabled) VALUES ($1, 'm1', true)`, prov); err != nil {
		t.Fatal(err)
	}
	r, err := f.rules.Create(ctx, f.owner, service.AutoRuleInput{Name: "只写描述", FolderID: inbox.ID,
		Describe: &service.AutoRuleDescribe{ProviderID: &prov, Model: "m1"}})
	if err != nil {
		t.Fatalf("只写描述也算一样动作:%v", err)
	}
	if r.Describe == nil || r.Describe.Model != "m1" {
		t.Fatalf("规则上的描述设置:%+v", r.Describe)
	}
	f.enable(t, r.ID)
	mine := f.put(t, f.web, f.owner, inbox.ID, "自己传的.pdf", "application/pdf")
	guest := f.put(t, f.actor(t, service.ActorShare), f.owner, inbox.ID, "访客传的.pdf", "application/pdf")
	f.tick(t)
	wait := func(node uuid.UUID) service.AutoRuleRun {
		t.Helper()
		for range 100 {
			if run := f.runOf(t, r.ID, node); run.DescribeStatus != nil {
				return run
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatal("描述那一步一直没记")
		return service.AutoRuleRun{}
	}
	if run := wait(mine.ID); *run.DescribeStatus != "done" {
		t.Fatalf("自己传的写描述:%+v", run)
	}
	if run := wait(guest.ID); *run.DescribeStatus != "skipped" || !strings.Contains(run.DescribeNote, "访客") {
		t.Fatalf("访客传的不写:%+v", run)
	}
	desc.mu.Lock()
	calls := len(desc.calls)
	desc.mu.Unlock()
	if calls != 1 {
		t.Fatalf("只调一次:%d", calls)
	}
	// AI 描述被管理员关掉:试运行说原因
	if _, err := f.pool.Exec(ctx, `INSERT INTO user_capabilities (user_id, capability, admin_allowed) VALUES ($1, 'ai_describe', false)`, f.owner); err != nil {
		t.Fatal(err)
	}
	pv, err := f.rules.Preview(ctx, f.owner, mine.ID, &r.ID, nil)
	if err != nil || pv.Describe || !strings.Contains(pv.DescribeNote, "管理员没允许") {
		t.Fatalf("试运行:%+v %v", pv, err)
	}
}

func TestAssistantUnattendedRename(t *testing.T) {
	f := newAutoFixture(t)
	ctx := t.Context()
	interactive, scheduled := uuid.New(), uuid.New()
	sched := uuid.New()
	if _, err := f.pool.Exec(ctx, `INSERT INTO ai_schedules (id, user_id, title, prompt, model, rule, tz)
		VALUES ($1, $2, 't', 'p', 'm', '{"kind":"daily","time":"08:00"}', 'UTC')`, sched, f.owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO ai_conversations (id, user_id, title, runner) VALUES ($1, $3, 'a', 'server'), ($2, $3, 'b', 'server')`,
		interactive, scheduled, f.owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE ai_conversations SET schedule_id = $2 WHERE id = $1`, scheduled, sched); err != nil {
		t.Fatal(err)
	}
	f.renamePolicy(t, false, false)
	if err := f.nodes.CheckAssistantRename(ctx, f.owner, interactive); err != nil {
		t.Fatalf("和助手聊天时让它改名:%v", err)
	}
	if err := f.nodes.CheckAssistantRename(ctx, f.owner, scheduled); errCode(err) != "CAPABILITY_OFF" {
		t.Fatalf("定时任务里的助手改名:%v", err)
	}
	f.renamePolicy(t, true, true)
	if err := f.nodes.CheckAssistantRename(ctx, f.owner, scheduled); err != nil {
		t.Fatalf("自动改名生效后:%v", err)
	}
}
