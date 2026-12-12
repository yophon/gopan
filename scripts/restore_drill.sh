#!/usr/bin/env bash
# 定期恢复演练(doc/48):在备份机上,把最新一份「同一天的数据库导出 + 对象快照」真恢复到临时的库和
# 对象服务里核对一遍。cron 每周跑一次;只读备份,不碰线上、不连主机,临时的东西做完就删。
#
#   ./restore_drill.sh                      演练最新一份完整的备份(cron 跑这个)
#   ./restore_drill.sh --date 2026-12-10    演练指定的那天
#   ./restore_drill.sh --status             上次演练的结果、最近几次的记录
#
# 核对什么:
#   1. 找最新的一天,db-<日期>.dump 和 minio/<日期>/ 都在;这一天离今天超过 DRILL_MAX_AGE_DAYS 天算没通过。
#   2. 临时目录里 initdb 一个不开 TCP、只有 unix socket 的 PostgreSQL,把导出 pg_restore 进去,要零错误;
#      users / nodes / blobs 都在、有用户;记下行数和迁移版本,文件数比上次演练掉了一大截算没通过。
#   3. 库里要用的每个 blob(ref_count > 0,或者有文件、历史版本指着它)在快照里都得有对象,一个不能少。
#   4. 抽样(最近传的 + 随机的)把对象拷进临时目录,起一个只听 127.0.0.1、账号密码现编的 MinIO,
#      逐个取出来算 sha256,必须等于库里记的(也就是对象名)。
#   5. 演练前后给源导出和快照各取一次指纹(路径、inode、大小、修改时间),对不上算没通过。
# 结果写进 DRILL_STATE_DIR(默认备份目录下的 .restore-drill/):status 一行(主机上的 backup.sh 每晚读它,
# 没通过就在 gopan 里发通知)、last.json、history.jsonl、last.log。没通过时还会跑 DRILL_NOTIFY_CMD(配了的话)。
#
# 退出码:0 通过;1 没通过(缺工具、空间不够也算);2 参数不对;75 上一次演练还没跑完,这次不跑、不记。
set -euo pipefail

DRILL_SRC=${DRILL_SRC:-/srv/gopan-backup}                 # 备份目录:db-<日期>.dump、minio/<日期>/
DRILL_STATE_DIR=${DRILL_STATE_DIR:-$DRILL_SRC/.restore-drill}
DRILL_WORK=${DRILL_WORK:-/var/tmp}                         # 临时库和对象拷贝放这下面,做完就删
DRILL_BUCKET=${DRILL_BUCKET:-gopan}
DRILL_SAMPLE=${DRILL_SAMPLE:-40}                           # 随机抽几个对象;all = 全部取出来核对
DRILL_SAMPLE_RECENT=${DRILL_SAMPLE_RECENT:-10}             # 另外加上最近传的几个
DRILL_MAX_AGE_DAYS=${DRILL_MAX_AGE_DAYS:-3}
DRILL_MAX_DROP_PCT=${DRILL_MAX_DROP_PCT:-50}               # 文件数比上次演练少了这么多(%)算没通过;0 不查
DRILL_NOTIFY_CMD=${DRILL_NOTIFY_CMD:-}
DRILL_PG_BIN=${DRILL_PG_BIN:-}                             # 空 = 用 /usr/lib/postgresql/ 下最新的一版
DRILL_KEEP_WORK=${DRILL_KEEP_WORK:-0}                      # 1 = 留着临时目录查问题
MINIO_BIN=${MINIO_BIN:-minio}
DAY_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}$'

umask 022
# 工具的报错一律英文、按字节处理(截断报错时不会切坏多字节字符)
export LC_ALL=C
# 只连自己起的临时库;环境里的 PG* 一个都不认
unset PGHOST PGHOSTADDR PGPORT PGUSER PGDATABASE PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE

log() { echo "[$(date '+%F %T')] $*"; }
usage() { sed -n '4,6p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

show_status() {
    local f=$DRILL_STATE_DIR/status st fin day msg
    if [ ! -s "$f" ]; then
        echo "还没演练过($f 不存在)"
        return 0
    fi
    IFS=$'\t' read -r st fin day msg < "$f"
    if [ "$st" = ok ]; then
        echo "上次演练:$fin 通过,用的是 $day 的备份。$msg"
    else
        echo "上次演练:$fin 没通过,用的是 ${day:-?} 的备份:$msg"
    fi
    if [ -s "$DRILL_STATE_DIR/history.jsonl" ]; then
        echo "最近几次:"
        tail -10 "$DRILL_STATE_DIR/history.jsonl" | sed -E \
            -e 's/^\{"startedAt":"[^"]*","finishedAt":"([^"]*)","ok":(true|false),"day":"?([^",]*)"?,"summary":"([^"]*)".*$/  \1  \2  \3  \4/' \
            -e 's/  true  /  通过    /; s/  false  /  没通过  /'
    fi
    echo "详情:$DRILL_STATE_DIR/last.json、last.log"
}

WANT_DAY=""
case "${1:-}" in
    "") ;;
    --status) show_status; exit 0 ;;
    --date) WANT_DAY=${2:-}; [[ "$WANT_DAY" =~ $DAY_RE ]] || usage; [ $# = 2 ] || usage ;;
    *) usage ;;
esac
[[ "$DRILL_SAMPLE" =~ ^([0-9]+|all)$ ]] || { echo "DRILL_SAMPLE 只能是数字或 all,现在是 $DRILL_SAMPLE" >&2; exit 2; }
for v in DRILL_SAMPLE_RECENT DRILL_MAX_AGE_DAYS DRILL_MAX_DROP_PCT; do
    [[ "${!v}" =~ ^[0-9]+$ ]] || { echo "$v 要是数字,现在是 ${!v}" >&2; exit 2; }
done

# 备份目录本身都没有,就不往下走了(也不替它建出来)
[ -d "$DRILL_SRC" ] || { echo "备份目录 $DRILL_SRC 不存在(DRILL_SRC)" >&2; exit 1; }
command -v flock > /dev/null || { echo "缺 flock(util-linux)" >&2; exit 1; }
mkdir -p "$DRILL_STATE_DIR" || { echo "建不了 $DRILL_STATE_DIR(DRILL_STATE_DIR),看 doc/48 部署那一节" >&2; exit 1; }
exec 9>> "$DRILL_STATE_DIR/.lock"
if ! flock -n 9; then
    echo "[$(date '+%F %T')] 上一次演练还没跑完,这次不跑" >&2
    exit 75
fi
# 输出照常给 cron,另外留一份在 last.log(失败通知里让人去看它)
exec > >(tee "$DRILL_STATE_DIR/last.log") 2>&1
TEE_PID=$!

# ---------- 结果 ----------

START_AT=$(date -Is)
STEP="准备"
PROBLEMS=() NOTES=()
DAY="" W="" PGB="" PG_UP=0 MINIO_PID="" COUNTS_OK=0
PG_VER="" DUMP_BYTES=0 DUMP_SHA="" SCHEMA=0 USERS=0 ADMINS=0 FILES=0 FOLDERS=0 BLOBS=0 NEED=0 NEED_BYTES=0
SNAP_OBJS=0 MISSING=0 ORPHANS=0 SAMPLED=0 SAMPLED_BYTES=0 BAD=0

problem() { PROBLEMS+=("$1"); log "✗ $1"; }
note() { NOTES+=("$1"); log "注意:$1"; }
fatal() { problem "$1"; exit 1; }
mb() {   # 字节数写成人看的大小
    local b=${1:-0}
    if [ "$b" -ge 1073741824 ]; then echo "$(( b / 1073741824 )).$(( b % 1073741824 * 10 / 1073741824 ))GB"
    elif [ "$b" -ge 1048576 ]; then echo "$(( b / 1048576 ))MB"
    elif [ "$b" -ge 1024 ]; then echo "$(( b / 1024 ))KB"
    else echo "${b}B"; fi
}
first_err() { grep -m1 -iE 'error|fatal|unsupported|could not' "$1" || grep -v '^$' "$1" | tail -1 || true; }

# JSON 字符串:和 backup.sh 同一个写法
json_str() {
    local s
    s=$(printf '%s' "$1" | tr -d '\000-\011\013-\037')
    s=${s//\\/\\\\}
    s=${s//\"/\\\"}
    s=${s//$'\n'/\\n}
    printf '"%s"' "$s"
}
json_opt() { if [ -n "$1" ]; then json_str "$1"; else printf null; fi; }
json_arr() {
    local s sep=""
    printf '['
    for s in "$@"; do printf '%s%s' "$sep" "$(json_str "$s")"; sep=","; done
    printf ']'
}

stop_services() {
    if [ -n "$MINIO_PID" ]; then
        kill "$MINIO_PID" 2> /dev/null || true
        for _ in $(seq 40); do kill -0 "$MINIO_PID" 2> /dev/null || break; sleep 0.25; done
        kill -9 "$MINIO_PID" 2> /dev/null || true
        wait "$MINIO_PID" 2> /dev/null || true
        MINIO_PID=""
    fi
    if [ "$PG_UP" = 1 ]; then
        "$PGB/pg_ctl" -D "$W/pg" -m immediate -w stop > /dev/null 2>&1 || true
        PG_UP=0
    fi
}

cleanup() {
    stop_services
    if [ -n "$W" ] && [ -d "$W" ]; then
        if [ "$DRILL_KEEP_WORK" = 1 ]; then
            log "临时目录留着:$W(DRILL_KEEP_WORK=1),看完自己删"
        else
            case "$W" in "$DRILL_WORK"/gopan-restore-drill.*) rm -rf -- "$W" ;; esac
        fi
    fi
}

finish() {
    local rc=$? ok=true st=ok summary fin json body n
    set +e
    trap - EXIT INT TERM
    cleanup
    if [ "$rc" != 0 ] && [ ${#PROBLEMS[@]} = 0 ]; then
        PROBLEMS+=("${STEP}时出错(退出码 $rc),看 last.log")
    fi
    n=${#PROBLEMS[@]}
    if [ "$n" -gt 0 ]; then
        ok=false st=fail
        summary=${PROBLEMS[0]}
        [ "$n" -gt 1 ] && summary="$summary(共 $n 条)"
    else
        summary="库:用户 $USERS、文件 $FILES、blob $BLOBS(要用的 $NEED 个都在快照里);抽查 $SAMPLED 个对象($(mb "$SAMPLED_BYTES"))sha256 全对"
    fi
    # status 是一行、用 tab 分隔,给 backup.sh 和 --status 读:去掉 tab、换行、引号和反斜杠
    summary=$(printf '%s' "$summary" | tr '\t\n"\\' "  ''")
    fin=$(date -Is)
    json=$(printf '{"startedAt":%s,"finishedAt":%s,"ok":%s,"day":%s,"summary":%s,"host":%s,"source":%s,' \
            "$(json_str "$START_AT")" "$(json_str "$fin")" "$ok" "$(json_opt "$DAY")" "$(json_str "$summary")" \
            "$(json_str "$(hostname 2> /dev/null || echo '?')")" "$(json_str "$DRILL_SRC")"
        printf '"dump":{"bytes":%d,"sha256":%s},' "$DUMP_BYTES" "$(json_opt "$DUMP_SHA")"
        printf '"db":{"pgRestore":%s,"schemaVersion":%d,"users":%d,"admins":%d,"files":%d,"folders":%d,"blobs":%d,"neededBlobs":%d,"neededBytes":%d},' \
            "$(json_opt "$PG_VER")" "$SCHEMA" "$USERS" "$ADMINS" "$FILES" "$FOLDERS" "$BLOBS" "$NEED" "$NEED_BYTES"
        printf '"objects":{"inSnapshot":%d,"missing":%d,"orphans":%d,"sampled":%d,"sampledBytes":%d,"bad":%d},' \
            "$SNAP_OBJS" "$MISSING" "$ORPHANS" "$SAMPLED" "$SAMPLED_BYTES" "$BAD"
        printf '"problems":%s,"notes":%s}' "$(json_arr "${PROBLEMS[@]}")" "$(json_arr "${NOTES[@]}")")
    printf '%s\n' "$json" > "$DRILL_STATE_DIR/last.json.tmp" && mv "$DRILL_STATE_DIR/last.json.tmp" "$DRILL_STATE_DIR/last.json"
    printf '%s\n' "$json" >> "$DRILL_STATE_DIR/history.jsonl"
    if [ "$(wc -l < "$DRILL_STATE_DIR/history.jsonl")" -gt 500 ]; then
        tail -400 "$DRILL_STATE_DIR/history.jsonl" > "$DRILL_STATE_DIR/history.jsonl.tmp" \
            && mv "$DRILL_STATE_DIR/history.jsonl.tmp" "$DRILL_STATE_DIR/history.jsonl"
    fi
    printf '%s\t%s\t%s\t%s\n' "$st" "$fin" "$DAY" "$summary" > "$DRILL_STATE_DIR/status.tmp" \
        && mv "$DRILL_STATE_DIR/status.tmp" "$DRILL_STATE_DIR/status"
    if $ok; then
        cp "$DRILL_STATE_DIR/last.json" "$DRILL_STATE_DIR/last-ok.json"
        log "通过:$DAY 的备份能恢复。$summary"
    else
        log "没通过:$summary"
        if [ -n "$DRILL_NOTIFY_CMD" ]; then
            body="备份机 $(hostname 2> /dev/null) 上用 ${DAY:-?} 的备份做的恢复演练没通过:$summary。详情看 $DRILL_STATE_DIR/last.log"
            if ! DRILL_LEVEL=alert DRILL_TITLE="gopan 恢复演练没通过" DRILL_BODY="$body" DRILL_DAY="$DAY" \
                    DRILL_RESULT="$DRILL_STATE_DIR/last.json" timeout 120 sh -c "$DRILL_NOTIFY_CMD" < "$DRILL_STATE_DIR/last.json"; then
                log "DRILL_NOTIFY_CMD 没跑成功(结果照样记下了,主机上的 backup.sh 下次也会发通知)"
            fi
        fi
    fi
    log "结果:$DRILL_STATE_DIR/last.json"
    # 等 tee 把 last.log 写完再退
    exec 1>&- 2>&-
    [ -n "${TEE_PID:-}" ] && wait "$TEE_PID" 2> /dev/null
    $ok && exit 0
    exit 1
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# ---------- 环境 ----------

STEP="检查环境"
log "恢复演练开始:备份目录 $DRILL_SRC"
[ "$(id -u)" != 0 ] || fatal "别用 root 跑:PostgreSQL 不肯以 root 启动。用备份目录的属主或单独的用户跑(crontab -u <用户> -e),见 doc/48"
if [ -z "$DRILL_PG_BIN" ]; then
    DRILL_PG_BIN=$(ls -d /usr/lib/postgresql/*/bin 2> /dev/null | sort -V | tail -1 || true)
    if [ -z "$DRILL_PG_BIN" ] && command -v initdb > /dev/null; then DRILL_PG_BIN=$(dirname "$(command -v initdb)"); fi
fi
PGB=$DRILL_PG_BIN
for t in initdb pg_ctl pg_restore psql createdb; do
    [ -x "$PGB/$t" ] || fatal "找不到 PostgreSQL 的 $t(DRILL_PG_BIN=${PGB:-没设}):要装和线上同版本(或更新)的 PostgreSQL 服务端,见 doc/48"
done
PG_VER=$("$PGB/pg_restore" --version | awk '{print $3}')   # 「pg_restore (PostgreSQL) 17.2 (Debian …)」
command -v "$MINIO_BIN" > /dev/null || fatal "找不到 minio(MINIO_BIN=$MINIO_BIN):放一个和线上同版本的 minio 二进制,见 doc/48"
for t in curl rsync sha256sum timeout; do
    command -v "$t" > /dev/null || fatal "缺 $t"
done
grep -q -- '--aws-sigv4' <<< "$(curl --help all 2> /dev/null)" || fatal "curl 太老,不认 --aws-sigv4(要 7.75 以上)"

# ---------- 挑哪一天 ----------

STEP="找备份"
SNAP_DAYS=$(ls -1 "$DRILL_SRC/minio" 2> /dev/null | grep -E "$DAY_RE" | sort -r || true)
DUMP_DAYS=$(ls -1 "$DRILL_SRC" | sed -nE 's/^db-([0-9]{4}-[0-9]{2}-[0-9]{2})\.dump$/\1/p' | sort -r || true)
if [ -n "$WANT_DAY" ]; then
    [ -d "$DRILL_SRC/minio/$WANT_DAY" ] || fatal "没有 $WANT_DAY 的对象快照 minio/$WANT_DAY/"
    [ -s "$DRILL_SRC/db-$WANT_DAY.dump" ] || fatal "没有 $WANT_DAY 的数据库导出 db-$WANT_DAY.dump"
    DAY=$WANT_DAY
else
    for d in $SNAP_DAYS; do
        if [ -s "$DRILL_SRC/db-$d.dump" ]; then DAY=$d; break; fi
    done
    newest_snap=$(head -1 <<< "$SNAP_DAYS") newest_dump=$(head -1 <<< "$DUMP_DAYS")
    [ -n "$DAY" ] || fatal "$DRILL_SRC 里找不到同一天的数据库导出和对象快照(快照最新是 ${newest_snap:-没有},导出最新是 ${newest_dump:-没有})"
    newest=$(printf '%s\n%s\n' "$newest_snap" "$newest_dump" | sort -r | head -1)
    if [ "$newest" != "$DAY" ]; then
        note "比 $DAY 新的 $newest 不完整(快照最新 ${newest_snap:-没有},导出最新 ${newest_dump:-没有}),演练用的是 $DAY"
    fi
    age=$(( ( $(date -d "$(date +%F)" +%s) - $(date -d "$DAY" +%s) ) / 86400 ))
    if [ "$age" -gt "$DRILL_MAX_AGE_DAYS" ]; then
        problem "最新一份完整的备份是 $DAY,已经 $age 天了(超过 $DRILL_MAX_AGE_DAYS 天):主机上的备份可能停了,或者异地一直没成功"
    fi
fi
SNAP=$DRILL_SRC/minio/$DAY
DUMP_SRC=$DRILL_SRC/db-$DAY.dump
log "演练 $DAY 的备份:$(basename "$DUMP_SRC") + minio/$DAY/"

# 源备份的指纹:演练只读它们,前后必须一样。不算链接数(第二天的备份会给没变的文件加硬链接)
fingerprint() {
    { stat -c '%n %i %s %Y' "$DUMP_SRC"; find "$SNAP" -printf '%P %i %s %T@ %y\n' | LC_ALL=C sort; } 2> /dev/null \
        | sha256sum | cut -c1-64 || true
}
FP_BEFORE=$(fingerprint)

# ---------- 临时目录 ----------

STEP="准备临时目录"
[ -d "$DRILL_WORK" ] || fatal "临时目录的上级 $DRILL_WORK 不存在(DRILL_WORK)"
W=$(mktemp -d "$DRILL_WORK/gopan-restore-drill.XXXXXX")
chmod 700 "$W"
# unix socket 的路径有长度上限(107 字节)
[ ${#W} -le 80 ] || fatal "临时目录路径太长($W),unix socket 放不下:DRILL_WORK 换个短点的"
avail() { df -B1 --output=avail "$1" | tail -1 | tr -dc '0-9'; }
DUMP_BYTES=$(stat -c %s "$DUMP_SRC")
need=$(( DUMP_BYTES * 12 + 268435456 ))   # 导出拷一份 + 恢复出来的库(按导出的 10 倍估)+ 256MB 余量
have=$(avail "$W")
[ "${have:-0}" -ge "$need" ] || fatal "临时目录 $DRILL_WORK 空间不够:剩 $(mb "$have"),恢复数据库大约要 $(mb "$need")"

# ---------- 数据库 ----------

STEP="恢复数据库"
cp "$DUMP_SRC" "$W/db.dump"
DUMP_SHA=$(sha256sum "$W/db.dump" | cut -c1-64)
if ! "$PGB/pg_restore" -l "$W/db.dump" > "$W/toc.txt" 2> "$W/toc.err"; then
    if grep -q 'unsupported version' "$W/toc.err"; then
        fatal "这台机器的 pg_restore 是 $PG_VER,读不了这份导出(是更新版本的 PostgreSQL 导的,线上是 17):装同版本或更新的 PostgreSQL,见 doc/48"
    fi
    fatal "导出读不出来,文件坏了或不完整:$(first_err "$W/toc.err" | cut -c1-300)"
fi
"$PGB/initdb" -D "$W/pg" -U drill -A trust -E UTF8 --locale=C --no-sync > "$W/initdb.log" 2>&1 \
    || fatal "initdb 失败:$(tail -1 "$W/initdb.log")"
cat >> "$W/pg/postgresql.conf" <<EOF

# 恢复演练的临时实例:不开 TCP,socket 只在临时目录里;数据做完就删,不用落盘
listen_addresses = ''
unix_socket_directories = '$W'
unix_socket_permissions = 0700
fsync = off
synchronous_commit = off
full_page_writes = off
max_connections = 10
EOF
"$PGB/pg_ctl" -D "$W/pg" -l "$W/pg.log" -w -t 60 start > /dev/null 2>&1 9>&- \
    || fatal "临时 PostgreSQL 起不来:$(tail -1 "$W/pg.log")"
PG_UP=1
pgc() { "$PGB/$1" -h "$W" -U drill "${@:2}"; }
q() { pgc psql -d gopan -X -q -A -t -v ON_ERROR_STOP=1 -c "$1"; }
pgc createdb gopan
[ -z "$(q "show listen_addresses")" ] || fatal "临时 PostgreSQL 开了 TCP 监听,不该这样"
log "pg_restore(PostgreSQL $PG_VER)..."
if ! pgc pg_restore -d gopan --no-owner --no-privileges "$W/db.dump" 2> "$W/restore.err"; then
    fatal "pg_restore 没恢复干净:$(first_err "$W/restore.err" | cut -c1-300)"
fi

STEP="核对数据库"
for t in users nodes blobs; do
    [ "$(q "select to_regclass('public.$t') is not null")" = t ] || fatal "恢复出来的库里没有 $t 表"
done
SCHEMA=$(q "select coalesce(max(version_id), 0) from goose_db_version where is_applied" 2> /dev/null || echo 0)
USERS=$(q "select count(*) from users")
ADMINS=$(q "select count(*) from users where is_admin")
FILES=$(q "select count(*) from nodes where kind = 'file'")
FOLDERS=$(q "select count(*) from nodes where kind = 'folder'")
BLOBS=$(q "select count(*) from blobs")
# 要用的 blob:引用计数没归零,或者还有文件 / 历史版本指着它(计数出错也不放过)
REFS="b.ref_count > 0 or exists (select 1 from nodes n where n.blob_id = b.id)"
if [ "$(q "select to_regclass('public.node_versions') is not null")" = t ]; then
    REFS="$REFS or exists (select 1 from node_versions v where v.blob_id = b.id)"
fi
NEED=$(q "select count(*) from blobs b where $REFS")
NEED_BYTES=$(q "select coalesce(sum(size), 0) from blobs b where $REFS")
log "库:迁移版本 $SCHEMA,用户 $USERS(管理员 $ADMINS),文件 $FILES,文件夹 $FOLDERS,blob $BLOBS(要用的 $NEED 个,$(mb "$NEED_BYTES"))"
[ "$USERS" -gt 0 ] || problem "恢复出来的库里一个用户都没有"
[ "$ADMINS" -gt 0 ] || note "库里没有管理员账号"
# 和上次演练比(不管上次过没过,只要上次库恢复出来了):文件数掉了一大截多半是出事了。
# 真是自己删的,这次报一回,下次就以这次为准。指定 --date 的不比、也不更新
if [ -z "$WANT_DAY" ]; then
    if [ -s "$DRILL_STATE_DIR/last.counts" ]; then
        read -r pday pusers pfiles pblobs < "$DRILL_STATE_DIR/last.counts" || true
        log "上次($pday):用户 $pusers,文件 $pfiles,blob $pblobs"
        if [ "$DRILL_MAX_DROP_PCT" -gt 0 ] && [ "${pfiles:-0}" -ge 20 ] \
                && [ $(( FILES * 100 )) -lt $(( pfiles * (100 - DRILL_MAX_DROP_PCT) )) ]; then
            problem "文件数从上次($pday)的 $pfiles 掉到了 $FILES,少了 ${DRILL_MAX_DROP_PCT}% 以上:是大批删除,还是备份的库不对?(真是删的,下次演练就以这次为准)"
        fi
    fi
    echo "$DAY $USERS $FILES $BLOBS" > "$DRILL_STATE_DIR/last.counts"
fi

# ---------- 对象:库里要用的一个都不能少 ----------

STEP="核对对象"
[ -f "$SNAP/.minio.sys/format.json" ] || problem "快照里没有 .minio.sys/format.json,MinIO 认不出这份数据"
BLOBDIR=$SNAP/$DRILL_BUCKET/blobs
: > "$W/snap.txt"
if [ -d "$BLOBDIR" ]; then
    # MinIO 单盘的布局:<桶>/blobs/<前两位>/<sha256>/xl.meta(大对象另有 <uuid>/part.N)
    find "$BLOBDIR" -mindepth 3 -maxdepth 3 -name xl.meta -printf '%h\n' | sed 's|.*/||' | LC_ALL=C sort -u > "$W/snap.txt"
    empty=$(find "$BLOBDIR" -mindepth 3 -maxdepth 3 -name xl.meta -size 0 | wc -l)
    [ "$empty" = 0 ] || problem "快照里有 $empty 个对象的 xl.meta 是空文件"
fi
SNAP_OBJS=$(wc -l < "$W/snap.txt")
q "select sha256 from blobs b where $REFS" | LC_ALL=C sort -u > "$W/need.txt"
q "select sha256 from blobs" | LC_ALL=C sort -u > "$W/all.txt"
LC_ALL=C comm -23 "$W/need.txt" "$W/snap.txt" > "$W/missing.txt"
MISSING=$(wc -l < "$W/missing.txt")
ORPHANS=$(LC_ALL=C comm -13 "$W/all.txt" "$W/snap.txt" | wc -l)
gone=$(LC_ALL=C comm -23 "$W/all.txt" "$W/need.txt" | LC_ALL=C comm -23 - "$W/snap.txt" | wc -l)
log "快照里 $SNAP_OBJS 个对象;库里要用的 $NEED 个,缺 $MISSING 个"
if [ "$MISSING" -gt 0 ]; then
    problem "库里要用的 $MISSING 个 blob 在快照里没有对象,这些文件恢复不回来:$(head -3 "$W/missing.txt" | cut -c1-12 | sed 's/$/…/' | paste -sd' ')"
fi
[ "$ORPHANS" = 0 ] || log "快照里有 $ORPHANS 个对象库里没有(导出之后才传的,或等着回收的),不影响恢复"
[ "$gone" = 0 ] || log "库里有 $gone 个已经没人用的 blob 在快照里没有对象(已回收),不影响恢复"

# ---------- 抽样取出来核对 sha256 ----------

STEP="抽样拷对象"
if [ "$DRILL_SAMPLE" = all ]; then
    sql="select sha256, size from blobs b where $REFS"
else
    sql="with need as (select sha256, size, created_at from blobs b where $REFS),
         recent as (select sha256, size from need order by created_at desc limit $DRILL_SAMPLE_RECENT),
         rnd as (select sha256, size from need where sha256 not in (select sha256 from recent) order by random() limit $DRILL_SAMPLE)
         select * from recent union all select * from rnd"
fi
# 缺的上面已经记过了,只抽快照里有的
q "$sql" | awk -F'|' 'NR == FNR { have[$1] = 1; next } ($1 in have)' "$W/snap.txt" - > "$W/sample.txt"
SAMPLED=$(wc -l < "$W/sample.txt")
SAMPLED_BYTES=$(awk -F'|' '{ s += $2 } END { printf "%d", s }' "$W/sample.txt")

if [ "$SAMPLED" = 0 ]; then
    [ "$NEED" = 0 ] && note "库里没有文件,没有对象可抽查"
else
    need=$(( SAMPLED_BYTES + SAMPLED_BYTES / 10 + 104857600 ))
    have=$(avail "$W")
    [ "${have:-0}" -ge "$need" ] || fatal "临时目录 $DRILL_WORK 空间不够:剩 $(mb "$have"),抽查的 $SAMPLED 个对象要拷 $(mb "$SAMPLED_BYTES")"
    # 只拷 format.json 和抽中的对象目录:不拷 .minio.sys/config(里面可能有别的服务的凭据)、不用硬链接
    # (MinIO 启动和读的时候会往数据目录里写东西,只能让它写在拷贝上)
    { echo ".minio.sys/format.json"
      awk -F'|' -v b="$DRILL_BUCKET" '{ print b "/blobs/" substr($1, 1, 2) "/" $1 }' "$W/sample.txt"
    } > "$W/copy.list"
    log "拷 $SAMPLED 个对象($(mb "$SAMPLED_BYTES"))到临时目录 ..."
    mkdir -p "$W/minio"
    rsync -a -r --files-from="$W/copy.list" "$SNAP"/ "$W/minio"/ 2> "$W/rsync.err" \
        || fatal "从快照拷对象出来失败:$(first_err "$W/rsync.err" | cut -c1-300)"

    STEP="起临时 MinIO"
    free_port() {
        local p
        for _ in $(seq 50); do
            p=$(( 20000 + RANDOM % 40000 ))
            if ! (exec 3<> "/dev/tcp/127.0.0.1/$p") 2> /dev/null; then echo "$p"; return 0; fi
        done
        return 1
    }
    rand_hex() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
    PORT=$(free_port) CPORT=$(free_port)
    MU=drill$(rand_hex 6) MP=$(rand_hex 24)   # 一次性的账号密码,只给这个临时实例用
    ( umask 077; printf 'user = "%s:%s"\n' "$MU" "$MP" > "$W/curl.cfg" )
    env -i PATH="$PATH" HOME="$W" MINIO_ROOT_USER="$MU" MINIO_ROOT_PASSWORD="$MP" MINIO_BROWSER=off \
        "$MINIO_BIN" server "$W/minio" --address "127.0.0.1:$PORT" --console-address "127.0.0.1:$CPORT" \
        --certs-dir "$W/certs" > "$W/minio.log" 2>&1 < /dev/null 9>&- &
    MINIO_PID=$!
    ready=0
    for _ in $(seq 120); do
        if curl -sf -o /dev/null "http://127.0.0.1:$PORT/minio/health/ready" < /dev/null; then ready=1; break; fi
        kill -0 "$MINIO_PID" 2> /dev/null || fatal "临时 MinIO 起不来:$(tail -1 "$W/minio.log" | cut -c1-300)"
        sleep 0.5
    done
    [ "$ready" = 1 ] || fatal "临时 MinIO 一分钟还没起来:$(tail -1 "$W/minio.log" | cut -c1-300)"

    STEP="核对抽样对象的 sha256"
    log "从临时 MinIO 取 $SAMPLED 个对象核对 sha256 ..."
    : > "$W/bad.txt"
    while IFS='|' read -r sha size; do
        url="http://127.0.0.1:$PORT/$DRILL_BUCKET/blobs/${sha:0:2}/$sha"
        if got=$(curl -sS --fail --max-time 1800 -K "$W/curl.cfg" --aws-sigv4 "aws:amz:us-east-1:s3" "$url" \
                    2> "$W/curl.err" < /dev/null | sha256sum | cut -c1-64); then
            [ "$got" = "$sha" ] || echo "${sha:0:12}…($(mb "$size"))内容对不上" >> "$W/bad.txt"
        else
            echo "${sha:0:12}…($(mb "$size"))取不出来:$(tail -1 "$W/curl.err" | cut -c1-120)" >> "$W/bad.txt"
        fi
    done < "$W/sample.txt"
    BAD=$(wc -l < "$W/bad.txt")
    if [ "$BAD" -gt 0 ]; then
        problem "抽查的 $SAMPLED 个对象里有 $BAD 个不对:$(head -3 "$W/bad.txt" | paste -sd';')"
    else
        log "抽查 $SAMPLED 个对象($(mb "$SAMPLED_BYTES")),sha256 全对"
    fi
fi

# ---------- 源备份没被动过 ----------

STEP="核对源备份没被动过"
stop_services
FP_AFTER=$(fingerprint)
if [ "$FP_BEFORE" != "$FP_AFTER" ]; then
    problem "演练期间源备份变了(导出或快照里的文件有增删改):多半是撞上了主机的备份同步,把演练挪到备份之后再跑;演练本身只读源备份"
fi
