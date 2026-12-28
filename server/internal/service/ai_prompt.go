package service

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// 独立于 USER.md。记忆接口只允许 USER.md，运行凭证不能写这里。
const promptKey = "prompt.json"

//go:embed ai_tool_guide.md
var AIToolGuide string

type AIPrompt struct {
	Content          string `json:"content"`
	ToolGuideEnabled bool   `json:"toolGuideEnabled"`
}

func (s *Assistant) Prompt(ctx context.Context, user uuid.UUID) (AIPrompt, error) {
	p := AIPrompt{ToolGuideEnabled: true}
	var raw string
	err := s.pool.QueryRow(ctx, "SELECT content FROM ai_memory WHERE user_id=$1 AND name=$2", user, promptKey).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	err = json.Unmarshal([]byte(raw), &p)
	return p, err
}

func (s *Assistant) SetPrompt(ctx context.Context, user uuid.UUID, p AIPrompt) error {
	if len(p.Content) > 64<<10 {
		return errf("INVALID_INPUT", "系统提示词最多 64 KB")
	}
	raw, err := json.Marshal(p)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `INSERT INTO ai_memory (user_id, name, content) VALUES ($1, $2, $3)
        ON CONFLICT (user_id, name) DO UPDATE SET content = EXCLUDED.content, updated_at = now()`, user, promptKey, string(raw))
	return err
}
