#!/usr/bin/env bash
# 备份与恢复的本机演练(doc/42 五):不用 docker、不用第二台机器,在一台 Linux(WSL 也行)上把
# scripts/backup.sh、scripts/restore.sh 原样跑一遍。backup_fakebin/ 里的假 docker、ssh、df 把
# 「docker compose / 数据卷 / 备份机」换成本机进程和目录,脚本本身一行不改。
#
# 走的流程:传 5 个文件 → 第 1 天备份 → 彻底删 2 个、新传 1 个 → 第 2 天备份(核对快照硬链接共用、
# 删掉的对象还在第 1 天的快照里)→ 造几份过期的旧备份,第 3 天备份(核对按保留期清理)→ 异地写不进、
# 异地空间不够各跑一次(退出码 9、管理页有提示)→ 从异地恢复到第 1 天(删掉的文件回来、字节一致)
# → tar 模式备份一次、只用本机 tar 恢复对象。
#
# 要的东西:PostgreSQL 客户端和一个能连的空库实例、minio 二进制、linux 版 gopan、python3、rsync、curl。
#   GOPAN_BIN=… MINIO_BIN=… PG_PORT=55433 scripts/smoke/backup_drill.sh
# 会在 PG 实例里删了重建名为 gopan 的库,别指向有数据的实例。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
: "${GOPAN_BIN:?要编好的 linux 版 gopan}" "${MINIO_BIN:?要 minio 二进制}"
PG_PORT=${PG_PORT:-55433}
ROOT=${DRILL_ROOT:-/tmp/gopan-backup-drill}

export FAKE_ROOT=$ROOT FAKE_PG_PORT=$PG_PORT FAKE_MINIO_DATA=$ROOT/minio-data
export FAKE_GOPAN_BIN=$GOPAN_BIN FAKE_MINIO_BIN=$MINIO_BIN
export FAKE_MINIO_PORT=${MINIO_PORT:-29001} FAKE_GOPAN_PORT=${GOPAN_PORT:-28081}
export FAKE_DB_URL="postgres://postgres@localhost:$PG_PORT/gopan?sslmode=disable"
export PSQL_URL=$FAKE_DB_URL GOPAN_API="http://127.0.0.1:$FAKE_GOPAN_PORT/query"
export PATH="$HERE/backup_fakebin:$PATH"
export BACKUP_DIR=$ROOT/local BACKUP_OFFSITE_SSH=fakeoff BACKUP_OFFSITE_DIR=$ROOT/offsite KEEP_DAYS=2
STATE=$ROOT/state.json
PY="python3 $HERE/backup_drill.py"

step() { echo; echo "==== $*"; }
ok() { echo "  ✓ $*"; }
die() { echo "  ✗ $*" >&2; exit 1; }
backup() { (cd "$REPO" && BACKUP_STAMP=$1 ./scripts/backup.sh) > "$ROOT/backup-$1.log" 2>&1; }
snap() { echo "$ROOT/offsite/minio/$1"; }
obj() { echo "gopan/blobs/${1:0:2}/$1"; }   # MinIO 里一个 blob 的目录
sha() { python3 -c "import json,sys; print(json.load(open('$STATE'))['files'][sys.argv[1]]['sha256'])" "$1"; }

cleanup() { docker compose stop gopan minio > /dev/null 2>&1 || true; }
trap cleanup EXIT

step "准备:清空 $ROOT,重建 gopan 库,起 MinIO 和 gopan"
cleanup
rm -rf "$ROOT"; mkdir -p "$ROOT/local" "$ROOT/offsite"
psql -h localhost -p "$PG_PORT" -U postgres -qc "drop database if exists gopan" -c "create database gopan"
docker compose up -d gopan
$PY seed "$STATE"

step "第 1 天备份(sync 模式)"
backup 2026-12-01 || die "退出码 $?,看 $ROOT/backup-2026-12-01.log"
[ -d "$(snap 2026-12-01)/$(obj "$(sha b.bin)")" ] || die "第 1 天的快照里没有 b.bin"
[ -f "$ROOT/offsite/db-2026-12-01.dump" ] || die "异地没有 db-2026-12-01.dump"
ls "$ROOT/local" | grep -q '^minio-' && die "sync 模式本机不该有对象包"
ok "异地有 db-2026-12-01.dump 和快照 minio/2026-12-01/,本机没打对象包"

step "彻底删 b.bin、d.txt,新传 e.txt;让回收立刻生效"
$PY mutate "$STATE"
psql "$PSQL_URL" -qc "update blobs set deref_at = now() - interval '2 days' where ref_count = 0"
docker compose stop gopan && docker compose up -d gopan   # 回收在启动时跑一次
for _ in $(seq 20); do [ -d "$ROOT/minio-data/$(obj "$(sha b.bin)")" ] || break; sleep 0.5; done
[ -d "$ROOT/minio-data/$(obj "$(sha b.bin)")" ] && die "b.bin 的对象还没被回收"
ok "b.bin、d.txt 的对象已经从 MinIO 删掉"

step "第 2 天备份"
backup 2026-12-02 || die "退出码 $?"
[ -d "$(snap 2026-12-02)/$(obj "$(sha e.txt)")" ] || die "第 2 天的快照里没有 e.txt"
[ -d "$(snap 2026-12-02)/$(obj "$(sha b.bin)")" ] && die "第 2 天的快照里不该有 b.bin"
[ -d "$(snap 2026-12-01)/$(obj "$(sha b.bin)")" ] || die "第 1 天的快照里 b.bin 该还在"
links=$(find "$(snap 2026-12-02)/$(obj "$(sha a.txt)")" -type f -printf '%n\n' | sort -u)
[ "$links" = 2 ] || die "a.txt 没变,第 2 天的快照应该和第 1 天硬链接共用(链接数 $links)"
one=$(du -sb "$(snap 2026-12-01)" | cut -f1); both=$(du -sb "$ROOT/offsite/minio" | cut -f1)
[ "$both" -lt $(( one + one / 2 )) ] || die "两份快照占了 $both 字节,第 1 天一份就 $one,没共用"
ok "e.txt 进了新快照,b.bin 只在旧快照;没变的文件硬链接共用,两份快照共 $both 字节(一份 $one)"
grep -q "上一份 2026-12-01" "$ROOT/backup-2026-12-02.log" || die "日志里没写上一份快照"

step "造几份过期的旧备份,第 3 天备份后核对保留期"
mkdir -p "$ROOT/offsite/minio/2026-10-01/x" "$ROOT/offsite/minio/.incomplete-2026-11-30"
echo old > "$ROOT/offsite/minio-2026-10-01.tar.gz"; echo old > "$ROOT/offsite/db-2026-10-01.dump"
echo keep > "$ROOT/offsite/minio-2026-11-24.tar.gz"
touch -d '40 days ago' "$ROOT/offsite/minio-2026-10-01.tar.gz" "$ROOT/offsite/db-2026-10-01.dump"
touch -d '16 days ago' "$ROOT/offsite/minio-2026-11-24.tar.gz"
mkdir -p "$ROOT/offsite/other"; echo mine > "$ROOT/offsite/other/keep.txt"
backup 2026-12-03 || die "退出码 $?"
for gone in minio/2026-10-01 minio/.incomplete-2026-11-30 minio-2026-10-01.tar.gz db-2026-10-01.dump; do
    [ -e "$ROOT/offsite/$gone" ] && die "$gone 过了保留期该清掉"
done
for kept in minio/2026-12-01 minio/2026-12-02 minio/2026-12-03 minio-2026-11-24.tar.gz other/keep.txt; do
    [ -e "$ROOT/offsite/$kept" ] || die "$kept 不该被清"
done
ok "过期的快照、半成品、旧格式包、旧导出清掉了;保留期内的、目录里别的东西没动"
status=$($PY status "$STATE")
echo "  $status"
grep -q '"snapshots": 3' <<< "$status" || die "管理页该看到 3 份快照"
grep -q '"problem": null' <<< "$status" || die "一切正常时不该有提示"

step "异地写不进:退出码 9,管理页挂提示"
rc=0; (cd "$REPO" && BACKUP_STAMP=2026-12-04 BACKUP_OFFSITE_DIR=/proc/gopan-nope ./scripts/backup.sh) > "$ROOT/backup-fail.log" 2>&1 || rc=$?
[ "$rc" = 9 ] || die "退出码该是 9,实际 $rc"
status=$($PY status "$STATE"); echo "  $status"
grep -q '"problemLevel": "warn"' <<< "$status" && grep -q '建不了备份目录' <<< "$status" || die "管理页该提示异地失败"
psql "$PSQL_URL" -tAc "select title from notifications where kind = 'backup' order by id desc limit 1" | grep -q 异地备份失败 || die "该发一条「异地备份失败」通知"
ok "退出码 9,提示「连不上备份机或建不了目录」,通知照发"

step "异地空间不够:不开始传"
rc=0; (cd "$REPO" && BACKUP_STAMP=2026-12-04 FAKE_DF_AVAIL=1000 FAKE_DF_UNDER="$ROOT/offsite" ./scripts/backup.sh) > "$ROOT/backup-full.log" 2>&1 || rc=$?
[ "$rc" = 9 ] || die "退出码该是 9,实际 $rc"
grep -q '异地空间不足' "$ROOT/backup-full.log" || die "日志里该写异地空间不足"
[ -e "$(snap 2026-12-04)" ] && die "空间不够不该留下第 4 天的快照"
ok "退出码 9,日志写明异地空间不足,没开始传"

step "再成功一次,提示消失"
backup 2026-12-04 || die "退出码 $?"
grep -q '"problem": null' <<< "$($PY status "$STATE")" || die "成功以后提示该消失"
ok "提示消失"

step "从异地恢复到第 1 天"
rm -f "$ROOT"/local/db-2026-12-01.dump   # 本机只留 2 份,第 1 天的导出得从异地拉
(cd "$REPO" && ./scripts/restore.sh 2026-12-01 --yes) > "$ROOT/restore.log" 2>&1 || { cat "$ROOT/restore.log"; die "恢复失败"; }
$PY verify "$STATE" a.txt,b.bin,c.png,d.txt e.txt
ok "删掉的 b.bin、d.txt 回来了,第 1 天之后传的 e.txt 不在,字节一致"

step "tar 模式备份一次,只用本机的 tar 恢复对象"
(cd "$REPO" && BACKUP_STAMP=2026-12-05 BACKUP_MINIO_MODE=tar BACKUP_OFFSITE_SSH= ./scripts/backup.sh) > "$ROOT/backup-tar.log" 2>&1 || die "tar 模式退出码 $?"
[ -f "$ROOT/local/minio-2026-12-05.tar.gz" ] || die "tar 模式该在本机打对象包"
find "$ROOT/minio-data/gopan" -mindepth 1 -maxdepth 1 -exec rm -rf {} +   # 模拟对象丢了
(cd "$REPO" && BACKUP_OFFSITE_SSH= ./scripts/restore.sh 2026-12-05 --minio-only --yes) > "$ROOT/restore-tar.log" 2>&1 || { cat "$ROOT/restore-tar.log"; die "tar 恢复失败"; }
$PY verify "$STATE" a.txt,b.bin,c.png,d.txt e.txt
ok "tar 模式备份、恢复照旧能用"

echo; echo "全部通过。日志在 $ROOT/"
