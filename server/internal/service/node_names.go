package service

import (
	"context"
	"path/filepath"
	"strings"

	"github.com/google/uuid"

	"github.com/yophon/gopan/server/internal/store"
)

// 名称历史(doc/45)。记录全在数据库触发器里(迁移 00039):建节点记起点,改名记改后名,
// 同一事务里的连续改名合并成一条;硬删随节点级联删掉。这里只有读,和上传定稿时标原名。

// 名称历史的三种记录。
const (
	NameUpload  = "upload"  // 上传时的原名(自动改名之前)
	NameInitial = "initial" // 其他起点,或启用名称历史之前就有的节点在那时的名字
	NameRename  = "rename"  // 改成的名字
)

// NameHistory 节点叫过的名字,新的在前,第一项就是现在的名字。只给属主,回收站里的也能查。
func (s *Nodes) NameHistory(ctx context.Context, owner, id uuid.UUID) ([]store.ListNodeNamesRow, error) {
	rows, err := s.q.ListNodeNames(ctx, store.ListNodeNamesParams{NodeID: id, OwnerID: owner})
	if err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return rows, nil
	}
	// 一行都没有:多半是不存在或不是自己的;真有这个节点(触发器被绕过的老数据)就把现在的名字当起点
	n, err := s.Get(ctx, owner, id)
	if err != nil {
		return nil, err
	}
	return []store.ListNodeNamesRow{{Name: n.Name, Kind: NameInitial, At: n.UpdatedAt}}, nil
}

// noteUploadName 刚建好的上传文件:把名称历史的起点标成上传原名;落下来的名字被自动改过(撞名等)就再补一条改后名。
// 必须和建节点在同一个事务里。orig 为空或不是合法名字(不知道原名)时什么都不做,起点保持 initial。
func noteUploadName(ctx context.Context, q *store.Queries, nodeID uuid.UUID, orig string) error {
	orig = strings.TrimSpace(orig)
	if orig == "" || validateName(orig) != nil {
		return nil
	}
	return q.MarkNodeUploadName(ctx, store.MarkNodeUploadNameParams{NodeID: nodeID, UploadName: orig})
}

// sessionUploadName 上传会话的原名:会话上记了就用;收集 / 分享访客的会话 target_name 本身就是原名
// (落库时才挑不撞的名字);本功能之前开的会话不知道原名,返回空。
func sessionUploadName(sess store.UploadSession) string {
	if sess.UploadName != nil {
		return *sess.UploadName
	}
	if sess.RequestID != nil || sess.ShareID != nil {
		return sess.TargetName
	}
	return ""
}

// clientFileName 客户端报上来的文件名只取最后一段(有的工具会带上本机路径),去掉首尾空白。
func clientFileName(name string) string {
	name = strings.TrimSpace(filepath.Base(strings.ReplaceAll(name, "\\", "/")))
	if name == "." || name == "/" {
		return ""
	}
	return name
}
