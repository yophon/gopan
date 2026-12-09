package service

// 健康与自动停用(doc/40 一、三):转发(和「试一下」)时顺手记上次成功、上次出错;上游回了确定是 key 或钱的问题
// 的错,这家服务自动停用并发通知。限流(普通的 429)、5xx、超时、连不上只记成「上次出错」,不停:这些多半一会儿
// 就好。只看上游的回应,gopan 自己产生的错误(额度用完、太多并发)不算。不自动恢复:修好后手动打开。

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

// key 不对的说法(小写比较)
var aiKeyWords = []string{"invalid_api_key", "invalid api key", "incorrect api key", "api key not valid", "invalid x-api-key"}

// 钱的问题的说法
var aiBalanceWords = []string{"insufficient_quota", "insufficient balance", "insufficient_balance", "credit balance too low",
	"exceeded your current quota", "余额不足", "已欠费", "额度不足", "额度已用尽"}

// AutoOffReason 上游这个回应要不要让这家服务自动停用;要的话给原因(写进 state_reason)。
func AutoOffReason(status int, body []byte) (string, bool) {
	switch status {
	case http.StatusUnauthorized:
		return "key 无效或过期(401)", true
	case http.StatusPaymentRequired:
		return "余额不足(402)", true
	case http.StatusForbidden, http.StatusBadRequest, http.StatusTooManyRequests:
		text := strings.ToLower(string(body))
		for _, w := range aiBalanceWords {
			if strings.Contains(text, w) {
				return fmt.Sprintf("余额不足(%d)", status), true
			}
		}
		for _, w := range aiKeyWords {
			if strings.Contains(text, w) {
				return fmt.Sprintf("key 无效(%d)", status), true
			}
		}
	}
	return "", false
}

// RecordOK 成功一次:上次成功时间(最多每分钟写一次)和首字耗时。
func (a *AI) RecordOK(ctx context.Context, provider uuid.UUID, latency time.Duration) {
	ms := latency.Milliseconds()
	if ms > 1<<31-1 {
		ms = 1<<31 - 1
	}
	if _, err := a.pool.Exec(ctx, `UPDATE ai_providers SET last_ok_at = now(), latency_ms = $2
		WHERE id = $1 AND (last_ok_at IS NULL OR last_ok_at < now() - interval '1 minute')`, provider, int32(ms)); err != nil {
		slog.Warn("ai health", "err", err)
	}
}

// RecordFailure 失败一次:记状态码和上游原话的前 300 个字;连不上时 status 为 0、err 非空。
// 是 key 或钱的问题就自动停用(只从启用改成自动停用,已经停了的不动)并发通知。
func (a *AI) RecordFailure(ctx context.Context, provider uuid.UUID, status int, body []byte, err error) {
	msg := ""
	if err != nil {
		msg = failMessage(0, nil, err)
	} else {
		msg = fmt.Sprintf("HTTP %d", status)
		if e := upstreamExcerpt(body, 300); e != "" {
			msg += ":" + e
		}
	}
	if _, xerr := a.pool.Exec(ctx, `UPDATE ai_providers SET last_error_at = now(), last_error = $2 WHERE id = $1`, provider, truncRunes(msg, 320)); xerr != nil {
		slog.Warn("ai health", "err", xerr)
	}
	if err != nil {
		return
	}
	reason, off := AutoOffReason(status, body)
	if !off {
		return
	}
	var owner *uuid.UUID
	var name string
	xerr := a.pool.QueryRow(ctx, `UPDATE ai_providers SET state = 'auto_off', state_reason = $2, state_at = now(), updated_at = now()
		WHERE id = $1 AND state = 'on' RETURNING owner_id, name`, provider, reason).Scan(&owner, &name)
	if xerr != nil {
		return // 已经不是启用状态(别的请求先停了它),不重复通知
	}
	slog.Warn("ai provider auto off", "provider", provider, "reason", reason)
	ev := Event{
		Kind: EvAssistantProviderOff, Level: LvWarn,
		Title:    fmt.Sprintf("模型服务「%s」自动停用了", name),
		GroupKey: EvAssistantProviderOff + ":" + provider.String(),
	}
	if owner == nil {
		ev.Body = reason + "。修好(换 key、充值)后到管理页把它打开。"
		ev.Target = &Target{Kind: TgAdmin}
		a.notify.NotifyAdmins(ctx, ev)
		return
	}
	ev.Body = reason + "。修好(换 key、充值)后到助手设置里把它打开。"
	ev.Target = &Target{Kind: TgAssistant}
	a.notify.Notify(ctx, *owner, ev)
}
