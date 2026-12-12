#!/usr/bin/env bash
# 定期恢复演练(doc/48)的本机验证:不用 docker、不用备份机,在一台 Linux(WSL 也行)上跑。
# 自己 initdb 一个当「线上」的 PostgreSQL,借 backup_fakebin/ 起 gopan 和 MinIO,用 scripts/backup.sh
# 原样做出两天的异地备份(导出 + 硬链接快照),然后对它跑 scripts/restore_drill.sh:
#
#   通过(全部取出来核对 / 按数抽查)→ 对象内容坏了(大对象的 part、小对象内联在 xl.meta 里)
#   → 对象缺了(没抽到也要查出来)→ 导出截断 → 导出是更新版本的 PG 写的 → 最新一天没有导出
#   (用前一天;前一天也太旧就失败)→ 一份完整的都没有 → 临时目录空间不够 → 上一次还没跑完
#   → backup.sh 读到演练没通过:发一次严重通知、不重复发;演练停了发提醒;--status 看得到
#
# 每一场都核对:源备份(每个文件的内容、inode、链接数、大小、修改时间)前后一模一样;临时目录和
# 临时的 postgres / minio 进程都收干净;没通过时 DRILL_NOTIFY_CMD 收到了,通过时没收到。
# 坏的、缺的都是在 cp -a 出来的副本上造的,原来那份备份不动。
#
#   GOPAN_BIN=/tmp/gopan-linux MINIO_BIN=~/minio scripts/smoke/restore_drill_smoke.sh
#
# 要的东西:PostgreSQL 服务端(DRILL_PG_BIN,默认 /usr/lib/postgresql/ 下最新的)、minio、linux 版 gopan、
# python3、rsync、curl。所有东西都在 SMOKE_ROOT(默认 /tmp/gopan-restore-drill-smoke)里;「线上」库
# 自己 initdb、只听 localhost:PG_PORT,不碰机器上别的库。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
: "${GOPAN_BIN:?要编好的 linux 版 gopan}" "${MINIO_BIN:?要 minio 二进制}"
PGB=${DRILL_PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2> /dev/null | sort -V | tail -1)}
[ -x "$PGB/initdb" ] || { echo "找不到 initdb,设 DRILL_PG_BIN" >&2; exit 1; }
ROOT=${SMOKE_ROOT:-/tmp/gopan-restore-drill-smoke}
PG_PORT=${PG_PORT:-55491}

export FAKE_ROOT=$ROOT FAKE_PG_PORT=$PG_PORT FAKE_MINIO_DATA=$ROOT/minio-data
export FAKE_GOPAN_BIN=$GOPAN_BIN FAKE_MINIO_BIN=$MINIO_BIN
export FAKE_MINIO_PORT=${MINIO_PORT:-29101} FAKE_GOPAN_PORT=${GOPAN_PORT:-28181}
export FAKE_DB_URL="postgres://postgres@localhost:$PG_PORT/gopan?sslmode=disable"
export PSQL_URL=$FAKE_DB_URL GOPAN_API="http://127.0.0.1:$FAKE_GOPAN_PORT/query"
export PATH="$HERE/backup_fakebin:$PATH"
export BACKUP_DIR=$ROOT/local BACKUP_OFFSITE_SSH=fakeoff BACKUP_OFFSITE_DIR=$ROOT/offsite KEEP_DAYS=2
export DRILL_PG_BIN=$PGB DRILL_WORK=$ROOT/work MINIO_BIN
NOTIFY_LOG=$ROOT/notify.log
# 演练没通过时调的命令:把级别、标题、哪天记下来,stdin 是 last.json
export DRILL_NOTIFY_CMD="printf '%s|%s|%s\n' \"\$DRILL_LEVEL\" \"\$DRILL_TITLE\" \"\$DRILL_DAY\" >> '$NOTIFY_LOG'; grep -q '\"ok\":false' || echo stdin-bad >> '$NOTIFY_LOG'"
STATE=$ROOT/state.json
DRILL="$REPO/scripts/restore_drill.sh"
D1=$(date -d '-2 day' +%F) D2=$(date -d '-1 day' +%F) D3=$(date +%F)

step() { echo; echo "==== $*"; }
ok() { echo "  ✓ $*"; }
die() { echo "  ✗ $*" >&2; exit 1; }
backup() { (cd "$REPO" && BACKUP_STAMP=$1 bash ./scripts/backup.sh) > "$ROOT/backup-$1.log" 2>&1; }
sha() { python3 -c "import json,sys; print(json.load(open('$STATE'))['files'][sys.argv[1]]['sha256'])" "$1"; }
objdir() { echo "$1/minio/$2/gopan/blobs/${3:0:2}/$3"; }   # <备份目录> <日期> <sha256>
notified() { psql "$PSQL_URL" -tAc "select count(*) from notifications where title = '$1'"; }

# 源备份的指纹(比演练自己查的更严:每个文件的 sha256 和链接数也算);.restore-drill 是演练的结果,不算
fp() {
    (cd "$1" && find . -mindepth 1 -path ./.restore-drill -prune -o -printf '%P %i %n %s %T@ %y\n' | LC_ALL=C sort
     cd "$1" && find . -path ./.restore-drill -prune -o -type f -print0 | xargs -0 -r sha256sum | LC_ALL=C sort -k2) \
        | sha256sum | cut -c1-64
}
# 把文件第 $2 个字节翻过来
flip() {
    local b
    b=$(od -An -tu1 -j "$2" -N1 "$1" | tr -d ' ')
    printf "\\$(printf '%03o' $(( b ^ 255 )))" | dd of="$1" bs=1 seek="$2" conv=notrunc status=none
}
# 每次演练之后:临时目录删了、临时进程没了;通知收到没有和预期一致
after_drill() {   # <场景> <yes|no 该不该收到通知>
    [ -z "$(ls -A "$ROOT/work")" ] || die "$1:临时目录没删干净:$(ls "$ROOT/work")"
    if pgrep -f "$ROOT/work/gopan-restore-drill" > /dev/null; then die "$1:临时的 postgres / minio 还在跑"; fi
    local n
    n=$(grep -c . "$NOTIFY_LOG" 2> /dev/null || true)
    if [ "$2" = yes ]; then
        [ "${n:-0}" = 1 ] && grep -q '^alert|gopan 恢复演练没通过|' "$NOTIFY_LOG" || die "$1:该收到一条没通过的通知:$(cat "$NOTIFY_LOG" 2> /dev/null)"
    else
        [ "${n:-0}" = 0 ] || die "$1:不该收到通知:$(cat "$NOTIFY_LOG")"
    fi
    rm -f "$NOTIFY_LOG"
}
# 跑一场演练:drill <场景> <备份目录> [环境变量…] [-- 参数…];退出码放进 RC
drill() {
    local name=$1 src=$2; shift 2
    local envs=() args=()
    while [ $# -gt 0 ]; do
        if [ "$1" = -- ]; then shift; args=("$@"); break; fi
        envs+=("$1"); shift
    done
    RC=0
    env DRILL_SRC="$src" "${envs[@]}" bash "$DRILL" "${args[@]}" > "$ROOT/drill-$name.log" 2>&1 || RC=$?
}
status_of() { cat "${1}/.restore-drill/status"; }
# 拷一份备份出来造故障(cp -a:副本里的硬链接关系照旧,和原来那份不共用任何文件)
case_copy() { rm -rf "$ROOT/case-$1"; cp -a "$ROOT/offsite" "$ROOT/case-$1"; rm -rf "$ROOT/case-$1/.restore-drill"; echo "$ROOT/case-$1"; }

cleanup() {
    docker compose stop gopan minio > /dev/null 2>&1 || true
    "$PGB/pg_ctl" -D "$ROOT/prodpg" -m fast -w stop > /dev/null 2>&1 || true
}
trap cleanup EXIT

step "准备:清空 $ROOT,initdb 一个当线上的库(localhost:$PG_PORT),起 MinIO 和 gopan"
cleanup
rm -rf "$ROOT"; mkdir -p "$ROOT/local" "$ROOT/offsite" "$ROOT/work"
"$PGB/initdb" -D "$ROOT/prodpg" -U postgres -A trust -E UTF8 --locale=C > "$ROOT/prodpg-init.log" 2>&1
"$PGB/pg_ctl" -D "$ROOT/prodpg" -l "$ROOT/prodpg.log" -w \
    -o "-p $PG_PORT -c listen_addresses=localhost -c unix_socket_directories=$ROOT" start > /dev/null
psql -h localhost -p "$PG_PORT" -U postgres -qc "create database gopan"
docker compose up -d gopan
python3 "$HERE/backup_drill.py" seed "$STATE"

step "两天的备份:第 1 天($D1)传 4 个文件,第 2 天($D2)再传 e.txt、删掉 d.txt"
backup "$D1" || die "第 1 天备份退出码 $?,看 $ROOT/backup-$D1.log"
SMOKE_HERE=$HERE python3 - "$STATE" <<'PY'
import hashlib, json, os, sys
sys.path.insert(0, os.environ["SMOKE_HERE"])
from common import gql, upload
from backup_drill import login
path = sys.argv[1]
st = json.load(open(path))
tok = login(st)
data = b"echo " * 300
st["files"]["e.txt"] = {"id": upload("e.txt", data, None, tok), "sha256": hashlib.sha256(data).hexdigest()}
gql("mutation($ids:[ID!]!){deleteNodes(ids:$ids)}", {"ids": [st["files"]["d.txt"]["id"]]}, tok)
gql("mutation($ids:[ID!]!){purgeNodes(ids:$ids)}", {"ids": [st["files"]["d.txt"]["id"]]}, tok)
json.dump(st, open(path, "w"))
print("传了 e.txt,彻底删了 d.txt")
PY
backup "$D2" || die "第 2 天备份退出码 $?,看 $ROOT/backup-$D2.log"
OFF=$ROOT/offsite
B=$(sha b.bin) A=$(sha a.txt) E=$(sha e.txt)
[ -d "$(objdir "$OFF" "$D2" "$E")" ] && [ -f "$OFF/db-$D2.dump" ] || die "第 2 天的备份不全"
PART=$(find "$(objdir "$OFF" "$D2" "$B")" -name 'part.*' | head -1)
[ -n "$PART" ] || die "b.bin(6MB)该有单独的 part 文件"
grep -qa 'alpha alpha' "$(objdir "$OFF" "$D2" "$A")/xl.meta" || die "a.txt 该内联在 xl.meta 里"
ok "异地有 $D1、$D2 两天的导出和快照;b.bin 存成 part 文件,a.txt 内联在 xl.meta 里"

step "通过:全部取出来核对"
FP=$(fp "$OFF")
drill all "$OFF" DRILL_SAMPLE=all
[ "$RC" = 0 ] || { tail -20 "$ROOT/drill-all.log"; die "该通过,退出码 $RC"; }
st=$(status_of "$OFF")
[[ "$st" == ok$'\t'*$'\t'"$D2"$'\t'* ]] || die "status 不对:$st"
grep -q '"day":"'"$D2"'"' "$OFF/.restore-drill/last.json" || die "last.json 里该是 $D2"
grep -q '"sampled":4,' "$OFF/.restore-drill/last.json" || die "该抽查 4 个对象(a、b、c、e):$(cat "$OFF/.restore-drill/last.json")"
grep -q '"missing":0,' "$OFF/.restore-drill/last.json" || die "不该缺对象"
grep -q '"users":1,' "$OFF/.restore-drill/last.json" || die "该恢复出 1 个用户"
for f in last-ok.json history.jsonl last.log last.counts; do [ -s "$OFF/.restore-drill/$f" ] || die "该有 $f"; done
grep -q '通过' "$OFF/.restore-drill/last.log" || die "last.log 不全"
[ "$(fp "$OFF")" = "$FP" ] || die "源备份被动了"
after_drill all no
ok "通过:$(cut -f4 <<< "$st")"
ok "源备份前后一样,临时目录和进程收干净了"

step "通过:按数抽查(随机 1 个 + 最近 1 个),--status 看得到"
drill sample "$OFF" DRILL_SAMPLE=1 DRILL_SAMPLE_RECENT=1
[ "$RC" = 0 ] || die "该通过,退出码 $RC"
grep -q '"sampled":2,' "$OFF/.restore-drill/last.json" || die "该抽查 2 个"
out=$(DRILL_SRC="$OFF" bash "$DRILL" --status)
grep -q "上次演练:.* 通过,用的是 $D2 的备份" <<< "$out" && [ "$(grep -c '  通过  ' <<< "$out")" = 2 ] || die "--status 不对:$out"
[ "$(fp "$OFF")" = "$FP" ] || die "源备份被动了"
after_drill sample no
ok "抽查 2 个;--status 列出两次通过"

step "对象内容坏了:b.bin 的 part 文件、a.txt 内联在 xl.meta 里的内容各翻一个字节"
C=$(case_copy corrupt)
flip "$(find "$(objdir "$C" "$D2" "$B")" -name 'part.*' | head -1)" 4096
x="$(objdir "$C" "$D2" "$A")/xl.meta"
flip "$x" $(( $(grep -obUa 'alpha alpha' "$x" | head -1 | cut -d: -f1) + 100 ))
FPC=$(fp "$C")
drill corrupt "$C" DRILL_SAMPLE=all
[ "$RC" = 1 ] || die "该没通过(退出码 1),实际 $RC"
st=$(status_of "$C")
[[ "$st" == fail$'\t'* ]] && grep -q '抽查的 4 个对象里有 2 个不对' <<< "$st" || die "status 不对:$st"
grep -q "${B:0:12}" <<< "$st" && grep -q "${A:0:12}" <<< "$st" || die "该点名 b.bin 和 a.txt 的对象:$st"
[ "$(fp "$C")" = "$FPC" ] || die "演练动了源备份(坏的那份)"
after_drill corrupt yes
ok "没通过:$(cut -f4 <<< "$st")"

step "对象缺了:删掉 e.txt 的对象目录,只抽 1 个也要查出来"
C=$(case_copy missing)
rm -rf "$(objdir "$C" "$D2" "$E")"
FPC=$(fp "$C")
drill missing "$C" DRILL_SAMPLE=0 DRILL_SAMPLE_RECENT=1
[ "$RC" = 1 ] || die "该没通过,实际 $RC"
st=$(status_of "$C")
grep -q '库里要用的 1 个 blob 在快照里没有对象' <<< "$st" && grep -q "${E:0:12}" <<< "$st" || die "status 不对:$st"
[ "$(fp "$C")" = "$FPC" ] || die "演练动了源备份"
after_drill missing yes
ok "没通过:$(cut -f4 <<< "$st")"

step "导出截断了一半"
C=$(case_copy truncated)
truncate -s $(( $(stat -c %s "$C/db-$D2.dump") / 2 )) "$C/db-$D2.dump"
FPC=$(fp "$C")
drill truncated "$C"
[ "$RC" = 1 ] || die "该没通过,实际 $RC"
st=$(status_of "$C")
grep -qE 'pg_restore 没恢复干净|导出读不出来' <<< "$st" || die "status 不对:$st"
[ "$(fp "$C")" = "$FPC" ] || die "演练动了源备份"
after_drill truncated yes
ok "没通过:$(cut -f4 <<< "$st")"

step "导出是更新版本的 PostgreSQL 写的(把文件头的格式版本改成 PG17 的 1.16)"
C=$(case_copy newer-pg)
printf '\001\020\000' | dd of="$C/db-$D2.dump" bs=1 seek=5 conv=notrunc status=none
drill newer-pg "$C"
[ "$RC" = 1 ] || die "该没通过,实际 $RC"
st=$(status_of "$C")
grep -q '读不了这份导出' <<< "$st" || die "status 不对:$st"
after_drill newer-pg yes
ok "没通过:$(cut -f4 <<< "$st")"

step "最新一天($D2)没有导出:用 $D1;要求不超过 1 天就失败"
C=$(case_copy no-dump)
rm -f "$C/db-$D2.dump"
drill no-dump "$C" DRILL_SAMPLE=all
[ "$RC" = 0 ] || die "该用 $D1 通过,退出码 $RC"
st=$(status_of "$C")
[[ "$st" == ok$'\t'*$'\t'"$D1"$'\t'* ]] || die "该用 $D1:$st"
grep -q "比 $D1 新的 $D2 不完整" "$C/.restore-drill/last.json" || die "该记下 $D2 不完整"
grep -q '"sampled":4,' "$C/.restore-drill/last.json" || die "$D1 该抽查 4 个(a、b、c、d)"
after_drill no-dump no
drill no-dump-old "$C" DRILL_MAX_AGE_DAYS=1
[ "$RC" = 1 ] || die "该没通过,实际 $RC"
grep -q "最新一份完整的备份是 $D1,已经 2 天了" <<< "$(status_of "$C")" || die "status 不对:$(status_of "$C")"
after_drill no-dump-old yes
ok "用 $D1 通过并记下 $D2 不完整;限 1 天时没通过"

step "一份完整的都没有(只有快照、没有导出)"
C=$ROOT/case-empty; mkdir -p "$C/minio/$D2"
drill empty "$C"
[ "$RC" = 1 ] && grep -q '找不到同一天的数据库导出和对象快照' <<< "$(status_of "$C")" || die "status 不对:$(status_of "$C")"
after_drill empty yes
ok "没通过:$(status_of "$C" | cut -f4)"

step "临时目录空间不够(假 df 说只剩 1000 字节)"
C=$(case_copy no-space)
drill no-space "$C" FAKE_DF_AVAIL=1000 FAKE_DF_UNDER="$ROOT/work"
[ "$RC" = 1 ] && grep -q '空间不够' <<< "$(status_of "$C")" || die "status 不对:$(status_of "$C")"
after_drill no-space yes
ok "没通过:$(status_of "$C" | cut -f4)"

step "上一次还没跑完:这次不跑、不记(退出码 75)"
before=$(status_of "$OFF")
flock "$OFF/.restore-drill/.lock" sleep 3 &
sleep 0.5
drill locked "$OFF"
wait
[ "$RC" = 75 ] || die "退出码该是 75,实际 $RC"
[ "$(status_of "$OFF")" = "$before" ] || die "不该改 status"
after_drill locked no
ok "退出码 75,status 没变"

step "backup.sh 读到演练没通过:发一次严重通知,不重复发"
# 结果写进真备份目录的 .restore-drill(backup.sh 读的那个),演练的却是坏的那份
drill to-backup "$ROOT/case-corrupt" DRILL_STATE_DIR="$OFF/.restore-drill" DRILL_SAMPLE=all
[ "$RC" = 1 ] || die "该没通过,实际 $RC"
after_drill to-backup yes
backup "$D3" || die "备份不该受影响,退出码 $?"
grep -q '恢复演练:上次 .* 没通过' "$ROOT/backup-$D3.log" || die "备份日志里该写演练没通过"
[ "$(notified 恢复演练没通过)" = 1 ] || die "该发一条「恢复演练没通过」"
psql "$PSQL_URL" -tAc "select body from notifications where title = '恢复演练没通过'" | grep -q '抽查的 4 个对象里有 2 个不对' \
    || die "通知正文里该有原因"
(cd "$REPO" && BACKUP_STAMP=$D3 bash ./scripts/backup.sh) > "$ROOT/backup-$D3-again.log" 2>&1 || die "备份退出码 $?"
[ "$(notified 恢复演练没通过)" = 1 ] || die "同一次结果不该再发"
ok "发了一条「恢复演练没通过」,正文带原因;再备份一次不重复发"

step "演练通过以后不再发;--status 看得到"
drill after-fix "$OFF"
[ "$RC" = 0 ] || die "该通过,退出码 $RC($(status_of "$OFF"))"
[[ "$(status_of "$OFF")" == ok$'\t'*$'\t'"$D3"$'\t'* ]] || die "该演练今天($D3)的备份"
after_drill after-fix no
(cd "$REPO" && BACKUP_STAMP=$D3 bash ./scripts/backup.sh) > "$ROOT/backup-$D3-fixed.log" 2>&1 || die "备份退出码 $?"
grep -q '恢复演练:上次 .* 通过' "$ROOT/backup-$D3-fixed.log" || die "备份日志里该写演练通过"
[ "$(notified 恢复演练没通过)" = 1 ] || die "通过了不该再发"
(cd "$REPO" && bash ./scripts/backup.sh --status) | grep -q "恢复演练:.* 通过(用的是 $D3 的备份)" || die "backup.sh --status 里该有演练"
ok "没再发通知;backup.sh 日志和 --status 都写着通过"

step "演练停了:上次是 20 天前,提醒一次,一周内不重复"
printf 'ok\t%s\t%s\t假的\n' "$(date -Is -d '-20 day')" "$(date +%F -d '-21 day')" > "$OFF/.restore-drill/status"
(cd "$REPO" && BACKUP_STAMP=$D3 bash ./scripts/backup.sh) > "$ROOT/backup-$D3-stale.log" 2>&1 || die "备份退出码 $?"
[ "$(notified 恢复演练停了)" = 1 ] || die "该发一条「恢复演练停了」"
(cd "$REPO" && BACKUP_STAMP=$D3 bash ./scripts/backup.sh) > "$ROOT/backup-$D3-stale2.log" 2>&1 || die "备份退出码 $?"
[ "$(notified 恢复演练停了)" = 1 ] || die "一周内不该再发"
ok "提醒了一次,第二次没重复"

echo; echo "全部通过。日志在 $ROOT/"
