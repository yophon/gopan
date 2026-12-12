package service

// 自动规则(doc/49)的纯函数:改名模板、通配、扩展名。不用数据库。

import (
	"strings"
	"testing"
	"time"
)

// SetFaultForTest 集成测试(service_test 包)用:在整理一个文件的事务里注入错误(step = folder / apply)。
func (s *AutoRules) SetFaultForTest(f func(step string) error) { s.fault = f }

func TestAutoRuleTemplate(t *testing.T) {
	at := time.Date(2026, 12, 11, 15, 30, 45, 0, time.UTC)
	cases := []struct{ tmpl, name, want string }{
		{"", "发票.PDF", "发票.PDF"},
		{"{date} {name}", "发票.PDF", "2026-12-11 发票.PDF"},
		{"{year}{month}{day}-{time}_{name}", "a.b.jpg", "20261211-153045_a.b.jpg"},
		{"{type}-{ext}-{name}", "x.JPG", "图片-JPG-x.JPG"},
		{"{name}", ".bashrc", ".bashrc"},   // 点开头不算扩展名
		{"{name}-1", "README", "README-1"}, // 没有扩展名
		{"  {ext}  ", "noext", "noext"},    // 算出来是空的:不改名
		{"{name}", "a. b", "a. b"},         // 点后面有空格不算扩展名
		{"前缀 {name}", "名字.tar.gz", "前缀 名字.tar.gz"},
	}
	for _, c := range cases {
		label := "图片"
		if got := renderAutoName(c.tmpl, c.name, at, label); got != c.want {
			t.Errorf("render(%q, %q) = %q, want %q", c.tmpl, c.name, got, c.want)
		}
	}
	// 超长:从名字尾部截短,扩展名保留,不切坏汉字
	long := renderAutoName("{name}{name}", strings.Repeat("长", 80)+".pdf", at, "")
	if len(long) > 255 || !strings.HasSuffix(long, ".pdf") || !strings.HasPrefix(long, "长") || strings.ContainsRune(long, '�') {
		t.Fatalf("超长截短不对:%d %q", len(long), long)
	}
}

func TestAutoRuleTemplateCheck(t *testing.T) {
	for _, ok := range []string{"", "{date} {name}", "{type}", "纯文字"} {
		if err := checkRenameTemplate(ok); err != nil {
			t.Errorf("%q 应当可以:%v", ok, err)
		}
	}
	for _, bad := range []string{"{foo}", "{Name}", "a/{name}", "{name", "name}", "{}", strings.Repeat("x", 201)} {
		if err := checkRenameTemplate(bad); err == nil {
			t.Errorf("%q 应当报错", bad)
		}
	}
}

func TestAutoRuleConditions(t *testing.T) {
	exts, err := normalizeExts([]string{" .PDF", "jpg", "pdf", "", "Jpg"})
	if err != nil || strings.Join(exts, ",") != "pdf,jpg" {
		t.Fatalf("扩展名整理:%v %v", exts, err)
	}
	for _, bad := range []string{"a/b", "*", "tar.gz", "abcdefghijklmnopq"} {
		if _, err := normalizeExts([]string{bad}); err == nil {
			t.Errorf("扩展名 %q 应当报错", bad)
		}
	}
	many := make([]string, 21)
	for i := range many {
		many[i] = string(rune('a'+i)) + "x"
	}
	if _, err := normalizeExts(many); err == nil {
		t.Error("21 个扩展名应当报错")
	}

	r := AutoRule{Extensions: []string{"pdf", "jpg"}, NamePattern: "*发票*", pattern: globRegexp("*发票*")}
	for name, want := range map[string]bool{
		"三月发票.PDF": true, "发票.jpg": true, "发票.png": false, "收据.pdf": false, "发票": false, ".pdf": false,
	} {
		if got := r.mismatch(name) == ""; got != want {
			t.Errorf("mismatch(%q) 满足=%v,应为 %v(%s)", name, got, want, r.mismatch(name))
		}
	}
	// ? 是一个字(汉字也算一个);正则里的特殊字符按字面
	g := AutoRule{Extensions: []string{}, NamePattern: "IMG_??.(1)+*", pattern: globRegexp("IMG_??.(1)+*")}
	for name, want := range map[string]bool{"img_12.(1)+x.jpg": true, "IMG_图片.(1)+": true, "IMG_123.(1)+": false, "IMG_12.1+": false} {
		if got := g.mismatch(name) == ""; got != want {
			t.Errorf("通配 mismatch(%q) 满足=%v,应为 %v", name, got, want)
		}
	}
	if globRegexp("") != nil {
		t.Error("空通配应当不限")
	}
}
