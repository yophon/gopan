package httpx_test

// 账号、权限、用量与管理记录(doc/52)经 GraphQL:普通用户、分享访客、助手运行凭证碰不到 admin*;
// 错误码原样给到客户端(LAST_ADMIN / CANNOT_REVOKE_SELF / USER_DISABLED / CANNOT_REVOKE_CURRENT / CAPABILITY_OFF);
// 本人看自己的用量、能力、记录;改密码、吊销设备、站点设置都留下记录,密码不留值。

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/config"
	"github.com/yophon/gopan/server/internal/graph"
	"github.com/yophon/gopan/server/internal/httpx"
	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

func errCodeOf(r gqlResp) string {
	if len(r.Errors) == 0 {
		return ""
	}
	c, _ := r.Errors[0].Extensions["code"].(string)
	return c
}

func TestAccountGraphQL(t *testing.T) {
	pool := setupPool(t)
	ctx := t.Context()
	q := store.New(pool)
	auth := newTestAuth(pool)
	nodes := service.NewNodes(pool)
	shares := service.NewShares(q, auth)
	es := graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{
		Cfg: &config.Config{TrashTTL: 30 * 24 * time.Hour, RefreshTTL: time.Hour}, Auth: auth, Nodes: nodes, Shares: shares,
		Admin: service.NewAdmin(q, 1<<30).SetPool(pool), Policy: service.NewPolicy(pool), Audit: service.NewAudit(pool),
		AI: service.NewAI(pool, service.NewAdmin(q, 1<<30), []byte("test-secret-0123456789abcdef0123")),
	}})
	h := httpx.WithAuth(httpx.NewGraphQLHandler(es, false), auth, nil)

	n := 0
	register := func(name string, admin bool) (uuid.UUID, string) {
		t.Helper()
		n++
		res, err := auth.Register(ctx, name, "password123", fmt.Sprintf("10.9.%d.1", n))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `UPDATE users SET is_admin = $2 WHERE id = $1`, res.User.ID, admin); err != nil {
			t.Fatal(err)
		}
		return res.User.ID, res.AccessToken
	}
	adminID, adminTok := register("gql_admin", true)
	userID, userTok := register("gql_user", false)

	// 普通用户、访客、运行凭证都碰不到管理端
	folder, err := nodes.CreateFolder(ctx, userID, nil, "分享的")
	if err != nil {
		t.Fatal(err)
	}
	sh, err := shares.Create(ctx, userID, folder.ID, nil, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	guest, err := auth.IssueAccessFor(userID, "share:"+sh.ID.String(), uuid.Nil, 30*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	runTok, err := auth.IssueAccessFor(userID, service.ScopeAIRunPrefix+uuid.NewString(), uuid.Nil, 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	adminOnly := []string{
		`{ adminSiteSettings { autoRename } }`,
		`{ adminUserList { total } }`,
		`{ adminUsage { userCount } }`,
		`{ adminAuditLog { items { id } } }`,
		fmt.Sprintf(`{ adminUserDetail(id: "%s") { user { id } } }`, adminID),
		fmt.Sprintf(`mutation { adminSetAdmin(userId: "%s", admin: true) { id } }`, userID),
		fmt.Sprintf(`mutation { adminSetCapability(userId: "%s", key: AUTO_RENAME, allowed: false) { effective } }`, userID),
		fmt.Sprintf(`mutation { adminRevokeAllSessions(userId: "%s") }`, adminID),
		`mutation { adminSetSiteSettings(input: { autoRename: true }) { autoRename } }`,
	}
	for _, tok := range []string{userTok, guest, runTok} {
		for _, qry := range adminOnly {
			if r := gqlAuthed(t, h, tok, qry, nil); errCodeOf(r) != "FORBIDDEN" {
				t.Fatalf("%s 应 FORBIDDEN:%+v", qry, r.Errors)
			}
		}
	}
	for _, tok := range []string{guest, runTok} {
		if r := gqlAuthed(t, h, tok, `{ myAccount { username } }`, nil); errCodeOf(r) != "FORBIDDEN" {
			t.Fatalf("访客 / 运行凭证看 myAccount:%+v", r.Errors)
		}
	}

	// 本人
	r := gqlAuthed(t, h, userTok, `{ myAccount { username isAdmin usage { fileCount folderCount aiDays } capabilities { key effective selfEnabled reason } } }`, nil)
	if len(r.Errors) > 0 {
		t.Fatalf("myAccount:%+v", r.Errors)
	}
	var me struct {
		MyAccount struct {
			Username     string
			IsAdmin      bool
			Usage        struct{ FileCount, FolderCount, AiDays int }
			Capabilities []struct {
				Key         string
				Effective   bool
				SelfEnabled *bool
				Reason      string
			}
		}
	}
	_ = json.Unmarshal(r.Data, &me)
	if me.MyAccount.Username != "gql_user" || me.MyAccount.Usage.FolderCount != 1 || me.MyAccount.Usage.AiDays != 30 ||
		len(me.MyAccount.Capabilities) != 2 || me.MyAccount.Capabilities[0].Key != "AUTO_RENAME" || me.MyAccount.Capabilities[0].Effective ||
		me.MyAccount.Capabilities[1].Key != "AI_DESCRIBE" || !me.MyAccount.Capabilities[1].Effective || me.MyAccount.Capabilities[1].SelfEnabled != nil {
		t.Fatalf("myAccount:%s", r.Data)
	}
	if r := gqlAuthed(t, h, userTok, `mutation { setMyCapability(key: AI_DESCRIBE, enabled: true) { key } }`, nil); errCodeOf(r) != "INVALID_INPUT" {
		t.Fatalf("AI 描述没有本人开关:%+v", r.Errors)
	}
	if r := gqlAuthed(t, h, userTok, `mutation { setMyCapability(key: AUTO_RENAME, enabled: true) { selfEnabled effective reason } }`, nil); len(r.Errors) > 0 ||
		!strings.Contains(string(r.Data), `"selfEnabled":true`) || !strings.Contains(string(r.Data), "站点没开") {
		t.Fatalf("本人打开(站点还关着):%s %+v", r.Data, r.Errors)
	}

	// 管理员:错误码
	if r := gqlAuthed(t, h, adminTok, fmt.Sprintf(`mutation { adminSetAdmin(userId: "%s", admin: false) { id } }`, adminID), nil); errCodeOf(r) != "CANNOT_REVOKE_SELF" {
		t.Fatalf("撤自己:%+v", r.Errors)
	}
	sessions, err := auth.ListSessions(ctx, adminID, uuid.Nil)
	if err != nil || len(sessions) != 1 {
		t.Fatalf("管理员的会话:%v", err)
	}
	// 管理员自己当前这台:access token 带着 fid
	if r := gqlAuthed(t, h, adminTok, fmt.Sprintf(`mutation { adminRevokeSession(userId: "%s", familyId: "%s") }`, adminID, sessions[0].FamilyID), nil); errCodeOf(r) != "CANNOT_REVOKE_CURRENT" {
		t.Fatalf("吊销自己当前这台:%+v", r.Errors)
	}
	if r := gqlAuthed(t, h, adminTok, fmt.Sprintf(`mutation { adminRevokeAllSessions(userId: "%s") }`, userID), nil); len(r.Errors) > 0 || string(r.Data) != `{"adminRevokeAllSessions":1}` {
		t.Fatalf("吊销用户全部设备:%s %+v", r.Data, r.Errors)
	}
	if r := gqlAuthed(t, h, adminTok, `mutation { adminSetSiteSettings(input: { autoRename: true }) { autoRename aiDescribe } }`, nil); string(r.Data) != `{"adminSetSiteSettings":{"autoRename":true,"aiDescribe":true}}` {
		t.Fatalf("站点设置:%s %+v", r.Data, r.Errors)
	}
	r = gqlAuthed(t, h, adminTok, fmt.Sprintf(`{ adminUserDetail(id: "%s") { user { username fileCount activeSessions } capabilities { key effective accountAllowed } sessions { active current } revokeAdminBlocked } }`, userID), nil)
	if len(r.Errors) > 0 || !strings.Contains(string(r.Data), `"username":"gql_user"`) || !strings.Contains(string(r.Data), `"activeSessions":0`) ||
		!strings.Contains(string(r.Data), `{"key":"AUTO_RENAME","effective":true,"accountAllowed":true}`) || strings.Contains(string(r.Data), `"current":true`) {
		t.Fatalf("用户详情:%s %+v", r.Data, r.Errors)
	}
	if r := gqlAuthed(t, h, adminTok, `{ adminUserList(filter: { q: "gql", order: USERNAME }, limit: 1) { total nextCursor items { username } } }`, nil); len(r.Errors) > 0 ||
		!strings.Contains(string(r.Data), `"total":2`) || !strings.Contains(string(r.Data), `"username":"gql_admin"`) || strings.Contains(string(r.Data), `"nextCursor":null`) {
		t.Fatalf("用户列表:%s %+v", r.Data, r.Errors)
	}

	// 本人改密码:记一条,不留密码
	if r := gqlAuthed(t, h, adminTok, `mutation { changePassword(oldPassword: "password123", newPassword: "newpassword456") { accessToken } }`, nil); len(r.Errors) > 0 {
		t.Fatalf("改密码:%+v", r.Errors)
	}
	adminTok2, err := auth.IssueAccess(adminID, service.ScopeUser, uuid.Nil)
	if err != nil {
		t.Fatal(err)
	}
	r = gqlAuthed(t, h, adminTok2, `{ adminAuditLog(filter: { actions: [SELF_PASSWORD_CHANGE, SITE_SETTINGS, SESSION_REVOKE_ALL] }) { items { action actorName targetName via changes summary ip } } }`, nil)
	if len(r.Errors) > 0 || strings.Count(string(r.Data), `"action"`) != 3 || strings.Contains(string(r.Data), "newpassword456") ||
		!strings.Contains(string(r.Data), `"via":"WEB"`) {
		t.Fatalf("管理记录:%s %+v", r.Data, r.Errors)
	}
	// 用户看自己的记录:管理员吊销设备那条在,看不到管理员的 IP
	r = gqlAuthed(t, h, adminTok2, `{ myAuditLog { items { action } } }`, nil)
	if !strings.Contains(string(r.Data), "SELF_PASSWORD_CHANGE") || strings.Contains(string(r.Data), "SESSION_REVOKE_ALL") {
		t.Fatalf("管理员自己的记录只有对自己的:%s", r.Data)
	}
}
