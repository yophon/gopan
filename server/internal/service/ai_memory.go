package service

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// 助手的长期记忆(doc/38):tau 的记忆扩展按「文件名」读写,这里按用户存。
// 这一版只有 USER.md;一份最多 64 KB(tau 只把前 200 行或 25 KB 放进提示词,写多了它自己提醒整理)。

const (
	AIMemoryUser     = "USER.md"
	maxAIMemoryBytes = 64 << 10
)

func checkMemoryName(name string) error {
	if name != AIMemoryUser {
		return errf("INVALID_INPUT", "只有 USER.md 这一份记忆")
	}
	return nil
}

// Memory 读一份记忆;没有就是空串。
func (s *Assistant) Memory(ctx context.Context, user uuid.UUID, name string) (string, error) {
	if err := checkMemoryName(name); err != nil {
		return "", err
	}
	var content string
	err := s.pool.QueryRow(ctx, `SELECT content FROM ai_memory WHERE user_id = $1 AND name = $2`, user, name).Scan(&content)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return content, err
}

// ErrMemoryLocked 没人看着、吃外来资料的对话不能改长期记忆:记忆会进以后每一段对话(权限是完整的),
// 资料里的一句话(注入)写进去就一直在。只拦服务器上跑的这几类,登录用户自己点的、普通对话照旧。
var ErrMemoryLocked = &Error{Code: "FORBIDDEN", Message: "日报、摘要这类模板对话和自动规则交给助手的对话不能改长期记忆"}

// SetMemoryIn 服务器上跑的一轮(conversation 不为空)改记忆:先看这段对话是不是日报 / 摘要模板起的(doc/50),
// 或者是自动规则交给助手的(doc/49),是就拒绝。查不了也拒绝(宁可这次写不进去)。conversation 为空 = 登录用户自己。
func (s *Assistant) SetMemoryIn(ctx context.Context, user, conversation uuid.UUID, name, content string) error {
	if conversation != uuid.Nil {
		locked, err := memoryLocked(ctx, s.pool, user, conversation)
		if err != nil || locked {
			return ErrMemoryLocked
		}
	}
	return s.SetMemory(ctx, user, name, content)
}

// memoryLocked 这段对话不许改长期记忆:第一轮的输入是日报 / 摘要模板,或者是自动规则交给助手开的。
func memoryLocked(ctx context.Context, pool *pgxpool.Pool, user, conversation uuid.UUID) (bool, error) {
	digest, err := DigestConversation(ctx, pool, user, conversation)
	if err != nil || digest {
		return digest, err
	}
	var rule bool
	err = pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM auto_rule_runs WHERE ai_conversation_id = $1 AND owner_id = $2)`,
		conversation, user).Scan(&rule)
	return rule, err
}

// SetMemory 整份替换一份记忆;空串就是清空。
func (s *Assistant) SetMemory(ctx context.Context, user uuid.UUID, name, content string) error {
	if err := checkMemoryName(name); err != nil {
		return err
	}
	if len(content) > maxAIMemoryBytes {
		return errf("INVALID_INPUT", "记忆太长了(最多 64 KB),删掉些过时的再存")
	}
	_, err := s.pool.Exec(ctx, `INSERT INTO ai_memory (user_id, name, content) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, name) DO UPDATE SET content = EXCLUDED.content, updated_at = now()`, user, name, content)
	return err
}
