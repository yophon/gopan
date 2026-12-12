package service

import (
	"strings"
	"testing"
	"unicode/utf8"
)

// 撞名自动改名(「名字 (n).扩展名」「名字 (还原 …).扩展名」)不能超过 255 字节,不截坏多字节字符。

func TestNumberedNameShortNames(t *testing.T) {
	cases := map[string]string{
		"报告.pdf":         "报告 (3).pdf",
		"README":         "README (3)",
		"archive.tar.gz": "archive.tar (3).gz",
		".bashrc":        " (3).bashrc",
	}
	for in, want := range cases {
		if got := numberedName(in, 3); got != want {
			t.Errorf("numberedName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestNumberedNameFitsIn255Bytes(t *testing.T) {
	ascii := strings.Repeat("x", 250) + ".txt" // 254 字节
	got := numberedName(ascii, 1)
	if len(got) > maxNameBytes || !strings.HasSuffix(got, " (1).txt") || validateName(got) != nil {
		t.Fatalf("ASCII:%d 字节 %q", len(got), got[len(got)-20:])
	}
	if len(got) != maxNameBytes {
		t.Fatalf("应正好截到 255 字节:%d", len(got))
	}
	// 三位数序号也装得下
	if got := numberedName(ascii, 100); len(got) > maxNameBytes || !strings.HasSuffix(got, " (100).txt") {
		t.Fatalf("(100):%d %q", len(got), got[len(got)-20:])
	}

	// 中文(3 字节一个字):截短时不能截坏字符
	cjk := strings.Repeat("中", 83) + ".txt" // 253 字节
	got = numberedName(cjk, 1)
	if len(got) > maxNameBytes || !utf8.ValidString(got) || !strings.HasSuffix(got, " (1).txt") || validateName(got) != nil {
		t.Fatalf("中文:%d 字节 valid=%v %q", len(got), utf8.ValidString(got), got)
	}
	if strings.TrimSuffix(got, " (1).txt") != strings.Repeat("中", 82) {
		t.Fatalf("中文应整字截短:%q", got)
	}
	// 4 字节的 emoji 混着
	emoji := strings.Repeat("😀", 62) + "ab.md" // 253 字节
	got = numberedName(emoji, 12)
	if len(got) > maxNameBytes || !utf8.ValidString(got) || !strings.HasSuffix(got, " (12).md") {
		t.Fatalf("emoji:%d valid=%v", len(got), utf8.ValidString(got))
	}

	// 扩展名长得离谱:不当扩展名,整个名字截短、序号放最后
	weird := "a." + strings.Repeat("e", 250)
	got = numberedName(weird, 2)
	if len(got) > maxNameBytes || !strings.HasSuffix(got, " (2)") || validateName(got) != nil {
		t.Fatalf("长扩展名:%d %q", len(got), got[len(got)-10:])
	}
}

func TestTimestampedNameFitsIn255Bytes(t *testing.T) {
	long := strings.Repeat("长", 83) + ".docx" // 254 字节
	got := timestampedName(long)
	if len(got) > maxNameBytes || !utf8.ValidString(got) || !strings.HasSuffix(got, ".docx") || !strings.Contains(got, " (还原 ") {
		t.Fatalf("还原避重:%d 字节 %q", len(got), got)
	}
}

func TestTruncateUTF8(t *testing.T) {
	if got := truncateUTF8("ab中", 4); got != "ab" {
		t.Fatalf("got %q", got)
	}
	if got := truncateUTF8("ab中", 5); got != "ab中" {
		t.Fatalf("got %q", got)
	}
	if got := truncateUTF8("abc", 10); got != "abc" {
		t.Fatalf("got %q", got)
	}
}

func TestPickFreeName(t *testing.T) {
	taken := map[string]bool{"a.txt": true, "a (1).txt": true}
	got, err := pickFreeName("  a.txt ", func(c string) (bool, error) { return taken[c], nil })
	if err != nil || got != "a (2).txt" {
		t.Fatalf("got %q %v", got, err)
	}
	if _, err := pickFreeName("x", func(string) (bool, error) { return true, nil }); err == nil {
		t.Fatal("全被占应报 NAME_CONFLICT")
	}
	if _, err := pickFreeName("a/b", func(string) (bool, error) { return false, nil }); err == nil {
		t.Fatal("非法名字应拒")
	}
}
