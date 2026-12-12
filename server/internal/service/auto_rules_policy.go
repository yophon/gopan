package service

// 自动规则的改名策略(doc/52)与写 AI 描述(doc/51)。
//
// 改名:模板只在「自动改名」生效时用(站点总开关 + 管理员允许这个账号 + 本人打开)。没生效时规则照常跑
// (条件、归档、交给助手、写描述都照做),只是不改名,执行记录写上原因;规则不删,已经改过的不补改、不回退。
// 判断在执行事务里现查,所以开着时认领、排着队的,关掉之后也会被拦下。
//
// 写描述:只填空白(已有描述一概不动),要「AI 描述」生效、模型可用;访客传的文件不写(陌生人传个文件就花主人的钱)。

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/store"
)

// AutoDescriber 自动规则写 AI 描述用的(NodeDescriptions 实现)
type AutoDescriber interface {
	FillBlank(ctx context.Context, owner, node, provider uuid.UUID, model string) (status, note string, err error)
}

func (s *AutoRules) SetPolicy(p *Policy) { s.policy = p }

func (s *AutoRules) SetDescriber(d AutoDescriber) { s.describer = d }

// renameBlocked 有模板、但自动改名现在不生效:返回给人看的原因;能改或没有模板为 nil。
func (s *AutoRules) renameBlocked(ctx context.Context, db store.DBTX, owner uuid.UUID, template string) (*string, error) {
	if template == "" {
		return nil, nil
	}
	p := s.policy
	if p == nil {
		p = NewPolicy(s.pool)
	}
	st, err := p.StateTx(ctx, db, owner, CapAutoRename)
	if err != nil {
		return nil, err
	}
	if st.Effective {
		return nil, nil
	}
	msg := "自动改名没生效:" + st.Reason
	return &msg, nil
}

// describeNote 这一次写不写得了描述;写不了返回原因。actorKind 是上传的来源(试运行为空)。
func (s *AutoRules) describeNote(ctx context.Context, r AutoRule, actorKind string) (string, error) {
	switch actorKind {
	case ActorShare, ActorCollect:
		return "访客传的文件不写 AI 描述", nil
	}
	if s.describer == nil {
		return "服务器上没接 AI 描述", nil
	}
	p := s.policy
	if p == nil {
		p = NewPolicy(s.pool)
	}
	st, err := p.State(ctx, r.owner, CapAIDescribe)
	if err != nil {
		return "", err
	}
	if !st.Effective {
		return st.Reason, nil
	}
	if r.Describe.ProviderID == nil {
		return "写描述用的模型服务删了", nil
	}
	if reason, err := s.modelUsable(ctx, r.owner, r.Describe.ProviderID, r.Describe.Model); err != nil || reason != "" {
		return reason, err
	}
	var n int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM auto_rule_runs WHERE rule_id = $1 AND describe_status = 'done'
		AND finished_at > now() - interval '24 hours'`, r.ID).Scan(&n); err != nil {
		return "", err
	}
	if n >= autoRuleDescribePerDay {
		return fmt.Sprintf("24 小时内已经写了 %d 条描述", autoRuleDescribePerDay), nil
	}
	return "", nil
}

// 每条规则 24 小时最多写多少条描述;同时最多几个在等模型(慢的模型不拖住别的整理)
const (
	autoRuleDescribePerDay = 200
	autoRuleDescribeAtOnce = 2
)

var autoDescribeSlots = make(chan struct{}, autoRuleDescribeAtOnce)

// describeAsync 有空位就另起一个去写,没空位就在这里写(背压:不会无限堆积)
func (s *AutoRules) describeAsync(ctx context.Context, h autoHandoff) {
	select {
	case autoDescribeSlots <- struct{}{}:
		go func() {
			defer func() { <-autoDescribeSlots }()
			s.describe(ctx, h)
		}()
	default:
		s.describe(ctx, h)
	}
}

// describe 整理完写描述(只填空白);结果记在执行记录上,出错不重试。
func (s *AutoRules) describe(ctx context.Context, h autoHandoff) {
	status, note := "skipped", ""
	reason, err := s.describeNote(ctx, h.rule, h.actorKind)
	switch {
	case err != nil:
		slog.Warn("auto rules: describe check", "run", h.run, "err", err)
		status, note = "failed", "出错了"
	case reason != "":
		note = reason
	default:
		status, note, err = s.describer.FillBlank(ctx, h.owner, h.node, *h.rule.Describe.ProviderID, h.rule.Describe.Model)
		if err != nil {
			slog.Warn("auto rules: describe", "run", h.run, "err", err)
			status, note = "failed", "出错了"
		}
	}
	if _, err := s.pool.Exec(ctx, `UPDATE auto_rule_runs SET describe_status = $2, describe_note = $3 WHERE id = $1`,
		h.run, status, note); err != nil {
		slog.Warn("auto rules: record describe", "run", h.run, "err", err)
	}
}

// CheckAssistantRename 无人值守的助手改名也要「自动改名」生效(doc/52):定时任务起的对话、自动规则交给助手开的对话,
// 没人在旁边看着,不能绕过策略去改名。别的对话(在网页、App 里和助手聊)是用户明确让它做的,不拦。
func (s *Nodes) CheckAssistantRename(ctx context.Context, user, conv uuid.UUID) error {
	pool, ok := s.pool.(*pgxpool.Pool)
	if !ok || conv == uuid.Nil {
		return nil
	}
	var unattended bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM ai_conversations WHERE id = $1 AND user_id = $2 AND schedule_id IS NOT NULL)
		OR EXISTS (SELECT 1 FROM auto_rule_runs WHERE ai_conversation_id = $1 AND owner_id = $2)`, conv, user).Scan(&unattended); err != nil {
		return err
	}
	if !unattended {
		return nil
	}
	st, err := NewPolicy(pool).State(ctx, user, CapAutoRename)
	if err != nil {
		return err
	}
	if !st.Effective {
		return &Error{Code: "CAPABILITY_OFF", Message: "定时任务、自动规则里的助手不能改名:" + st.Reason}
	}
	return nil
}
