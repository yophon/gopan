#!/usr/bin/env bash
# 从备份恢复 gopan(doc/42 四)。会用备份覆盖现在的数据库和对象,期间 gopan 停着。
#
#   ./scripts/restore.sh --list                                  看能恢复到哪几天(本机和异地)
#   ./scripts/restore.sh <日期> [--db-only | --minio-only] [--yes]
#
# 数据库导出先找本机(BACKUP_DIR),没有再从异地拉;对象从异地的 minio/<日期>/ 快照同步回数据卷。
# 那天没有快照(3.34.0 之前的备份,或 tar 模式)就用 minio-<日期>.tar.gz,同样先本机后异地。
# 在 /opt/gopan 下跑;环境变量和 backup.sh 一样:BACKUP_DIR、BACKUP_OFFSITE_SSH、BACKUP_OFFSITE_DIR。
#
# 数据库和对象不是同一瞬间的快照(先导出库、再同步对象):恢复后可能有极少几个对象没有对应的行
# (等回收清掉),几乎不会有行找不到对象。只恢复其中一样时两边差得更多,一般两样一起恢复。
set -euo pipefail

BACKUP_DIR=${BACKUP_DIR:-/var/backups/gopan}
BACKUP_OFFSITE_SSH=${BACKUP_OFFSITE_SSH:-}
BACKUP_OFFSITE_DIR=${BACKUP_OFFSITE_DIR:-/srv/gopan-backup}
COMPOSE="docker compose -f docker-compose.prod.yml"
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=10"
MINIO_EXCLUDES=(--exclude=/.minio.sys/tmp/ --exclude=/.minio.sys/multipart/)

log() { echo "[$(date '+%F %T')] $*"; }
die() { echo "恢复中止:$*" >&2; exit 1; }
off() { ssh $SSH_OPTS "$BACKUP_OFFSITE_SSH" "$@"; }
off_has() { [ -n "$BACKUP_OFFSITE_SSH" ] && off "test -e '$BACKUP_OFFSITE_DIR/$1'"; }

usage() { sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }

if [ "${1:-}" = "--list" ]; then
    echo "本机 $BACKUP_DIR:"
    ls -1 "$BACKUP_DIR" 2>/dev/null | grep -E '^(db-.*\.dump|minio-.*\.tar\.gz)$' | sed 's/^/  /' || echo "  (没有)"
    if [ -n "$BACKUP_OFFSITE_SSH" ]; then
        echo "异地 $BACKUP_OFFSITE_SSH:$BACKUP_OFFSITE_DIR:"
        off bash -s -- "$BACKUP_OFFSITE_DIR" <<'EOF' || echo "  (连不上)"
cd "$1" || exit 1
echo "  数据库导出:$(ls -1 | grep -E '^db-.*\.dump$' | sed 's/^db-//; s/\.dump$//' | xargs)"
echo "  对象快照:$(ls -1 minio 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' | xargs)"
echo "  旧格式对象包:$(ls -1 | grep -E '^minio-.*\.tar\.gz$' | sed 's/^minio-//; s/\.tar\.gz$//' | xargs)"
EOF
    fi
    exit 0
fi

DAY=${1:-}
[[ "$DAY" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || usage
shift
DO_DB=1 DO_MINIO=1 YES=0
for a in "$@"; do
    case "$a" in
        --db-only) DO_MINIO=0 ;;
        --minio-only) DO_DB=0 ;;
        --yes) YES=1 ;;
        *) usage ;;
    esac
done

# ---------- 先把要用的备份找齐,再动任何东西 ----------

STAGE="$BACKUP_DIR/restore-$DAY"
DUMP="" MINIO_SRC="" MINIO_KIND=""
if [ "$DO_DB" = 1 ]; then
    if [ -f "$BACKUP_DIR/db-$DAY.dump" ]; then
        DUMP="$BACKUP_DIR/db-$DAY.dump"
    elif off_has "db-$DAY.dump"; then
        DUMP="$STAGE/db-$DAY.dump"
        DUMP_REMOTE=1
    else
        die "本机和异地都没有 db-$DAY.dump(./scripts/restore.sh --list 看有哪几天)"
    fi
fi
if [ "$DO_MINIO" = 1 ]; then
    if off_has "minio/$DAY"; then
        MINIO_KIND=snapshot MINIO_SRC="$BACKUP_OFFSITE_SSH:$BACKUP_OFFSITE_DIR/minio/$DAY/"
    elif [ -f "$BACKUP_DIR/minio-$DAY.tar.gz" ]; then
        MINIO_KIND=tar MINIO_SRC="$BACKUP_DIR/minio-$DAY.tar.gz"
    elif off_has "minio-$DAY.tar.gz"; then
        MINIO_KIND=tar MINIO_SRC="$STAGE/minio-$DAY.tar.gz"
        TAR_REMOTE=1
    else
        die "本机和异地都没有 $DAY 的对象备份(快照 minio/$DAY/ 或 minio-$DAY.tar.gz)"
    fi
fi

echo "要恢复到 $DAY:"
[ "$DO_DB" = 1 ] && echo "  数据库  ← ${DUMP_REMOTE:+异地 }db-$DAY.dump(覆盖现在的 gopan 库)"
[ "$DO_MINIO" = 1 ] && echo "  对象    ← $([ "$MINIO_KIND" = snapshot ] && echo "异地快照 minio/$DAY/" || echo "${TAR_REMOTE:+异地 }minio-$DAY.tar.gz")(覆盖现在的 MinIO 数据卷)"
echo "  期间 gopan 停着,做完再起来。"
if [ "$YES" != 1 ]; then
    read -r -p "确认覆盖就输入日期 $DAY:" ans < /dev/tty
    [ "$ans" = "$DAY" ] || die "没确认,什么都没动"
fi

# ---------- 拉到本机(只有异地有的) ----------

if [ -n "${DUMP_REMOTE:-}${TAR_REMOTE:-}" ]; then
    mkdir -p "$STAGE"
    [ -n "${DUMP_REMOTE:-}" ] && { log "从异地拉 db-$DAY.dump ..."; rsync -a -e "ssh $SSH_OPTS" "$BACKUP_OFFSITE_SSH:$BACKUP_OFFSITE_DIR/db-$DAY.dump" "$STAGE/"; }
    [ -n "${TAR_REMOTE:-}" ] && { log "从异地拉 minio-$DAY.tar.gz ..."; rsync -a -e "ssh $SSH_OPTS" "$BACKUP_OFFSITE_SSH:$BACKUP_OFFSITE_DIR/minio-$DAY.tar.gz" "$STAGE/"; }
fi

# ---------- 恢复 ----------

log "停 gopan ..."
$COMPOSE stop gopan || true

if [ "$DO_DB" = 1 ]; then
    $COMPOSE up -d --no-build --no-recreate postgres
    for _ in $(seq 60); do
        $COMPOSE exec -T postgres pg_isready -U gopan -q && break
        sleep 1
    done
    log "恢复数据库 ..."
    $COMPOSE exec -T postgres pg_restore -U gopan -d gopan --clean --if-exists < "$DUMP"
fi

if [ "$DO_MINIO" = 1 ]; then
    log "停 MinIO ..."
    $COMPOSE stop minio || true
    VOLUME=$(docker volume ls -q | grep miniodata | head -1 || true)
    if [ -z "$VOLUME" ]; then
        $COMPOSE create minio   # 新机器:先让 compose 把数据卷建出来
        VOLUME=$(docker volume ls -q | grep miniodata | head -1)
    fi
    VOLPATH=$(docker volume inspect "$VOLUME" --format '{{.Mountpoint}}')
    if [ "$MINIO_KIND" = snapshot ]; then
        log "从异地快照同步对象(只传和数据卷里不一样的)..."
        rsync -a --delete --numeric-ids "${MINIO_EXCLUDES[@]}" -e "ssh $SSH_OPTS" "$MINIO_SRC" "$VOLPATH"/
    else
        log "解开 $(basename "$MINIO_SRC") ..."
        docker run --rm -v "$VOLUME":/data -v "$(dirname "$MINIO_SRC")":/backup debian:bookworm-slim \
            sh -c "find /data -mindepth 1 -delete && tar xzf /backup/$(basename "$MINIO_SRC") -C /data"
    fi
fi

log "启动 MinIO 和 gopan ..."
$COMPOSE up -d --no-build --no-recreate minio gopan
[ -d "$STAGE" ] && rm -rf "$STAGE"
log "恢复完了。核对:登录看文件数、抽几个文件下载;判据见 doc/16-备份恢复演练.md。"
