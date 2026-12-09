package service

import (
	"strconv"
	"strings"
	"testing"
)

// visionVersionSQL 是拼进 SQL 的那份,必须和 visionVersion 一致
func TestVisionVersionSQLMatches(t *testing.T) {
	if visionVersionSQL != strconv.Itoa(visionVersion) {
		t.Fatalf("visionVersionSQL %q != visionVersion %d", visionVersionSQL, visionVersion)
	}
}

func TestCleanVisionLine(t *testing.T) {
	for in, want := range map[string]string{
		"## 一张**超市**小票":     "一张超市小票",
		"  **合计:** 44.50  ": "合计: 44.50",
		"__重点__":            "重点",
		"> 引用的那句":           "> 引用的那句",
		"#3 号桌":             "#3 号桌", // 井号后面没空格的不是标题
		"   ":               "",
	} {
		if got := cleanVisionLine(in); got != want {
			t.Errorf("cleanVisionLine(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestVisionRequestThinkOff(t *testing.T) {
	on := string(visionRequest("m", "p", nil, false, true))
	off := string(visionRequest("m", "p", nil, true, false))
	if !strings.Contains(on, `"reasoning_effort":"none"`) || !strings.Contains(on, `"thinking":{"type":"disabled"}`) || !strings.Contains(on, `"max_tokens"`) {
		t.Fatalf("think-off request: %s", on)
	}
	if strings.Contains(off, "reasoning_effort") || strings.Contains(off, "thinking") || !strings.Contains(off, `"max_completion_tokens"`) {
		t.Fatalf("plain request: %s", off)
	}
}
