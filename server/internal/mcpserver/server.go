package mcpserver

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/yophon/gopan/server/internal/service"
	"github.com/yophon/gopan/server/internal/store"
)

type principalKey struct{}
type baseURLKey struct{}

type Server struct {
	nodes             *service.Nodes
	uploads           *service.Uploads
	tokens            *service.MCPTokens
	oauth             *service.OAuth
	packer            *service.Packer
	tickets           *service.PackTickets
	admin             *service.Admin
	adminDefaultQuota int64
	chats             *service.Chats
	content           *service.ContentSearch
	jobs              *service.Jobs
	archives          *service.Archives
	links             *service.Links
	activities        *service.Activities
	clips             *service.Clips
	auth              *service.Auth      // 助手用登录凭证(doc/33 三)
	assistant         *service.Assistant // 助手的权限
	digest            *service.AIDigest  // 日报 / 摘要模板的只读工具(doc/50)
}

// Option 可选的依赖。
type Option func(*Server)

// WithAssistant 让 /mcp 也认助手(登录凭证 + X-Gopan-Assistant)。
func WithAssistant(auth *service.Auth, assistant *service.Assistant) Option {
	return func(s *Server) { s.auth, s.assistant = auth, assistant }
}

func NewHandler(nodes *service.Nodes, uploads *service.Uploads, tokens *service.MCPTokens, oauth *service.OAuth, packer *service.Packer, tickets *service.PackTickets, chats *service.Chats, content *service.ContentSearch, jobs *service.Jobs, archives *service.Archives, links *service.Links, activities *service.Activities, clips *service.Clips, opts ...Option) http.Handler {
	s := &Server{nodes: nodes, uploads: uploads, tokens: tokens, oauth: oauth, packer: packer, tickets: tickets, chats: chats, content: content, jobs: jobs, archives: archives, links: links, activities: activities, clips: clips}
	for _, o := range opts {
		o(s)
	}
	protocol := mcp.NewServer(&mcp.Implementation{Name: "gopan", Version: implementationVersion}, nil)
	s.registerTools(protocol)
	protocol.AddReceivingMiddleware(assistantToolFilter)
	h := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return protocol }, streamableOptions())
	return s.withAuth(http.NewCrossOriginProtection().Handler(h))
}

// streamableOptions 两个 MCP 入口共用。SDK 默认的防 DNS rebinding 检查(经 127.0.0.1 进来、Host 却不是 localhost
// 就 403)是给不认证的本地 MCP 服务准备的;这里每个请求都要 Bearer 凭证,还有 CrossOriginProtection。
// 留着它会把本机反代过来的请求、服务器上跑的助手(回环地址 + 对外 Host,doc/34)全挡掉。
func streamableOptions() *mcp.StreamableHTTPOptions {
	return &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, DisableLocalhostProtection: true}
}

func (s *Server) withAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := r.Header.Get("Authorization")
		if !strings.HasPrefix(h, "Bearer ") {
			s.writeAuthenticateHeader(w, r)
			http.Error(w, "missing MCP bearer token", http.StatusUnauthorized)
			return
		}
		bearer := strings.TrimSpace(strings.TrimPrefix(h, "Bearer "))
		var principal *service.MCPPrincipal
		var err error
		if r.Header.Get(assistantHeader) != "" && s.admin == nil {
			principal, err = s.authenticateAssistant(r, bearer)
			var se *service.Error
			if errors.As(err, &se) && se.Code == "FORBIDDEN" {
				http.Error(w, se.Message, http.StatusForbidden)
				return
			}
		} else {
			principal, err = s.authenticate(r.Context(), bearer)
		}
		if err != nil {
			s.writeAuthenticateHeader(w, r)
			http.Error(w, "invalid MCP bearer token", http.StatusUnauthorized)
			return
		}
		if s.nodes != nil {
			if err = s.nodes.ApplyMCPPolicy(r.Context(), principal); err != nil {
				http.Error(w, "MCP access denied", http.StatusForbidden)
				return
			}
		}
		hasAdmin := false
		for scope := range principal.Scopes {
			if strings.HasPrefix(scope, "admin:") {
				hasAdmin = true
			}
		}
		if s.admin != nil {
			if !hasAdmin {
				http.Error(w, "admin credential required", http.StatusForbidden)
				return
			}
			if _, err = s.admin.Overview(r.Context(), principal.UserID); err != nil {
				http.Error(w, "admin required", http.StatusForbidden)
				return
			}
		} else if hasAdmin {
			http.Error(w, "use the admin MCP endpoint", http.StatusForbidden)
			return
		}
		ctx := context.WithValue(r.Context(), principalKey{}, principal)
		if ctx, err = s.withDigestScope(ctx, principal); err != nil {
			http.Error(w, "assistant conversation lookup failed", http.StatusServiceUnavailable)
			return
		}
		ctx = context.WithValue(ctx, baseURLKey{}, requestBaseURL(r))
		ctx = service.WithChatSource(ctx, service.ChatSourceMCP)
		ctx = service.WithAuditVia(ctx, "mcp") // 管理记录(doc/52)写「从 MCP」
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) authenticate(ctx context.Context, bearer string) (*service.MCPPrincipal, error) {
	switch {
	case strings.HasPrefix(bearer, "gopan_key_"), strings.HasPrefix(bearer, "gopan_mcp_"):
		return s.tokens.Authenticate(ctx, bearer)
	case strings.HasPrefix(bearer, "gopan_oauth_"):
		return s.oauth.Authenticate(ctx, bearer)
	default:
		return nil, service.ErrUnauthenticated
	}
}

func (s *Server) writeAuthenticateHeader(w http.ResponseWriter, r *http.Request) {
	metadata := requestBaseURL(r) + "/.well-known/oauth-protected-resource"
	if s.admin != nil {
		metadata += "/mcp/admin"
	}
	w.Header().Set("WWW-Authenticate", `Bearer realm="gopan-mcp", resource_metadata="`+metadata+`"`)
}

func requestBaseURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if forwarded := firstHeaderValue(r.Header.Get("X-Forwarded-Proto")); forwarded == "http" || forwarded == "https" {
		scheme = forwarded
	}
	host := r.Host
	if forwarded := firstHeaderValue(r.Header.Get("X-Forwarded-Host")); forwarded != "" {
		host = forwarded
	}
	return scheme + "://" + host
}

func firstHeaderValue(value string) string {
	value, _, _ = strings.Cut(value, ",")
	return strings.TrimSpace(value)
}

func principal(ctx context.Context, scope string) (*service.MCPPrincipal, error) {
	p, _ := ctx.Value(principalKey{}).(*service.MCPPrincipal)
	if p == nil {
		return nil, service.ErrUnauthenticated
	}
	if !p.HasScope(scope) {
		return nil, service.ErrForbidden
	}
	return p, nil
}

func parseID(raw string) (uuid.UUID, error) {
	id, err := uuid.Parse(raw)
	if err != nil {
		return uuid.Nil, &service.Error{Code: "INVALID_INPUT", Message: "非法 ID"}
	}
	return id, nil
}

func parseOptionalID(raw *string) (*uuid.UUID, error) {
	if raw == nil || *raw == "" {
		return nil, nil
	}
	id, err := parseID(*raw)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func parseIDs(raw []string) ([]uuid.UUID, error) {
	if len(raw) > 100 {
		return nil, &service.Error{Code: "INVALID_INPUT", Message: "每批最多 100 个节点"}
	}
	ids := make([]uuid.UUID, 0, len(raw))
	for _, value := range raw {
		id, err := parseID(value)
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return nil, &service.Error{Code: "INVALID_INPUT", Message: "ids 不能为空"}
	}
	return ids, nil
}

type NodeOutput struct {
	ID       string  `json:"id"`
	ParentID *string `json:"parent_id,omitempty"`
	Name     string  `json:"name"`
	Kind     string  `json:"kind"`
	Size     *int64  `json:"size,omitempty"`
	Mime     *string `json:"mime,omitempty"`
	SHA256   *string `json:"sha256,omitempty"`
	// Path 从根(有目录范围时是范围的根)开始的路径;搜索结果与文件详情里给,read / write / edit 用它
	Path         *string `json:"path,omitempty"`
	SubtreeBytes *int64  `json:"subtree_bytes,omitempty"`
	SubtreeCount *int64  `json:"subtree_count,omitempty"`
	StatsStale   *bool   `json:"stats_stale,omitempty"`
	UpdatedAt    string  `json:"updated_at"`
}

func idString(id *uuid.UUID) *string {
	if id == nil {
		return nil
	}
	s := id.String()
	return &s
}

func nodeFromStore(n store.Node) NodeOutput {
	out := NodeOutput{
		ID: n.ID.String(), ParentID: idString(n.ParentID), Name: n.Name,
		Kind: n.Kind, UpdatedAt: n.UpdatedAt.Time.Format(time.RFC3339),
	}
	if n.Kind == "folder" {
		out.SubtreeBytes, out.SubtreeCount, out.StatsStale = &n.SubtreeBytes, &n.SubtreeCount, &n.StatsStale
	}
	return out
}

func nodeFromList(n store.ListChildrenRow) NodeOutput {
	out := NodeOutput{
		ID: n.ID.String(), ParentID: idString(n.ParentID), Name: n.Name, Kind: n.Kind,
		Size: n.BlobSize, Mime: n.BlobMime, SHA256: n.BlobSha256,
		UpdatedAt: n.UpdatedAt.Time.Format(time.RFC3339),
	}
	if n.Kind == "folder" {
		out.SubtreeBytes, out.SubtreeCount, out.StatsStale = &n.SubtreeBytes, &n.SubtreeCount, &n.StatsStale
	}
	return out
}

func nodeFromSearch(n store.SearchNodesRow) NodeOutput {
	out := NodeOutput{
		ID: n.ID.String(), ParentID: idString(n.ParentID), Name: n.Name, Kind: n.Kind,
		Size: n.BlobSize, Mime: n.BlobMime, SHA256: n.BlobSha256,
		UpdatedAt: n.UpdatedAt.Time.Format(time.RFC3339),
	}
	if n.Kind == "folder" {
		out.SubtreeBytes, out.SubtreeCount, out.StatsStale = &n.SubtreeBytes, &n.SubtreeCount, &n.StatsStale
	}
	return out
}

type ListFilesInput struct {
	Path     *string `json:"path,omitempty" jsonschema:"absolute folder path instead of parent_id"`
	ParentID *string `json:"parent_id,omitempty" jsonschema:"folder node ID; omit for root"`
	Cursor   *string `json:"cursor,omitempty" jsonschema:"cursor returned by the previous call"`
	Order    string  `json:"order,omitempty" jsonschema:"sort order: name, size, or updated_at"`
	Desc     bool    `json:"desc,omitempty" jsonschema:"sort descending"`
}

type ListFilesOutput struct {
	Items      []NodeOutput `json:"items"`
	NextCursor *string      `json:"next_cursor,omitempty"`
	Total      int64        `json:"total"`
}

func (s *Server) listFiles(ctx context.Context, _ *mcp.CallToolRequest, in ListFilesInput) (*mcp.CallToolResult, ListFilesOutput, error) {
	p, err := principal(ctx, "files:read")
	if err != nil {
		return nil, ListFilesOutput{}, err
	}
	parentID, err := s.parentByPath(ctx, p.UserID, in.ParentID, in.Path)
	if err != nil {
		return nil, ListFilesOutput{}, err
	}
	order := strings.ToUpper(in.Order)
	if order == "" {
		order = "NAME"
	}
	if order != "NAME" && order != "SIZE" && order != "UPDATED_AT" {
		return nil, ListFilesOutput{}, &service.Error{Code: "INVALID_INPUT", Message: "order 必须是 name、size 或 updated_at"}
	}
	page, err := s.nodes.Children(ctx, p.UserID, parentID, in.Cursor, order, in.Desc)
	if err != nil {
		return nil, ListFilesOutput{}, err
	}
	out := ListFilesOutput{Items: make([]NodeOutput, 0, len(page.Items)), NextCursor: page.NextCursor, Total: page.Total}
	for _, item := range page.Items {
		out.Items = append(out.Items, nodeFromList(item))
	}
	return nil, out, nil
}

type SearchFilesInput struct {
	Query  string  `json:"query" jsonschema:"substring to search for in file and folder names"`
	Cursor *string `json:"cursor,omitempty" jsonschema:"cursor returned by the previous call"`
}

type SearchFilesOutput = ListFilesOutput

func (s *Server) searchFiles(ctx context.Context, _ *mcp.CallToolRequest, in SearchFilesInput) (*mcp.CallToolResult, SearchFilesOutput, error) {
	p, err := principal(ctx, "files:read")
	if err != nil {
		return nil, SearchFilesOutput{}, err
	}
	if p.RootID != nil {
		page, err := s.nodes.SearchInSubtree(ctx, *p.RootID, in.Query, in.Cursor)
		if err != nil {
			return nil, SearchFilesOutput{}, err
		}
		out := SearchFilesOutput{Items: make([]NodeOutput, 0, len(page.Items)), Total: page.Total, NextCursor: page.NextCursor}
		for _, n := range page.Items {
			item := nodeFromSearch(store.SearchNodesRow(n))
			item.Path = s.pathOf(ctx, p, n.ID)
			out.Items = append(out.Items, item)
		}
		return nil, out, nil
	}
	page, err := s.nodes.Search(ctx, p.UserID, in.Query, in.Cursor)
	if err != nil {
		return nil, SearchFilesOutput{}, err
	}
	out := SearchFilesOutput{Items: make([]NodeOutput, 0, len(page.Items)), NextCursor: page.NextCursor, Total: page.Total}
	for _, item := range page.Items {
		n := nodeFromSearch(item)
		n.Path = s.pathOf(ctx, p, item.ID)
		out.Items = append(out.Items, n)
	}
	return nil, out, nil
}

type NodeIDInput struct {
	Path   *string `json:"path,omitempty" jsonschema:"absolute node path instead of node_id"`
	NodeID string  `json:"node_id,omitempty" jsonschema:"Gopan node UUID"`
}

func (s *Server) getFileInfo(ctx context.Context, _ *mcp.CallToolRequest, in NodeIDInput) (*mcp.CallToolResult, NodeOutput, error) {
	p, err := principal(ctx, "files:read")
	if err != nil {
		return nil, NodeOutput{}, err
	}
	id, err := s.nodeByPath(ctx, p.UserID, in.NodeID, in.Path)
	if err != nil {
		return nil, NodeOutput{}, err
	}
	row, err := s.uploads.NodeInfo(ctx, p.UserID, id)
	if err != nil {
		return nil, NodeOutput{}, err
	}
	out := nodeFromInfo(row)
	out.Path = s.pathOf(ctx, p, id)
	return nil, out, nil
}

// pathOf 节点的路径;有目录范围时从范围的根算(范围外的结构不给看),算不出来返回 nil。
func (s *Server) pathOf(ctx context.Context, p *service.MCPPrincipal, id uuid.UUID) *string {
	abs, err := s.nodes.Path(ctx, p.UserID, id)
	if err != nil {
		return nil
	}
	if p.RootID == nil {
		return &abs
	}
	base, err := s.nodes.Path(ctx, p.UserID, *p.RootID)
	if err != nil {
		return nil
	}
	if abs == base {
		root := "/"
		return &root
	}
	if rest, ok := strings.CutPrefix(abs, strings.TrimRight(base, "/")+"/"); ok {
		rel := "/" + rest
		return &rel
	}
	return nil
}

func nodeFromInfo(row store.GetNodeWithBlobRow) NodeOutput {
	out := NodeOutput{
		ID: row.ID.String(), ParentID: idString(row.ParentID), Name: row.Name, Kind: row.Kind,
		Size: row.BlobSize, Mime: row.BlobMime, SHA256: row.BlobSha256,
		UpdatedAt: row.UpdatedAt.Time.Format(time.RFC3339),
	}
	if row.Kind == "folder" {
		out.SubtreeBytes, out.SubtreeCount, out.StatsStale = &row.SubtreeBytes, &row.SubtreeCount, &row.StatsStale
	}
	return out
}

type ReadTextInput struct {
	Path     *string `json:"path,omitempty" jsonschema:"absolute node path instead of node_id"`
	NodeID   string  `json:"node_id,omitempty" jsonschema:"text file node UUID"`
	Offset   int64   `json:"offset,omitempty" jsonschema:"byte offset, default 0"`
	MaxBytes int64   `json:"max_bytes,omitempty" jsonschema:"maximum bytes to return, default and maximum 65536"`
}

type ReadTextOutput struct {
	Text       string `json:"text"`
	Offset     int64  `json:"offset"`
	NextOffset int64  `json:"next_offset"`
	EOF        bool   `json:"eof"`
	// 整个文件的 sha256:write_text_file 覆盖时带上它(base_sha256)
	SHA256 string `json:"sha256,omitempty"`
}

func (s *Server) readTextFile(ctx context.Context, _ *mcp.CallToolRequest, in ReadTextInput) (*mcp.CallToolResult, ReadTextOutput, error) {
	p, err := principal(ctx, "files:download")
	if err != nil {
		return nil, ReadTextOutput{}, err
	}
	id, err := s.nodeByPath(ctx, p.UserID, in.NodeID, in.Path)
	if err != nil {
		return nil, ReadTextOutput{}, err
	}
	if in.MaxBytes == 0 {
		in.MaxBytes = 64 << 10
	}
	text, eof, err := s.uploads.ReadText(ctx, p.UserID, id, in.Offset, in.MaxBytes)
	if err != nil {
		return nil, ReadTextOutput{}, err
	}
	out := ReadTextOutput{Text: text, Offset: in.Offset, NextOffset: in.Offset + int64(len([]byte(text))), EOF: eof}
	if row, err := s.uploads.NodeInfo(ctx, p.UserID, id); err == nil && row.BlobSha256 != nil {
		out.SHA256 = *row.BlobSha256
	}
	return nil, out, nil
}

type CreateFolderInput struct {
	ParentPath     *string `json:"parent_path,omitempty" jsonschema:"absolute parent folder path instead of parent_id"`
	IdempotencyKey string  `json:"idempotency_key,omitempty" jsonschema:"stable retry key, maximum 128 bytes"`
	ParentID       *string `json:"parent_id,omitempty" jsonschema:"parent folder UUID; omit for root"`
	Name           string  `json:"name" jsonschema:"new folder name"`
}

func (s *Server) createFolder(ctx context.Context, _ *mcp.CallToolRequest, in CreateFolderInput) (*mcp.CallToolResult, NodeOutput, error) {
	p, err := principal(ctx, "files:write")
	if err != nil {
		return nil, NodeOutput{}, err
	}
	parentID, err := s.parentByPath(ctx, p.UserID, in.ParentID, in.ParentPath)
	if err != nil {
		return nil, NodeOutput{}, err
	}
	node, err := s.nodes.CreateFolder(ctx, p.UserID, parentID, in.Name)
	return nil, nodeFromStore(node), err
}

type RenameInput struct {
	Path           *string `json:"path,omitempty" jsonschema:"absolute node path instead of node_id"`
	IdempotencyKey string  `json:"idempotency_key,omitempty" jsonschema:"stable retry key, maximum 128 bytes"`
	NodeID         string  `json:"node_id,omitempty" jsonschema:"node UUID"`
	Name           string  `json:"name" jsonschema:"new file or folder name"`
}

func (s *Server) renameNode(ctx context.Context, _ *mcp.CallToolRequest, in RenameInput) (*mcp.CallToolResult, NodeOutput, error) {
	p, err := principal(ctx, "files:write")
	if err != nil {
		return nil, NodeOutput{}, err
	}
	id, err := s.nodeByPath(ctx, p.UserID, in.NodeID, in.Path)
	if err != nil {
		return nil, NodeOutput{}, err
	}
	if p.CredentialType == service.CredentialAssistant { // 无人值守的助手改名要「自动改名」生效(doc/52)
		if err := s.nodes.CheckAssistantRename(ctx, p.UserID, p.Conversation); err != nil {
			return nil, NodeOutput{}, err
		}
	}
	node, err := s.nodes.Rename(ctx, p.UserID, id, in.Name)
	return nil, nodeFromStore(node), err
}

type MoveCopyInput struct {
	TargetPath     *string  `json:"target_path,omitempty" jsonschema:"absolute destination folder path instead of target_folder_id"`
	IdempotencyKey string   `json:"idempotency_key,omitempty" jsonschema:"stable retry key, maximum 128 bytes"`
	NodeIDs        []string `json:"node_ids" jsonschema:"node UUIDs to process"`
	TargetFolderID *string  `json:"target_folder_id,omitempty" jsonschema:"destination folder UUID; omit for root"`
}

type NodesOutput struct {
	Items []NodeOutput `json:"items"`
}

func (s *Server) moveNodes(ctx context.Context, _ *mcp.CallToolRequest, in MoveCopyInput) (*mcp.CallToolResult, NodesOutput, error) {
	return s.moveOrCopy(ctx, in, false)
}

func (s *Server) copyNodes(ctx context.Context, _ *mcp.CallToolRequest, in MoveCopyInput) (*mcp.CallToolResult, NodesOutput, error) {
	return s.moveOrCopy(ctx, in, true)
}

func (s *Server) moveOrCopy(ctx context.Context, in MoveCopyInput, copyMode bool) (*mcp.CallToolResult, NodesOutput, error) {
	p, err := principal(ctx, "files:write")
	if err != nil {
		return nil, NodesOutput{}, err
	}
	ids, err := parseIDs(in.NodeIDs)
	if err != nil {
		return nil, NodesOutput{}, err
	}
	target, err := s.parentByPath(ctx, p.UserID, in.TargetFolderID, in.TargetPath)
	if err != nil {
		return nil, NodesOutput{}, err
	}
	var nodes []store.Node
	if copyMode {
		nodes, err = s.nodes.Copy(ctx, p.UserID, ids, target)
	} else {
		nodes, err = s.nodes.Move(ctx, p.UserID, ids, target)
	}
	if err != nil {
		return nil, NodesOutput{}, err
	}
	out := NodesOutput{Items: make([]NodeOutput, 0, len(nodes))}
	for _, node := range nodes {
		out.Items = append(out.Items, nodeFromStore(node))
	}
	return nil, out, nil
}

type NodeIDsInput struct {
	IdempotencyKey string   `json:"idempotency_key,omitempty" jsonschema:"stable retry key, maximum 128 bytes"`
	NodeIDs        []string `json:"node_ids" jsonschema:"node UUIDs to process"`
}

type SuccessOutput struct {
	Success bool `json:"success"`
}

func (s *Server) trashNodes(ctx context.Context, _ *mcp.CallToolRequest, in NodeIDsInput) (*mcp.CallToolResult, SuccessOutput, error) {
	p, err := principal(ctx, "files:delete")
	if err != nil {
		return nil, SuccessOutput{}, err
	}
	ids, err := parseIDs(in.NodeIDs)
	if err != nil {
		return nil, SuccessOutput{}, err
	}
	err = s.nodes.Delete(ctx, p.UserID, ids)
	return nil, SuccessOutput{Success: err == nil}, err
}

func (s *Server) restoreNodes(ctx context.Context, _ *mcp.CallToolRequest, in NodeIDsInput) (*mcp.CallToolResult, NodesOutput, error) {
	p, err := principal(ctx, "files:delete")
	if err != nil {
		return nil, NodesOutput{}, err
	}
	ids, err := parseIDs(in.NodeIDs)
	if err != nil {
		return nil, NodesOutput{}, err
	}
	nodes, err := s.nodes.Restore(ctx, p.UserID, ids)
	if err != nil {
		return nil, NodesOutput{}, err
	}
	out := NodesOutput{Items: make([]NodeOutput, 0, len(nodes))}
	for _, node := range nodes {
		out.Items = append(out.Items, nodeFromStore(node))
	}
	return nil, out, nil
}

type PrepareUploadInput struct {
	ParentPath     *string `json:"parent_path,omitempty" jsonschema:"absolute parent folder path instead of parent_id"`
	ParentID       *string `json:"parent_id,omitempty" jsonschema:"destination folder UUID; omit for root"`
	Name           string  `json:"name" jsonschema:"target file name"`
	Size           int64   `json:"size" jsonschema:"file size in bytes"`
	ContentType    string  `json:"content_type,omitempty" jsonschema:"MIME type"`
	SHA256         *string `json:"sha256,omitempty" jsonschema:"optional lowercase SHA-256; enables instant upload"`
	Transport      string  `json:"transport,omitempty" jsonschema:"auto, single_put, or multipart"`
	IdempotencyKey *string `json:"idempotency_key,omitempty" jsonschema:"stable retry key, maximum 128 characters"`
}

type PartURL struct {
	PartNumber int    `json:"part_number"`
	URL        string `json:"url"`
}

type UploadOutput struct {
	Mode          string      `json:"mode"`
	UploadID      string      `json:"upload_id,omitempty"`
	Status        string      `json:"status"`
	Node          *NodeOutput `json:"node,omitempty"`
	PutURL        string      `json:"put_url,omitempty"`
	PartSize      int32       `json:"part_size,omitempty"`
	TotalParts    int         `json:"total_parts,omitempty"`
	PartURLs      []PartURL   `json:"part_urls,omitempty"`
	UploadedParts []int       `json:"uploaded_parts,omitempty"`
	ExpiresAt     string      `json:"expires_at,omitempty"`
	SHA256        *string     `json:"sha256,omitempty"`
	Failure       *string     `json:"failure,omitempty"`
}

func uploadOutput(init *service.AgentUploadInit) UploadOutput {
	if init.Node != nil {
		node := nodeFromStore(*init.Node)
		return UploadOutput{Mode: "instant", Status: "ready", Node: &node}
	}
	return transferOutput(init.Mode, init.Transfer)
}

// transferResult 在 transferOutput 之上把已落盘的节点换成完整信息(updated_at、大小、sha256 等);
// 节点查不到(刚被删)时保留会话里的最小信息。
func (s *Server) transferResult(ctx context.Context, owner uuid.UUID, view *service.AgentTransferView) UploadOutput {
	out := transferOutput(view.Session.Transport, view)
	if view.Session.NodeID != nil {
		if row, err := s.uploads.NodeInfo(ctx, owner, *view.Session.NodeID); err == nil {
			node := nodeFromInfo(row)
			out.Node = &node
		}
	}
	return out
}

func transferOutput(mode string, view *service.AgentTransferView) UploadOutput {
	sess := view.Session
	out := UploadOutput{
		Mode: mode, UploadID: sess.ID.String(), Status: sess.Status, PutURL: view.PutURL,
		PartSize: sess.PartSize, TotalParts: view.TotalParts, UploadedParts: view.UploadedParts,
		ExpiresAt: sess.ExpiresAt.Time.Format(time.RFC3339), SHA256: sess.ComputedSha256, Failure: sess.FailReason,
	}
	numbers := make([]int, 0, len(view.PartURLs))
	for number := range view.PartURLs {
		numbers = append(numbers, number)
	}
	sort.Ints(numbers)
	for _, number := range numbers {
		out.PartURLs = append(out.PartURLs, PartURL{PartNumber: number, URL: view.PartURLs[number]})
	}
	if sess.NodeID != nil {
		node := NodeOutput{ID: sess.NodeID.String(), Name: sess.TargetName, Kind: "file"}
		out.Node = &node
	}
	return out
}

func (s *Server) prepareUpload(ctx context.Context, _ *mcp.CallToolRequest, in PrepareUploadInput) (*mcp.CallToolResult, UploadOutput, error) {
	p, err := principal(ctx, "files:upload")
	if err != nil {
		return nil, UploadOutput{}, err
	}
	parent, err := s.parentByPath(ctx, p.UserID, in.ParentID, in.ParentPath)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	init, err := s.uploads.PrepareAgentUpload(ctx, p.UserID, parent, in.Name, in.Size, in.ContentType, in.SHA256, in.Transport, in.IdempotencyKey)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	if p.RootID != nil {
		if init.Node != nil {
			err = s.nodes.CheckMCPNode(ctx, p, init.Node.ID, true)
		} else {
			err = s.nodes.CheckMCPUpload(ctx, p, init.Transfer.Session.ID)
		}
		if err != nil {
			return nil, UploadOutput{}, err
		}
	}
	out := uploadOutput(init)
	if init.Node == nil && init.Transfer.Session.NodeID != nil {
		out = s.transferResult(ctx, p.UserID, init.Transfer) // 幂等键命中了已完成的会话
	}
	return nil, out, nil
}

type UploadPartsInput struct {
	UploadID  string `json:"upload_id" jsonschema:"upload UUID returned by prepare_upload"`
	FirstPart int    `json:"first_part,omitempty" jsonschema:"first part number, default 1"`
	Limit     int    `json:"limit,omitempty" jsonschema:"number of part URLs, maximum 100"`
}

func (s *Server) getUploadParts(ctx context.Context, _ *mcp.CallToolRequest, in UploadPartsInput) (*mcp.CallToolResult, UploadOutput, error) {
	p, err := principal(ctx, "files:upload")
	if err != nil {
		return nil, UploadOutput{}, err
	}
	id, err := parseID(in.UploadID)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	view, err := s.uploads.AgentTransfer(ctx, p.UserID, id, in.FirstPart, in.Limit)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	return nil, s.transferResult(ctx, p.UserID, view), nil
}

func (s *Server) completeUpload(ctx context.Context, _ *mcp.CallToolRequest, in UploadPartsInput) (*mcp.CallToolResult, UploadOutput, error) {
	p, err := principal(ctx, "files:upload")
	if err != nil {
		return nil, UploadOutput{}, err
	}
	id, err := parseID(in.UploadID)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	if _, err := s.uploads.CompleteAgentTransfer(ctx, p.UserID, id); err != nil {
		return nil, UploadOutput{}, err
	}
	view, err := s.uploads.AgentTransfer(ctx, p.UserID, id, 1, 1)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	return nil, s.transferResult(ctx, p.UserID, view), nil
}

func (s *Server) getUploadStatus(ctx context.Context, _ *mcp.CallToolRequest, in UploadPartsInput) (*mcp.CallToolResult, UploadOutput, error) {
	p, err := principal(ctx, "files:upload")
	if err != nil {
		return nil, UploadOutput{}, err
	}
	id, err := parseID(in.UploadID)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	view, err := s.uploads.AgentTransfer(ctx, p.UserID, id, 1, 1)
	if err != nil {
		return nil, UploadOutput{}, err
	}
	return nil, s.transferResult(ctx, p.UserID, view), nil
}

func (s *Server) abortUpload(ctx context.Context, _ *mcp.CallToolRequest, in UploadPartsInput) (*mcp.CallToolResult, SuccessOutput, error) {
	p, err := principal(ctx, "files:upload")
	if err != nil {
		return nil, SuccessOutput{}, err
	}
	id, err := parseID(in.UploadID)
	if err != nil {
		return nil, SuccessOutput{}, err
	}
	err = s.uploads.AbortAgentTransfer(ctx, p.UserID, id)
	return nil, SuccessOutput{Success: err == nil}, err
}

type DownloadOutput struct {
	Method      string `json:"method"`
	URL         string `json:"url"`
	Filename    string `json:"filename"`
	Size        int64  `json:"size"`
	ContentType string `json:"content_type"`
	Archive     bool   `json:"archive"`
	ExpiresIn   int64  `json:"expires_in_seconds"`
}

type PrepareDownloadInput struct {
	Paths   []string `json:"paths,omitempty" jsonschema:"absolute file or folder paths instead of node_id/node_ids"`
	NodeID  *string  `json:"node_id,omitempty" jsonschema:"single node UUID; use node_ids for a batch"`
	NodeIDs []string `json:"node_ids,omitempty" jsonschema:"one or more file or folder UUIDs"`
}

func (s *Server) prepareDownload(ctx context.Context, _ *mcp.CallToolRequest, in PrepareDownloadInput) (*mcp.CallToolResult, DownloadOutput, error) {
	p, err := principal(ctx, "files:download")
	if err != nil {
		return nil, DownloadOutput{}, err
	}
	rawIDs := append([]string(nil), in.NodeIDs...)
	if len(in.Paths) > 0 {
		if in.NodeID != nil || len(in.NodeIDs) > 0 {
			return nil, DownloadOutput{}, &service.Error{Code: "INVALID_INPUT", Message: "paths 与节点 ID 不能同时提供"}
		}
		if len(in.Paths) > 100 {
			return nil, DownloadOutput{}, &service.Error{Code: "INVALID_INPUT", Message: "最多 100 个路径"}
		}
		for _, path := range in.Paths {
			id, err := s.nodeByPath(ctx, p.UserID, "", &path)
			if err != nil {
				return nil, DownloadOutput{}, err
			}
			rawIDs = append(rawIDs, id.String())
		}
	}
	if in.NodeID != nil && *in.NodeID != "" {
		rawIDs = append(rawIDs, *in.NodeID)
	}
	ids, err := parseIDs(rawIDs)
	if err != nil {
		return nil, DownloadOutput{}, err
	}
	if len(ids) == 1 {
		info, err := s.uploads.NodeInfo(ctx, p.UserID, ids[0])
		if err != nil {
			return nil, DownloadOutput{}, err
		}
		if info.Kind == "file" && info.BlobSize != nil {
			u, err := s.uploads.DownloadURL(ctx, p.UserID, ids[0])
			if err != nil {
				return nil, DownloadOutput{}, err
			}
			contentType := "application/octet-stream"
			if info.BlobMime != nil {
				contentType = *info.BlobMime
			}
			return nil, DownloadOutput{
				Method: "GET", URL: u, Filename: info.Name, Size: *info.BlobSize,
				ContentType: contentType, ExpiresIn: 15 * 60,
			}, nil
		}
	}
	ident := &service.Identity{UserID: p.UserID, Scope: service.ScopeUser}
	name, entries, err := s.packer.Collect(ctx, ident, ids)
	if err != nil {
		return nil, DownloadOutput{}, err
	}
	ticket, err := s.tickets.Issue(p.UserID, ids)
	if err != nil {
		return nil, DownloadOutput{}, err
	}
	base, _ := ctx.Value(baseURLKey{}).(string)
	return nil, DownloadOutput{
		Method: "GET", URL: base + "/mcp-download/" + url.PathEscape(ticket), Filename: name,
		Size: service.PackEntriesSize(entries), ContentType: "application/zip", Archive: true, ExpiresIn: 10 * 60,
	}, nil
}

func (s *Server) registerTools(server *mcp.Server) {
	s.registerControlTools(server)
	s.registerContentTools(server)
	s.registerFileTools(server)
	s.registerJobTools(server)
	s.registerArchiveTools(server)
	s.registerLinkTools(server)
	s.registerV35Tools(server)
	s.registerDigestTools(server)
	addTool(s, server, &mcp.Tool{Name: "wait_upload", Description: "Wait up to 25 seconds for an upload to become ready, failed, or aborted. On timeout returns latest status; repeat if nonterminal. Use this after complete_upload instead of calling get_upload_status in a loop."}, s.waitUpload)
	addTool(s, server, &mcp.Tool{Name: "resolve_path", Description: "Resolve an absolute, case-sensitive Gopan path to a node ID. / is the virtual root."}, s.resolvePath)
	addTool(s, server, &mcp.Tool{Name: "create_directories", Description: "Atomically create missing parent directories; reuse existing directories. Supports persistent idempotency."}, mutation(s, "create_directories", "files:write", (*Server).createDirectories))
	addTool(s, server, &mcp.Tool{Name: "list_trash", Description: "List recoverable trash with deletion times and cursor pagination. Use returned IDs with restore_nodes or batch_nodes."}, s.listTrash)
	addTool(s, server, &mcp.Tool{Name: "batch_nodes", Description: "Move, copy, trash, or restore up to 100 nodes with individual success/error results. Unlike move_nodes, copy_nodes, trash_nodes and restore_nodes, which are all-or-nothing, each item here succeeds or fails on its own. dry_run simulates then rolls back; preview IDs are not usable. idempotency_key replays the original entire result; use a new key to retry failed items."}, s.batchMutation)
	addTool(s, server, &mcp.Tool{Name: "list_files", Description: "List the direct children (files and folders) of one folder, up to 200 per page, sorted by name (default), size or updated_at. Identify the folder by parent_id or absolute path; omit both for the root. Each item has id, kind, size, mime and updated_at; the result also has total and next_cursor, which you pass back as cursor for the next page. Does not recurse: to find items anywhere in the drive use search_files (by name) or search_file_contents (by text inside files). Requires files:read."}, s.listFiles)
	addTool(s, server, &mcp.Tool{Name: "search_files", Description: "Find files and folders anywhere in the drive (or inside the credential's folder scope) whose name contains the query, case-insensitive. Returns up to 200 matches per page with id, kind, size and path, plus next_cursor to continue. Matches names only: to search the text inside PDFs, Office files and text files use search_file_contents; to list one folder use list_files. Requires files:read."}, s.searchFiles)
	addTool(s, server, &mcp.Tool{Name: "get_file_info", Description: "Get metadata for one file or folder, identified by node_id or absolute path: id, parent_id, name, kind, size, MIME type, SHA-256, path and updated_at. Folders also report subtree_bytes and subtree_count (stats_stale is true while they are being recalculated). Read-only and cheap. To read contents use read_text_file or read_document_text; to download use prepare_download. Requires files:read."}, s.getFileInfo)
	addTool(s, server, &mcp.Tool{Name: "read_text_file", Description: "Read raw UTF-8 text from a plain-text or code file (Markdown, CSV, JSON, source code), up to 64 KiB per call starting at a byte offset; call again with a larger offset to read further. Does not load binary content into context. For PDF and Office documents use read_document_text, which reads their extracted text; for images use view_image. Requires files:download."}, s.readTextFile)
	addTool(s, server, &mcp.Tool{Name: "create_folder", Description: "Create one new folder inside parent_id or parent_path (omit both for the root). If a sibling with the same name already exists, the new folder gets a numbered name instead of failing; the returned node shows the name actually used. To create a whole nested path in one call, reusing folders that already exist, use create_directories. Requires files:write; pass idempotency_key to make retries safe."}, mutation(s, "create_folder", "files:write", (*Server).createFolder))
	addTool(s, server, &mcp.Tool{Name: "rename_node", Description: "Rename one file or folder in place (it stays in the same folder), identified by node_id or absolute path. Fails with NAME_CONFLICT if a sibling already has the new name, and with NOT_FOUND for items in the trash. Returns the updated node. To put it in another folder use move_nodes; to rename many items, call this once per item. Requires files:write; pass idempotency_key to make retries safe."}, mutation(s, "rename_node", "files:write", (*Server).renameNode))
	addTool(s, server, &mcp.Tool{Name: "move_nodes", Description: "Move one or more files or folders into a destination folder (target_folder_id or target_path; omit both for the root). All-or-nothing: if any item fails (NAME_CONFLICT when the destination already has that name, CYCLIC_MOVE when a folder would move into itself), nothing is moved. Returns the moved nodes. For per-item results or a dry-run preview, use batch_nodes. Requires files:write; pass idempotency_key to make retries safe."}, mutation(s, "move_nodes", "files:write", (*Server).moveNodes))
	addTool(s, server, &mcp.Tool{Name: "copy_nodes", Description: "Copy one or more files or folders (folders recursively) into a destination folder (target_folder_id or target_path; omit both for the root). Content is deduplicated, so no bytes are re-uploaded, but copies count toward the user's quota and fail with QUOTA_EXCEEDED when it would be exceeded. All-or-nothing; returns the new nodes. For per-item results or a dry-run preview, use batch_nodes. Requires files:write; pass idempotency_key to make retries safe."}, mutation(s, "copy_nodes", "files:write", (*Server).copyNodes))
	addTool(s, server, &mcp.Tool{Name: "trash_nodes", Description: "Move one or more files or folders, with everything inside them, to the trash. Nothing is permanently deleted: items stay listed in list_trash and recoverable with restore_nodes until the retention period ends (30 days by default), and the user can also undo the change from the app's activity log. All-or-nothing; returns success. For per-item results or a dry-run preview, use batch_nodes. Requires files:delete; pass idempotency_key to make retries safe."}, mutation(s, "trash_nodes", "files:delete", (*Server).trashNodes))
	addTool(s, server, &mcp.Tool{Name: "restore_nodes", Description: "Restore one or more items from the trash to their original folders, using IDs from list_trash. If an item with the same name now exists there, the restored item is renamed rather than overwriting it. Returns the restored nodes. All-or-nothing; for per-item results use batch_nodes. Requires files:delete; pass idempotency_key to make retries safe."}, mutation(s, "restore_nodes", "files:delete", (*Server).restoreNodes))
	addTool(s, server, &mcp.Tool{Name: "prepare_upload", Description: "Create a direct upload target. Optional SHA-256 enables instant upload; bytes must be sent by the agent using another HTTP-capable tool."}, s.prepareUpload)
	addTool(s, server, &mcp.Tool{Name: "get_upload_parts", Description: "For an upload created by prepare_upload: report which parts the storage has already received (uploaded_parts) and issue fresh presigned PUT URLs for a range of parts (first_part, up to 100 per call). Use it to resume an interrupted upload, to get URLs beyond the first batch, or to replace expired URLs. File bytes are sent by your own HTTP client to those URLs, never through MCP. Requires files:upload."}, s.getUploadParts)
	addTool(s, server, &mcp.Tool{Name: "complete_upload", Description: "Declare a direct upload complete and start server-side hashing, verification, deduplication, and commit."}, s.completeUpload)
	addTool(s, server, &mcp.Tool{Name: "get_upload_status", Description: "Return the current status of an upload once, without waiting: uploading, completing, finalizing, processing or verifying while in progress; ready (with the new node), failed (with failure) or aborted when finished. To wait for completion after complete_upload, use wait_upload instead of calling this repeatedly. Requires files:upload."}, s.getUploadStatus)
	addTool(s, server, &mcp.Tool{Name: "abort_upload", Description: "Cancel an upload created by prepare_upload: stop accepting parts and delete any staged data, so nothing is added to the drive. Use it when the user cancels or the local file changed; to continue an interrupted upload instead, use get_upload_parts. Returns success. Requires files:upload."}, s.abortUpload)
	addTool(s, server, &mcp.Tool{Name: "prepare_download", Description: "Create a short-lived direct GET URL for one file, or a restricted ZIP ticket for folders and multiple nodes."}, s.prepareDownload)
	addTool(s, server, &mcp.Tool{Name: "chat_send", Description: "Send a text message or a saved file node to the account's file-transfer conversation ('我的设备'). node_id must be a node already saved by this account."}, mutation(s, "chat_send", "chat:write", (*Server).chatSend))
	addTool(s, server, &mcp.Tool{Name: "chat_list", Description: "List recent messages in the '我的设备' conversation, oldest first, with optional before_id cursor."}, s.chatList)
}
