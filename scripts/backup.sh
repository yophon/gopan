#!/usr/bin/env bash
# gopan 每日备份(doc/42):数据库导出 + MinIO 对象。cron 写法见 doc/09「备份与恢复」。
#
# 对象怎么备份由 BACKUP_MINIO_MODE 定(默认 auto):
#   sync —— 配了 BACKUP_OFFSITE_SSH 时的默认。对象每天增量同步到异地,异地按天留一份完整的目录快照
#            (minio/<日期>/,没变的文件和前一天的硬链接共用,不占第二份空间);本机不再打对象包。
#            每天只传新增、变了的文件。删掉的对象在之前那几天的快照里还在,保留 BACKUP_OFFSITE_KEEP_DAYS 天。
#   tar  —— 没配异地(或配了 BACKUP_REMOTE 走 rclone)时的默认,和以前一样每天在本机打一份全量 tar。
#            每份 tar ≈ 当前用量,KEEP_DAYS 份同时躺在盘上:小盘务必调低(如 KEEP_DAYS=2),
#            否则"备份"本身就是撑爆磁盘的元凶——盘满会连带打挂同机所有服务。所以下面有一道水位预检。
#
# 每次跑完把结果报给 gopan(gopan admin backup-report):管理页「备份」那块显示时间、大小、
# 异地成没成功、异地还剩多少空间;失败照旧发通知。
#
# 备份机上装了每周的恢复演练(scripts/restore_drill.sh,doc/48)的话,顺路读一下它上次的结果:
# 没通过就发一次严重通知,超过 BACKUP_DRILL_STALE_DAYS 天没跑就提醒。没装就什么都不做。
set -euo pipefail

BACKUP_DIR=${BACKUP_DIR:-/var/backups/gopan}
KEEP_DAYS=${KEEP_DAYS:-7}
# 异地(有第二台机器时的首选):BACKUP_OFFSITE_SSH 填 ssh 别名或 user@host,需先配好免密。
# 备份机上要有 bash 和 rsync。
BACKUP_OFFSITE_SSH=${BACKUP_OFFSITE_SSH:-}
BACKUP_OFFSITE_DIR=${BACKUP_OFFSITE_DIR:-/srv/gopan-backup}
BACKUP_OFFSITE_KEEP_DAYS=${BACKUP_OFFSITE_KEEP_DAYS:-30}
BACKUP_MINIO_MODE=${BACKUP_MINIO_MODE:-auto}
# 恢复演练写结果的地方(备份机上),和 restore_drill.sh 的 DRILL_STATE_DIR 对应
BACKUP_DRILL_STATUS=${BACKUP_DRILL_STATUS:-$BACKUP_OFFSITE_DIR/.restore-drill/status}
BACKUP_DRILL_STALE_DAYS=${BACKUP_DRILL_STALE_DAYS:-15}
COMPOSE="docker compose -f docker-compose.prod.yml"
# 补跑、测试时可以指定日期;平时就是今天
STAMP=${BACKUP_STAMP:-$(date +%F)}
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=10"
# 运行中 MinIO 的临时目录:正在写的对象、回收站、分片上传的半成品,不备份
MINIO_EXCLUDES=(--exclude=/.minio.sys/tmp/ --exclude=/.minio.sys/multipart/)

MODE=tar
case "$BACKUP_MINIO_MODE" in
    auto) if [ -n "$BACKUP_OFFSITE_SSH" ] && [ -z "${BACKUP_REMOTE:-}" ]; then MODE=sync; fi ;;
    sync|tar) MODE=$BACKUP_MINIO_MODE ;;
esac

log() { echo "[$(date '+%F %T')] $*"; }
warn() { echo "[$(date '+%F %T')] 警告:$*" >&2; }
# 在备份机上跑命令。要跑一段脚本就 `off bash -s -- 参数… <<'EOF'`:heredoc 加了引号,本机不展开
off() { ssh $SSH_OPTS "$BACKUP_OFFSITE_SSH" "$@"; }

# --status:人查"上次成功是什么时候"、异地还剩多少。
if [ "${1:-}" = "--status" ]; then
    echo "对象备份方式:$MODE"
    echo "本地最新 dump:$(ls -1t "$BACKUP_DIR"/db-*.dump 2>/dev/null | head -1 || true)"
    echo "异地上次成功:$(cat "$BACKUP_DIR/.offsite-ok" 2>/dev/null || echo '从未成功')"
    if [ -f "$BACKUP_DIR/.offsite-fail" ]; then echo "异地上次失败:$(cat "$BACKUP_DIR/.offsite-fail")"; fi
    if [ -n "$BACKUP_OFFSITE_SSH" ]; then
        echo "异地目录:$BACKUP_OFFSITE_SSH:$BACKUP_OFFSITE_DIR"
        off bash -s -- "$BACKUP_OFFSITE_DIR" "$BACKUP_DRILL_STATUS" <<'EOF' || echo "异地不可达或目录不存在"
cd "$1" || exit 1
echo "剩余 / 总量:$(df -h --output=avail,size . | tail -1 | xargs)"
echo "占用(快照之间共用的文件只算一次):$(du -sh . | cut -f1)"
echo "数据库导出:$(ls -1 | grep -c '^db-.*\.dump$') 份,最新 $(ls -1 | grep '^db-.*\.dump$' | tail -1)"
echo "对象快照:$(ls -1 minio 2>/dev/null | grep -cE '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') 份:$(ls -1 minio 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' | xargs)"
ls -1 | grep '^minio-.*\.tar\.gz$' | sed 's/^/旧格式对象包:/'
if [ -s "$2" ]; then
    IFS=$'\t' read -r st fin day msg < "$2"
    if [ "$st" = ok ]; then echo "恢复演练:$fin 通过(用的是 $day 的备份)"; else echo "恢复演练:$fin 没通过(用的是 ${day:-?} 的备份):$msg"; fi
else
    echo "恢复演练:备份机上没跑过(doc/48)"
fi
true
EOF
    else
        echo '未配置 BACKUP_OFFSITE_SSH'
    fi
    exit 0
fi

# ---------- 结果报给 gopan ----------

START_AT=$(date -Is)
STEP="准备"
ERR=""
DB_BYTES=0
OFFSITE_FAILED=0
OFF_ERR=""
OFF_FREE=0 OFF_TOTAL=0 OFF_USED=0 OFF_SNAPS=0 OFF_OLDEST="" OFF_NEWEST=""
DRILL_LINE=""

gopan_admin() { $COMPOSE exec -T gopan gopan admin "$@"; }
gopan_notify() {
    gopan_admin notify "$@" < /dev/null > /dev/null 2>&1 \
        || warn "没能通知 gopan(容器没起来?)"
}
# JSON 字符串:转义反斜杠、引号,换行变 \n,其余控制字符去掉
json_str() {
    local s
    s=$(printf '%s' "$1" | tr -d '\000-\011\013-\037')
    s=${s//\\/\\\\}
    s=${s//\"/\\\"}
    s=${s//$'\n'/\\n}
    printf '"%s"' "$s"
}
json_opt() { if [ -n "$1" ]; then json_str "$1"; else printf null; fi; }
report_json() {
    local ok=$1 local_bytes offsite=null
    local_bytes=$(du -sb "$BACKUP_DIR" 2>/dev/null | cut -f1)
    if [ -n "$BACKUP_OFFSITE_SSH" ]; then
        local off_ok=true last_ok
        [ "$OFFSITE_FAILED" = 1 ] && off_ok=false
        last_ok=$(cat "$BACKUP_DIR/.offsite-ok" 2>/dev/null || true)
        offsite=$(printf '{"target":%s,"ok":%s,"error":%s,"lastOkAt":%s,"freeBytes":%d,"totalBytes":%d,"usedBytes":%d,"snapshots":%d,"oldest":%s,"newest":%s}' \
            "$(json_str "$BACKUP_OFFSITE_SSH:$BACKUP_OFFSITE_DIR")" "$off_ok" "$(json_opt "$OFF_ERR")" "$(json_opt "$last_ok")" \
            "${OFF_FREE:-0}" "${OFF_TOTAL:-0}" "${OFF_USED:-0}" "${OFF_SNAPS:-0}" "$(json_opt "$OFF_OLDEST")" "$(json_opt "$OFF_NEWEST")")
    fi
    printf '{"startedAt":%s,"finishedAt":%s,"ok":%s,"error":%s,"mode":"%s","localBytes":%d,"dbBytes":%d,"offsite":%s}\n' \
        "$(json_str "$START_AT")" "$(json_str "$(date -Is)")" "$ok" "$(json_opt "$ERR")" "$MODE" \
        "${local_bytes:-0}" "${DB_BYTES:-0}" "$offsite"
}
report() {
    local rc=$? ok=false
    set +e
    if [ "$rc" = 0 ] || [ "$rc" = 9 ]; then
        ok=true
    elif [ -z "$ERR" ]; then
        ERR="${STEP}时出错(退出码 $rc),看 /var/log/gopan-backup.log"
    fi
    # 3.34.0 之前的 gopan 不认 backup-report:退回到只报平安
    if ! report_json "$ok" | gopan_admin backup-report > /dev/null 2>&1; then
        warn "没能把这次的结果报给 gopan(容器没起来,或 gopan 是 3.34.0 之前的版本)"
        [ "$ok" = true ] && gopan_notify --heartbeat backup
    fi
    case "$rc" in
        0) ;;
        9) gopan_notify --level warn --title "异地备份失败" \
               --body "本地备份已完成,推到 $BACKUP_OFFSITE_SSH 失败:${OFF_ERR:-原因看日志}。看 /var/log/gopan-backup.log,或 ./scripts/backup.sh --status。" ;;
        *) gopan_notify --level alert --title "备份失败" --body "$ERR($(date '+%F %T'))" ;;
    esac
}
trap report EXIT

fail() { ERR=$1; echo "[$(date '+%F %T')] 中止:$1" >&2; exit "${2:-1}"; }

case "$BACKUP_MINIO_MODE" in
    auto|tar) ;;
    sync) [ -n "$BACKUP_OFFSITE_SSH" ] || fail "BACKUP_MINIO_MODE=sync 要同时配 BACKUP_OFFSITE_SSH" 2 ;;
    *) fail "BACKUP_MINIO_MODE 只能是 auto / sync / tar,现在是 $BACKUP_MINIO_MODE" 2 ;;
esac
case "$BACKUP_OFFSITE_DIR" in
    /?*) ;;
    *) fail "BACKUP_OFFSITE_DIR 要是绝对路径、不能是 /,现在是 '$BACKUP_OFFSITE_DIR'" 2 ;;
esac
if [ -n "$BACKUP_OFFSITE_SSH" ] && ! command -v rsync > /dev/null; then
    fail "配了 BACKUP_OFFSITE_SSH 但本机没有 rsync" 2
fi

mkdir -p "$BACKUP_DIR"

STEP="找 MinIO 数据卷"
VOLUME=$(docker volume ls -q | grep miniodata | head -1 || true)
[ -n "$VOLUME" ] || fail "找不到 MinIO 的数据卷(docker volume ls 里没有 *miniodata*)"
VOLPATH=$(docker volume inspect "$VOLUME" --format '{{.Mountpoint}}')

# 水位预检:要在本机写的量对比可用空间,留 20% 余量。tar 模式要写一整份对象包(按未压缩大小算,
# 压缩后只会更小);sync 模式本机只写数据库导出(按库大小算)。
STEP="检查本机空间"
if [ "$MODE" = tar ]; then
    NEED=$(du -sb "$VOLPATH" | cut -f1)
else
    NEED=$($COMPOSE exec -T postgres psql -U gopan -d gopan -tAc "select pg_database_size('gopan')" | tr -dc '0-9')
fi
AVAIL=$(df -B1 --output=avail "$BACKUP_DIR" | tail -1)
if [ "$AVAIL" -lt $(( ${NEED:-0} * 12 / 10 )) ]; then
    echo "  调低 KEEP_DAYS、清理旧备份,或把 BACKUP_DIR 挪到别的盘。宁可这次不备份,也不能写满盘。" >&2
    fail "本机空间不够:可用 $(( AVAIL / 1048576 ))MB < 需要 $(( NEED * 12 / 10 / 1048576 ))MB"
fi

# 先写到临时名,做完再改名:中途失败不会留下一个看着像备份的半截文件
STEP="导出数据库"
log "pg_dump ..."
$COMPOSE exec -T postgres pg_dump -U gopan -Fc gopan > "$BACKUP_DIR/.db-$STAMP.dump.tmp"
mv "$BACKUP_DIR/.db-$STAMP.dump.tmp" "$BACKUP_DIR/db-$STAMP.dump"
DB_BYTES=$(stat -c %s "$BACKUP_DIR/db-$STAMP.dump")

if [ "$MODE" = tar ]; then
    STEP="打包 MinIO 数据卷"
    log "minio volume tar ..."
    docker run --rm -v "$VOLUME":/data:ro -v "$BACKUP_DIR":/backup debian:bookworm-slim \
        tar czf "/backup/.minio-$STAMP.tar.gz.tmp" -C /data .
    mv "$BACKUP_DIR/.minio-$STAMP.tar.gz.tmp" "$BACKUP_DIR/minio-$STAMP.tar.gz"
fi

# sync 模式下本机不再有新的对象包,以前留下的照样按 KEEP_DAYS 过期
STEP="清理本机旧备份"
find "$BACKUP_DIR" -maxdepth 1 -name 'db-*.dump' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -name 'minio-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -name '.*.tmp' -mmin +60 -delete   # 以前中途失败留下的半截

# ---------- 异地 ----------
# 本地备份此刻已经完成,所以这里失败不影响本地那份 —— 但绝不能静默:写醒目警告和失败时间戳,
# 报给 gopan(管理页挂提醒 + 通知),并以独立退出码 9 收尾(9 = 本地成功、仅异地失败)。

offsite_fail() {
    OFF_ERR=$1
    warn "异地备份失败:$1。本地备份已完成,异地副本没更新。"
    echo "  排查:$BACKUP_OFFSITE_SSH 是否可达、免密是否失效、盘满没满;试 ./scripts/backup.sh --status" >&2
    date -Is > "$BACKUP_DIR/.offsite-fail"
    OFFSITE_FAILED=1
}

# 出错输出里挑一句说人话
err_line() {
    if grep -q 'No space left on device' "$1"; then
        echo "异地盘满了(No space left on device)"
    else
        grep -v '^$' "$1" | tail -1 | cut -c1-300
    fi
}

# 异地剩余空间、占用和快照情况,给管理页看;顺带捎回恢复演练的结果(一行)。拿不到就留 0,不算失败
offsite_stats() {
    local out snaps
    out=$(off bash -s -- "$BACKUP_OFFSITE_DIR" "$BACKUP_DRILL_STATUS" 2>/dev/null <<'EOF'
cd "$1" || exit 1
df -B1 --output=avail,size . | tail -1
du -sb . | cut -f1
ls -1 minio 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' | sort
if [ -s "$2" ]; then printf 'drill\t%s\n' "$(head -1 "$2")"; fi
true
EOF
    ) || return 0
    read -r OFF_FREE OFF_TOTAL <<< "$(sed -n 1p <<< "$out")"
    OFF_USED=$(sed -n 2p <<< "$out")
    snaps=$(sed -n '3,$p' <<< "$out" | grep -E '^[0-9]' || true)
    OFF_SNAPS=$(grep -c . <<< "$snaps" || true)
    OFF_OLDEST=$(head -1 <<< "$snaps")
    OFF_NEWEST=$(tail -1 <<< "$snaps")
    DRILL_LINE=$(grep $'^drill\t' <<< "$out" | cut -f2- || true)
}

# 备份机上的恢复演练(doc/48):同一次没通过的结果只发一次严重通知;演练跑过、但超过
# BACKUP_DRILL_STALE_DAYS 天没再跑,发提醒(一周最多一次)。没装演练(没有结果)就什么都不做。
# 只看不改备份机上的东西;出什么错都不影响这次备份的成败。
drill_check() {
    local st fin day msg seen age dir
    [ -n "$DRILL_LINE" ] || return 0
    IFS=$'\t' read -r st fin day msg <<< "$DRILL_LINE"
    dir=$(dirname "$BACKUP_DRILL_STATUS")
    if [ "$st" = ok ]; then
        log "恢复演练:上次 $fin 通过(用的是 $day 的备份)"
    else
        warn "恢复演练:上次 $fin 没通过(用的是 ${day:-?} 的备份):$msg"
        seen=$(cat "$BACKUP_DIR/.drill-notified" 2>/dev/null || true)
        if [ "$fin" != "$seen" ]; then
            if gopan_admin notify --level alert --title "恢复演练没通过" \
                    --body "备份机上用 ${day:-?} 的备份做的恢复演练($fin)没通过:$msg。这份备份可能恢复不回来。详情看 $BACKUP_OFFSITE_SSH:$dir/last.log,判据见 doc/48。" \
                    < /dev/null > /dev/null 2>&1; then
                echo "$fin" > "$BACKUP_DIR/.drill-notified"
            else
                warn "没能通知 gopan(容器没起来?),下次备份再发"
            fi
        fi
    fi
    age=$(( ( $(date +%s) - $(date -d "$fin" +%s 2>/dev/null || date +%s) ) / 86400 ))
    if [ "$age" -gt "$BACKUP_DRILL_STALE_DAYS" ] && [ -z "$(find "$BACKUP_DIR/.drill-stale-notified" -mtime -7 2>/dev/null)" ]; then
        warn "恢复演练 $age 天没跑了(上次 $fin)"
        if gopan_admin notify --level warn --title "恢复演练停了" \
                --body "备份机上的恢复演练 $age 天没跑了(上次 $fin)。看 $BACKUP_OFFSITE_SSH 上的 cron 和 $dir/last.log,见 doc/48。" \
                < /dev/null > /dev/null 2>&1; then
            touch "$BACKUP_DIR/.drill-stale-notified"
        fi
    fi
}

offsite_sync() {
    local d=$BACKUP_OFFSITE_DIR tmp
    tmp=$(mktemp)
    # 1) 数据库导出(小、最要紧,先推)。--partial-dir:断了的半截文件不会冒充一份备份
    log "rsync db -> $BACKUP_OFFSITE_SSH:$d ..."
    if ! off "mkdir -p '$d/minio'" 2> "$tmp"; then
        offsite_fail "连不上备份机,或在上面建不了备份目录:$(err_line "$tmp")"; rm -f "$tmp"; return
    fi
    if ! rsync -a --partial-dir=.rsync-partial --include='db-*.dump' --exclude='*' -e "ssh $SSH_OPTS" \
            "$BACKUP_DIR"/ "$BACKUP_OFFSITE_SSH:$d/" 2> "$tmp"; then
        offsite_fail "推数据库导出失败:$(err_line "$tmp")"; rm -f "$tmp"; return
    fi

    # 2) 对象:同步进 minio/.incomplete-<日期>/,成功后改名成 minio/<日期>/。
    #    --link-dest 指向上一份快照:没变的文件直接硬链接过去,不传也不占空间。
    local snaps prev work=".incomplete-$STAMP" link=()
    snaps=$(off "ls -1A '$d/minio'") || { offsite_fail "列不出异地的对象快照"; rm -f "$tmp"; return; }
    prev=$(grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' <<< "$snaps" | awk -v s="$STAMP" '$0 < s' | sort | tail -1 || true)
    if [ -n "$prev" ]; then link=(--link-dest="$d/minio/$prev"); fi
    # 同一天补跑:把已有的当天快照挪回来接着同步
    if grep -qx "$STAMP" <<< "$snaps" && ! grep -qx "$work" <<< "$snaps"; then
        off "mv '$d/minio/$STAMP' '$d/minio/$work'" || { offsite_fail "挪不动当天已有的快照"; rm -f "$tmp"; return; }
    fi

    # 先空跑一遍算出这次要传多少,异地空间不够就别开始(写满了会连别的东西一起拖垮)
    local need avail rc pass
    rsync -a --delete --dry-run --stats "${MINIO_EXCLUDES[@]}" "${link[@]}" -e "ssh $SSH_OPTS" \
        "$VOLPATH"/ "$BACKUP_OFFSITE_SSH:$d/minio/$work/" > "$tmp" 2>&1 || true
    need=$(grep -E '^Total transferred file size' "$tmp" | tr -dc '0-9' || true)
    avail=$(off "df -B1 --output=avail '$d' | tail -1" | tr -dc '0-9' || true)
    if [ -n "$need" ] && [ -n "$avail" ] && [ "$avail" -lt $(( need + need / 10 + 104857600 )) ]; then
        offsite_fail "异地空间不足:剩 $(( avail / 1048576 ))MB,这次要传 $(( need / 1048576 ))MB,另外至少留 100MB 余量"; rm -f "$tmp"; return
    fi
    log "rsync minio -> $BACKUP_OFFSITE_SSH:$d/minio/$STAMP(上一份 ${prev:-无},这次传 $(( ${need:-0} / 1048576 ))MB)..."
    # 跑两遍:第二遍只补第一遍期间新写的对象,把运行中拷贝的那道缝再缩小。
    # 24 = 传的时候有文件没了(运行中的 MinIO 刚删了对象),不算失败
    for pass in 1 2; do
        rc=0
        rsync -a --delete --numeric-ids "${MINIO_EXCLUDES[@]}" "${link[@]}" -e "ssh $SSH_OPTS" \
            "$VOLPATH"/ "$BACKUP_OFFSITE_SSH:$d/minio/$work/" 2> "$tmp" || rc=$?
        if [ "$rc" != 0 ] && [ "$rc" != 24 ]; then
            offsite_fail "同步对象失败:$(err_line "$tmp")"; rm -f "$tmp"; return
        fi
    done
    if ! off "mv '$d/minio/$work' '$d/minio/$STAMP' && touch '$d/minio/$STAMP'" 2> "$tmp"; then
        offsite_fail "同步完了但改不了快照的名字:$(err_line "$tmp")"; rm -f "$tmp"; return
    fi

    # 3) 异地自己的保留期:快照按名字里的日期、导出和旧格式对象包按修改时间;
    #    无论如何留着最新的那份快照,当天以外的 .incomplete- 半成品清掉。只清备份产物,不碰目录里别的东西
    if ! off bash -s -- "$d" "$(date -d "$STAMP -$BACKUP_OFFSITE_KEEP_DAYS days" +%Y%m%d)" "$STAMP" "$BACKUP_OFFSITE_KEEP_DAYS" \
            > /dev/null 2> "$tmp" <<'EOF'
set -e
d=$1 cutoff=$2 today=$3 keep=$4
cd "$d/minio"
newest=$(ls -1 | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' | sort | tail -1 || true)
for s in $(ls -1A | grep -E '^(\.incomplete-)?[0-9]{4}-[0-9]{2}-[0-9]{2}$' || true); do
    day=${s#.incomplete-}
    if [ "$s" != "$day" ]; then
        [ "$day" = "$today" ] || rm -rf -- "$s"
    elif [ "$s" != "$newest" ] && [ "$(echo "$day" | tr -d -)" -lt "$cutoff" ]; then
        rm -rf -- "$s"
    fi
done
cd "$d"
find . -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'minio-*.tar.gz' \) -mtime +"$keep" -delete
EOF
    then
        warn "异地旧备份清理失败(备份本身不受影响):$(err_line "$tmp")"
    fi
    rm -f "$tmp"
}

# tar 模式也配了异地时:和以前一样把本机备份目录推过去(导出 + 对象包)
offsite_push_tar() {
    local d=$BACKUP_OFFSITE_DIR tmp
    tmp=$(mktemp)
    log "rsync -> $BACKUP_OFFSITE_SSH:$d ..."
    if rsync -a --partial-dir=.rsync-partial --include='db-*.dump' --include='minio-*.tar.gz' --exclude='*' \
            -e "ssh $SSH_OPTS" "$BACKUP_DIR"/ "$BACKUP_OFFSITE_SSH:$d/" 2> "$tmp"; then
        off "find '$d' -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'minio-*.tar.gz' \) -mtime +$BACKUP_OFFSITE_KEEP_DAYS -delete" \
            || warn "异地旧备份清理失败(备份本身不受影响)"
    else
        offsite_fail "$(err_line "$tmp")"
    fi
    rm -f "$tmp"
}

if [ -n "$BACKUP_OFFSITE_SSH" ]; then
    STEP="异地备份"
    if [ "$MODE" = sync ]; then offsite_sync; else offsite_push_tar; fi
    if [ "$OFFSITE_FAILED" = 0 ]; then
        date -Is > "$BACKUP_DIR/.offsite-ok"
        rm -f "$BACKUP_DIR/.offsite-fail"   # 恢复了就把失败标记清掉,否则它会一直残留误导人
    fi
    offsite_stats
    if [ "$OFFSITE_FAILED" = 0 ]; then
        log "异地完成:占用 $(( ${OFF_USED:-0} / 1048576 ))MB,剩 $(( ${OFF_FREE:-0} / 1048576 ))MB,对象快照 ${OFF_SNAPS:-0} 份(${OFF_OLDEST:-无} ~ ${OFF_NEWEST:-无})"
    fi
    drill_check || warn "读恢复演练的结果时出错(备份本身不受影响)"
fi

# 可选异地(备选):设 BACKUP_REMOTE(rclone 远端,如 r2:gopan-backup)后同步整个备份目录。
# 远端配置一次即可:rclone config(任意 S3/网盘)。本机备份挡误删,异地挡整机故障。
if [ -n "${BACKUP_REMOTE:-}" ]; then
  if command -v rclone > /dev/null; then
    STEP="rclone 同步"
    log "rclone sync -> $BACKUP_REMOTE ..."
    rclone sync "$BACKUP_DIR" "$BACKUP_REMOTE" --transfers 2
  else
    warn "设置了 BACKUP_REMOTE 但未安装 rclone,跳过异地备份"
  fi
fi

log "done: $(du -sh "$BACKUP_DIR" | cut -f1) in $BACKUP_DIR"

# 9 = 本地备份成功、仅异地失败。用独立退出码是为了让"人看日志"和"机器看退出码"都能分辨。
if [ "$OFFSITE_FAILED" = "1" ]; then
  exit 9
fi
