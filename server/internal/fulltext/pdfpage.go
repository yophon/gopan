package fulltext

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
)

// PDFFirstPage 调 pdftoppm 把 PDF 的第一页渲染成 JPEG,长边不超过 maxPx(助手看扫描件,doc/35)。
// 和 PDFText 一样限时、有 sh 时用 ulimit -v 限内存。
func PDFFirstPage(ctx context.Context, bin, file string, maxPx int) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, PDFTimeout)
	defer cancel()
	dir, err := os.MkdirTemp("", "gopan-pdfpage-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	out := filepath.Join(dir, "page")
	args := []string{"-jpeg", "-jpegopt", "quality=80", "-f", "1", "-l", "1", "-singlefile", "-scale-to", strconv.Itoa(maxPx), file, out}
	var cmd *exec.Cmd
	if sh, e := exec.LookPath("sh"); e == nil && runtime.GOOS != "windows" {
		cmd = exec.CommandContext(ctx, sh, append([]string{"-c", fmt.Sprintf(`ulimit -v %d && exec "$0" "$@"`, pdfMemKiB), bin}, args...)...)
	} else {
		cmd = exec.CommandContext(ctx, bin, args...)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, fmt.Errorf("pdftoppm 超时(%s)", PDFTimeout)
		}
		return nil, fmt.Errorf("pdftoppm: %w: %s", err, strings.TrimSpace(lastLine(stderr.String())))
	}
	return os.ReadFile(out + ".jpg")
}

// PDFPages 渲染 PDF 的前 n 页(图片识字看扫描件,doc/37 三),每页一张 JPEG,长边不超过 maxPx。
// 页数不到 n 的有几页给几页。限时、限内存和 PDFFirstPage 一样。
func PDFPages(ctx context.Context, bin, file string, maxPx, n int) ([][]byte, error) {
	if n <= 0 {
		n = 1
	}
	ctx, cancel := context.WithTimeout(ctx, PDFTimeout)
	defer cancel()
	dir, err := os.MkdirTemp("", "gopan-pdfpages-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	out := filepath.Join(dir, "page")
	args := []string{"-jpeg", "-jpegopt", "quality=80", "-f", "1", "-l", strconv.Itoa(n), "-scale-to", strconv.Itoa(maxPx), file, out}
	var cmd *exec.Cmd
	if sh, e := exec.LookPath("sh"); e == nil && runtime.GOOS != "windows" {
		cmd = exec.CommandContext(ctx, sh, append([]string{"-c", fmt.Sprintf(`ulimit -v %d && exec "$0" "$@"`, pdfMemKiB), bin}, args...)...)
	} else {
		cmd = exec.CommandContext(ctx, bin, args...)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, fmt.Errorf("pdftoppm 超时(%s)", PDFTimeout)
		}
		return nil, fmt.Errorf("pdftoppm: %w: %s", err, strings.TrimSpace(lastLine(stderr.String())))
	}
	// pdftoppm 按总页数补零命名(page-1.jpg、page-01.jpg……),按文件名排序就是页序
	names, err := filepath.Glob(out + "-*.jpg")
	if err != nil {
		return nil, err
	}
	sort.Strings(names)
	pages := make([][]byte, 0, len(names))
	for _, name := range names {
		b, err := os.ReadFile(name)
		if err != nil {
			return nil, err
		}
		pages = append(pages, b)
	}
	if len(pages) == 0 {
		return nil, errors.New("pdftoppm 没有渲染出页面")
	}
	return pages, nil
}
