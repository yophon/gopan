package service

import (
	"context"
	"errors"
	"io"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yophon/gopan/server/internal/objstore"
	"github.com/yophon/gopan/server/internal/store"
)

const maxActiveSessions = 20

var sha256Re = regexp.MustCompile(`^[0-9a-f]{64}$`)

type Uploads struct {
	pool interface {
		Begin(context.Context) (pgx.Tx, error)
	}
	q        *store.Queries
	obj      *objstore.Store
	nodes    *Nodes
	partSize int64
	ttl      time.Duration
	enqueue  func(ctx context.Context, kind string, blobID uuid.UUID) // worker 注入
	notify   *Notifier
	// 同名覆盖时每个文件最多留几份旧内容(doc/24);0 = 不留,覆盖即丢(测试默认)
	versionKeep int
	// pdftoppm 的路径(助手看 PDF 第一页,doc/35);空 = 不渲染
	pdftoppm string
}

func NewUploads(pool *pgxpool.Pool, obj *objstore.Store, nodes *Nodes, partSize int64, ttl time.Duration) *Uploads {
	return &Uploads{
		pool: pool, q: store.New(pool), obj: obj, nodes: nodes,
		partSize: partSize, ttl: ttl,
		enqueue: func(context.Context, string, uuid.UUID) {},
	}
}

// SetVersionKeep 同名覆盖时的历史版本保留个数(见 VersionPolicy)。
func (s *Uploads) SetVersionKeep(n int) { s.versionKeep = n }

// SetEnqueue 由 worker 包在启动时注入,避免 service ↔ worker 循环依赖。
func (s *Uploads) SetEnqueue(fn func(ctx context.Context, kind string, blobID uuid.UUID)) {
	s.enqueue = fn
}

type InitResult struct {
	Instant bool
	Node    *store.Node
	Session *SessionView
}

type SessionView struct {
	Session  store.UploadSession
	PartURLs map[int]string // 缺失分片号 → 预签名 PUT
	Uploaded []int          // 已完成分片号
}

func (s *Uploads) Init(ctx context.Context, owner uuid.UUID, parentID *uuid.UUID, name, sha string, size int64) (*InitResult, error) {
	return s.InitWith(ctx, owner, parentID, name, sha, size, false)
}

// InitWith 同 Init;replace = true 时目标位置有同名文件就覆盖它(旧内容进历史版本,doc/24),
// 而不是自动改名。同名的是文件夹时照旧改名。
func (s *Uploads) InitWith(ctx context.Context, owner uuid.UUID, parentID *uuid.UUID, name, sha string, size int64, replace bool) (*InitResult, error) {
	if !sha256Re.MatchString(sha) {
		return nil, errf("INVALID_INPUT", "sha256 必须是 64 位小写十六进制")
	}
	if size <= 0 || size > 1<<40 {
		return nil, errf("INVALID_INPUT", "文件大小非法")
	}
	if err := s.nodes.ensureFolder(ctx, owner, parentID); err != nil {
		return nil, err
	}
	orig := strings.TrimSpace(name) // 上传原名,自动改名之前(名称历史,doc/45)
	var target *store.Node          // 「替换」要覆盖的同名文件
	if replace {
		name = strings.TrimSpace(name)
		if err := validateName(name); err != nil {
			return nil, err
		}
		ex, err := s.q.GetActiveChildByName(ctx, store.GetActiveChildByNameParams{OwnerID: owner, ParentID: parentID, Name: name})
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if err == nil && ex.Kind == "file" {
			target = &ex
		}
	}
	if target == nil {
		var err error
		if name, err = s.nodes.cleanName(ctx, owner, parentID, name); err != nil {
			return nil, err
		}
	}

	// 配额(逻辑记账,秒传同样占额);覆盖按差额预检,定稿时再按是否留旧版本细算
	u, err := s.q.GetUserByID(ctx, owner)
	if err != nil {
		return nil, err
	}
	need := size
	if target != nil && target.BlobID != nil {
		if old, err := s.q.GetBlob(ctx, *target.BlobID); err == nil {
			need -= old.Size
		}
	}
	if u.UsedBytes+need > u.QuotaBytes {
		return nil, errf("QUOTA_EXCEEDED", "存储配额不足")
	}

	// 秒传:blob 已存在且通过服务端校验
	blob, err := s.q.GetBlobBySha256(ctx, sha)
	if err == nil && blob.Verified {
		if blob.Size != size {
			return nil, errf("INVALID_INPUT", "hash 与文件大小不匹配")
		}
		var n store.Node
		if target != nil {
			n, err = s.replaceBlob(ctx, owner, parentID, name, blob)
		} else {
			n, err = s.linkBlob(ctx, owner, parentID, name, orig, blob, false)
		}
		if err != nil {
			return nil, err
		}
		return &InitResult{Instant: true, Node: &n}, nil
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	// 常规:开 multipart 会话
	active, err := s.q.CountActiveSessions(ctx, owner)
	if err != nil {
		return nil, err
	}
	if active >= maxActiveSessions {
		return nil, errf("TOO_MANY_SESSIONS", "进行中的上传过多,先完成或取消一些")
	}
	id := uuid.Must(uuid.NewV7())
	key := "staging/browser/" + owner.String() + "/" + id.String()
	uploadID, err := s.obj.NewMultipart(ctx, key, mimeByName(name))
	if err != nil {
		return nil, err
	}
	sess, err := s.q.CreateUploadSession(ctx, store.CreateUploadSessionParams{
		ID: id, OwnerID: owner, ObjectKey: &key,
		Sha256: &sha, Size: size,
		TargetParent: parentID, TargetName: name,
		MinioUploadID: uploadID, PartSize: int32(s.partSize),
		ExpiresAt: tstz(time.Now().Add(s.ttl)), UploadName: &orig,
	})
	if err != nil {
		_ = s.obj.AbortMultipart(context.WithoutCancel(ctx), key, uploadID)
		return nil, err
	}
	// 定稿在 worker 里做,来源先记在会话上
	if err := s.q.SetUploadSessionActor(ctx, store.SetUploadSessionActorParams{ID: sess.ID, Actor: actorJSON(ctx)}); err != nil {
		_ = s.Abort(context.WithoutCancel(ctx), owner, id)
		return nil, err
	}
	if target != nil {
		if err := s.q.SetUploadSessionReplace(ctx, store.SetUploadSessionReplaceParams{ID: sess.ID, OwnerID: owner}); err != nil {
			_ = s.Abort(context.WithoutCancel(ctx), owner, id)
			return nil, err
		}
		sess.ReplaceExisting = true
	}
	view, err := s.sessionView(ctx, sess)
	if err != nil {
		_ = s.Abort(context.WithoutCancel(ctx), owner, id)
		return nil, err
	}
	return &InitResult{Session: view}, nil
}

// Session 断点续传入口:返回已传分片和缺失分片的新预签名。
func (s *Uploads) Session(ctx context.Context, owner, id uuid.UUID) (*SessionView, error) {
	sess, err := s.q.GetUploadSession(ctx, store.GetUploadSessionParams{ID: id, OwnerID: owner})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if sess.Status != "uploading" {
		return &SessionView{Session: sess}, nil
	}
	return s.sessionView(ctx, sess)
}

func (s *Uploads) sessionView(ctx context.Context, sess store.UploadSession) (*SessionView, error) {
	if sess.ObjectKey == nil || time.Now().After(sess.ExpiresAt.Time) {
		return nil, errf("UPLOAD_EXPIRED", "上传会话已过期或需要重新上传")
	}
	key := *sess.ObjectKey
	done, err := s.obj.ListParts(ctx, key, sess.MinioUploadID)
	if err != nil {
		// S3 may have sealed the object before the DB transaction committed.
		// Keep this session resumable; Complete reconciles the sealed object.
		if _, statErr := s.obj.Stat(ctx, key); statErr == nil {
			return &SessionView{Session: sess}, nil
		}
		return nil, err
	}
	total := int((sess.Size + int64(sess.PartSize) - 1) / int64(sess.PartSize))
	urls := make(map[int]string)
	uploaded := make([]int, 0, len(done))
	for n := range done {
		uploaded = append(uploaded, n)
	}
	sort.Ints(uploaded)
	for n := 1; n <= total; n++ {
		if _, ok := done[n]; ok {
			continue
		}
		var u string
		if sess.RequestID != nil || sess.ShareID != nil {
			// 匿名访客:把这一片的长度签进去,拿到地址也只能传这么大
			u, err = s.obj.PresignPartSized(ctx, key, sess.MinioUploadID, n, partLen(sess, n))
		} else {
			u, err = s.obj.PresignPart(ctx, key, sess.MinioUploadID, n)
		}
		if err != nil {
			return nil, err
		}
		urls[n] = u
	}
	return &SessionView{Session: sess, PartURLs: urls, Uploaded: uploaded}, nil
}

// partLen 第 n 片(从 1 起)的字节数:末片是余数。
func partLen(sess store.UploadSession, n int) int64 {
	ps := int64(sess.PartSize)
	if rest := sess.Size - int64(n-1)*ps; rest < ps {
		return rest
	}
	return ps
}

// replaceBlob 秒传 +「替换」:同名文件还在就覆盖它,已经不在了就照常新建。
func (s *Uploads) replaceBlob(ctx context.Context, owner uuid.UUID, parentID *uuid.UUID, name string, blob store.Blob) (store.Node, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return store.Node{}, err
	}
	defer tx.Rollback(ctx)
	qtx := s.q.WithTx(tx)
	locked, err := qtx.GetUserByIDForUpdate(ctx, owner)
	if err != nil {
		return store.Node{}, err
	}
	existing, err := qtx.GetActiveChildByName(ctx, store.GetActiveChildByNameParams{OwnerID: owner, ParentID: parentID, Name: name})
	if errors.Is(err, pgx.ErrNoRows) {
		_ = tx.Rollback(ctx)
		return s.linkBlob(ctx, owner, parentID, name, name, blob, true) // 「替换」不自动改名,名字就是原名
	}
	if err != nil {
		return store.Node{}, err
	}
	res, err := overwriteFileTx(ctx, qtx, s.versionKeep, locked, existing, blob)
	if err != nil {
		return store.Node{}, err
	}
	if res.Changed {
		act := fileAct(OpOverwrite, res.Node, blob.Size)
		act.Detail.Version = res.Version
		if err := recordActs(ctx, qtx, owner, act); err != nil {
			return store.Node{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return store.Node{}, err
	}
	s.notify.CheckQuota(ctx, owner)
	return res.Node, nil
}

// repickName 名字是在锁住用户行之前挑的(开会话、准备秒传时):定稿时再看一眼,还空着就用它;
// 被占了(同一个文件夹同时上传同名文件)就从上传原名重新挑,原名不合法时从挑好的名字接着挑。
// 同一个人的上传定稿都先锁用户行,排着队走,所以这里挑到的名字不会被另一次定稿抢走。
func repickName(ctx context.Context, q *store.Queries, owner uuid.UUID, parent *uuid.UUID, chosen, orig string) (string, error) {
	taken, err := q.SiblingNameExists(ctx, store.SiblingNameExistsParams{OwnerID: owner, ParentID: parent, Name: chosen})
	if err != nil || !taken {
		return chosen, err
	}
	base := strings.TrimSpace(orig)
	if validateName(base) != nil {
		base = chosen
	}
	return freeName(ctx, q, owner, parent, base)
}

// linkBlob 秒传:只建引用。orig 是上传原名(自动改名之前,记进名称历史;空 = 不知道)。
// keepName:「替换」上传,名字不自动改(被占了照旧报 NAME_CONFLICT)。
func (s *Uploads) linkBlob(ctx context.Context, owner uuid.UUID, parentID *uuid.UUID, name, orig string, blob store.Blob, keepName bool) (store.Node, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return store.Node{}, err
	}
	defer tx.Rollback(ctx)
	qtx := s.q.WithTx(tx)
	locked, err := qtx.GetUserByIDForUpdate(ctx, owner)
	if err != nil {
		return store.Node{}, err
	}
	if locked.UsedBytes+blob.Size > locked.QuotaBytes {
		return store.Node{}, errf("QUOTA_EXCEEDED", "存储配额不足")
	}
	// 名字是加锁前挑的:同一个人同时秒传同名文件时,锁住用户行之后再挑一次
	if !keepName {
		if name, err = repickName(ctx, qtx, owner, parentID, name, orig); err != nil {
			return store.Node{}, err
		}
	}
	node, err := qtx.CreateNode(ctx, store.CreateNodeParams{
		ID: uuid.Must(uuid.NewV7()), OwnerID: owner, ParentID: parentID,
		Name: name, Kind: "file", BlobID: &blob.ID,
	})
	if isUniqueViolation(err) {
		return store.Node{}, errf("NAME_CONFLICT", "同名文件已存在")
	}
	if err != nil {
		return store.Node{}, err
	}
	if err := noteUploadName(ctx, qtx, node.ID, orig); err != nil {
		return store.Node{}, err
	}
	if err := qtx.IncrementBlobRef(ctx, blob.ID); err != nil {
		return store.Node{}, err
	}
	if err := qtx.AddUsedBytes(ctx, store.AddUsedBytesParams{ID: owner, UsedBytes: blob.Size}); err != nil {
		return store.Node{}, err
	}
	if err := qtx.MarkAncestorsStale(ctx, node.ID); err != nil {
		return store.Node{}, err
	}
	if err := attachChatMessage(ctx, qtx, owner, parentID, node.ID); err != nil {
		return store.Node{}, err
	}
	if err := recordActs(ctx, qtx, owner, fileAct(OpUpload, node, blob.Size)); err != nil {
		return store.Node{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return store.Node{}, err
	}
	s.notify.CheckQuota(ctx, owner)
	return node, nil
}

// CommitStreamed WebDAV 写入定稿:字节已流式转存到 tmpKey,sha/size 是服务端算的。
// 覆盖语义:目标已有同名文件 → 换 blob 指向,旧内容按保留策略留成历史版本(不进回收站;
// 每个文件有个数上限、到期清理,rclone sync 高频覆盖也不会无限堆积);同名文件夹 → 冲突报错。
// WebDAV/Agent 的新 blob 仍标 pending 并入队 verify_hash,通过后触发派生物。
// 浏览器则在独立 staging 上先校验,定稿见 browser_upload.go。
// orig 是上传原名(新建文件时记进名称历史,doc/45;空 = 不知道原名)。
func (s *Uploads) CommitStreamed(ctx context.Context, owner uuid.UUID, parentID *uuid.UUID, name, orig, sha string, size int64, tmpKey string) (*store.Node, error) {
	defer func() { _ = s.obj.Remove(context.WithoutCancel(ctx), tmpKey) }() // 成功失败都清临时对象

	if err := s.nodes.ensureFolder(ctx, owner, parentID); err != nil {
		return nil, err
	}
	if err := validateName(name); err != nil {
		return nil, err
	}
	existing, err := s.q.GetActiveChildByName(ctx, store.GetActiveChildByNameParams{
		OwnerID: owner, ParentID: parentID, Name: name,
	})
	overwrite := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if overwrite && existing.Kind != "file" {
		return nil, errf("NAME_CONFLICT", "同名文件夹已存在")
	}

	// 配额预检:覆盖按差额算
	var oldSize int64
	if overwrite && existing.BlobID != nil {
		old, err := s.q.GetBlob(ctx, *existing.BlobID)
		if err != nil {
			return nil, err
		}
		oldSize = old.Size
	}
	u, err := s.q.GetUserByID(ctx, owner)
	if err != nil {
		return nil, err
	}
	if u.UsedBytes+size-oldSize > u.QuotaBytes {
		return nil, errf("QUOTA_EXCEEDED", "存储配额不足")
	}

	// 对象定稿:内容寻址 key 不存在才拷贝(并发同 sha 拷贝同 key 同内容,无害)
	if _, err := s.q.GetBlobBySha256(ctx, sha); errors.Is(err, pgx.ErrNoRows) {
		if err := s.obj.Promote(ctx, objstore.BlobKey(sha), tmpKey, size, mimeByName(name)); err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	qtx := s.q.WithTx(tx)
	locked, err := qtx.GetUserByIDForUpdate(ctx, owner)
	if err != nil {
		return nil, err
	}
	if !overwrite && locked.UsedBytes+size > locked.QuotaBytes {
		return nil, errf("QUOTA_EXCEEDED", "存储配额不足")
	}

	blob, err := qtx.UpsertBlob(ctx, store.UpsertBlobParams{
		ID: uuid.Must(uuid.NewV7()), Sha256: sha, Size: size, Mime: mimeByName(name),
	})
	if err != nil {
		return nil, err
	}
	if blob.Size != size {
		return nil, errf("INVALID_INPUT", "同 hash 但大小不一致,拒绝")
	}

	var node store.Node
	if overwrite {
		res, err := overwriteFileTx(ctx, qtx, s.versionKeep, locked, existing, blob)
		if err != nil {
			return nil, err
		}
		node = res.Node
		// 内容没变的覆盖(rclone 重传同一个文件)不记
		if res.Changed {
			act := fileAct(OpOverwrite, node, size)
			act.Detail.Version = res.Version
			if err := recordActs(ctx, qtx, owner, act); err != nil {
				return nil, err
			}
		}
	} else {
		node, err = qtx.CreateNode(ctx, store.CreateNodeParams{
			ID: uuid.Must(uuid.NewV7()), OwnerID: owner, ParentID: parentID,
			Name: name, Kind: "file", BlobID: &blob.ID,
		})
		if isUniqueViolation(err) {
			return nil, errf("NAME_CONFLICT", "目标位置已有同名文件")
		}
		if err != nil {
			return nil, err
		}
		if err := noteUploadName(ctx, qtx, node.ID, orig); err != nil {
			return nil, err
		}
		if err := qtx.IncrementBlobRef(ctx, blob.ID); err != nil {
			return nil, err
		}
		if err := qtx.AddUsedBytes(ctx, store.AddUsedBytesParams{ID: owner, UsedBytes: size}); err != nil {
			return nil, err
		}
		if err := attachChatMessage(ctx, qtx, owner, parentID, node.ID); err != nil {
			return nil, err
		}
		if err := qtx.MarkAncestorsStale(ctx, node.ID); err != nil {
			return nil, err
		}
		if err := recordActs(ctx, qtx, owner, fileAct(OpUpload, node, size)); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	if !blob.Verified {
		s.enqueue(ctx, "verify_hash", blob.ID)
	}
	s.notify.CheckQuota(ctx, owner)
	return &node, nil
}

func (s *Uploads) setStatus(ctx context.Context, sess store.UploadSession, status, reason string) error {
	var rp *string
	if reason != "" {
		rp = &reason
	}
	return s.q.SetUploadSessionStatus(ctx, store.SetUploadSessionStatusParams{
		ID: sess.ID, OwnerID: sess.OwnerID, Status: status, FailReason: rp,
	})
}

// DownloadURL 给文件节点签下载地址。
func (s *Uploads) DownloadURL(ctx context.Context, owner, nodeID uuid.UUID) (string, error) {
	row, err := s.q.GetNodeWithBlob(ctx, store.GetNodeWithBlobParams{ID: nodeID, OwnerID: owner})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrNotFound
		}
		return "", err
	}
	if row.Kind != "file" || row.BlobSha256 == nil {
		return "", ErrNotFound
	}
	return s.obj.PresignGet(ctx, objstore.BlobKey(*row.BlobSha256), row.Name)
}

// StreamURLTTL 外部播放器的地址:播放器每次拖动都重新请求,15 分钟的预签名撑不过一部电影
const StreamURLTTL = 12 * time.Hour

// StreamURL 音视频给外部播放器(桌面端「用播放器播放」,doc/31 三)的长效内联地址;别的文件回 nil。
func (s *Uploads) StreamURL(ctx context.Context, owner, nodeID uuid.UUID) (*string, error) {
	row, err := s.q.GetNodeWithBlob(ctx, store.GetNodeWithBlobParams{ID: nodeID, OwnerID: owner})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if row.Kind != "file" || row.BlobSha256 == nil || row.BlobMime == nil {
		return nil, nil
	}
	if k := ClassifyPreview(row.Name, row.BlobMime, row.BlobSize); k != PvVideo && k != PvAudio {
		return nil, nil
	}
	u, err := s.obj.PresignGetInlineFor(ctx, objstore.BlobKey(*row.BlobSha256), *row.BlobMime, StreamURLTTL)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (s *Uploads) NodeInfo(ctx context.Context, owner, nodeID uuid.UUID) (store.GetNodeWithBlobRow, error) {
	row, err := s.q.GetNodeWithBlob(ctx, store.GetNodeWithBlobParams{ID: nodeID, OwnerID: owner})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return store.GetNodeWithBlobRow{}, ErrNotFound
		}
		return store.GetNodeWithBlobRow{}, err
	}
	if row.DeletedAt.Valid {
		return store.GetNodeWithBlobRow{}, ErrNotFound
	}
	return row, nil
}

func (s *Uploads) ReadText(ctx context.Context, owner, nodeID uuid.UUID, offset, maxBytes int64) (string, bool, error) {
	if offset < 0 || maxBytes <= 0 || maxBytes > 64<<10 {
		return "", false, errf("INVALID_INPUT", "offset 必须非负,max_bytes 必须在 1~65536")
	}
	row, err := s.NodeInfo(ctx, owner, nodeID)
	if err != nil {
		return "", false, err
	}
	if row.Kind != "file" || row.BlobSha256 == nil || row.BlobSize == nil {
		return "", false, ErrNotFound
	}
	mimeType := ""
	if row.BlobMime != nil {
		mimeType = *row.BlobMime
	}
	ext := strings.ToLower(filepath.Ext(row.Name))
	if !strings.HasPrefix(mimeType, "text/") && ext != ".json" && ext != ".xml" && ext != ".md" && ext != ".csv" && ext != ".log" {
		return "", false, errf("UNSUPPORTED_TYPE", "文件不是支持的文本类型")
	}
	if offset >= *row.BlobSize {
		return "", true, nil
	}
	r, err := s.obj.Open(ctx, objstore.BlobKey(*row.BlobSha256))
	if err != nil {
		return "", false, err
	}
	defer r.Close()
	if offset > 0 {
		if _, err := io.CopyN(io.Discard, r, offset); err != nil {
			return "", false, err
		}
	}
	b, err := io.ReadAll(io.LimitReader(r, maxBytes))
	if err != nil {
		return "", false, err
	}
	if !utf8.Valid(b) {
		return "", false, errf("UNSUPPORTED_ENCODING", "文本不是有效 UTF-8")
	}
	return string(b), offset+int64(len(b)) >= *row.BlobSize, nil
}
