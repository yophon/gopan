#!/usr/bin/env bash
# gopan 一条命令发版(doc/43):改版本号、构建、出包核签名、推送、上线、核对、清理。
# 在开发机的 Git Bash 里跑(Linux / macOS 的 bash 也行,只是安卓签名工具的路径要自己配):
#
#   scripts/release.sh 3.34.0 --notes "安卓「检查更新」里显示的一两句"      全流程;推送前停下来确认
#   scripts/release.sh 3.34.0 --notes "…" --dry-run                          只打印要做什么(服务器上只读的查询照跑)
#   scripts/release.sh 3.34.0 --notes "…" --from apk                         从失败的那一步接着跑
#
# 参数:
#   --notes 文字          安卓更新说明(写进 latest.json);出安卓包时必填
#   --desktop             这一版也出 Windows 桌面端(改桌面端版本号、签名打包、发布);默认不出
#   --desktop-notes 文字  桌面端更新说明,不给就用 --notes
#   --no-android          这一版不出安卓包(服务端照样上线)
#   --dump                没有新迁移也先 pg_dump(有新迁移时总会 dump)
#   --yes                 推送前不停下来确认(非交互运行时必须加)
#   --dry-run             不改文件、不构建、不推送、不动服务器,只打印;服务器上只读的查询照跑
#   --from 步骤 / --to 步骤 / --only 步骤   只跑一段;步骤名见下面 STEPS
#
# 个人配置(主机、域名、发版目录、证书指纹)在仓库根的 release.env(gitignore),格式见 release.env.example;
# 环境变量里已经有的同名变量优先。COMMIT_TRAILER 设了会加在版本号提交的末尾(比如 Co-Authored-By 一行)。
set -Eeuo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

STEPS=(check version prep web server apk desktop push backup deploy publish verify cleanup)
declare -A STEP_DESC=(
  [check]="发版前检查"
  [version]="改版本号,和更新日志一起提交"
  [prep]="装依赖、查更新日志格式、核对助手运行时"
  [web]="构建网页,放进服务端"
  [server]="编 Linux 服务端"
  [apk]="出安卓正式包、核对签名、写 latest.json"
  [desktop]="出桌面端安装包、写桌面端 latest.json"
  [push]="打标签并推送"
  [backup]="记下上线前的数据;有新迁移时先备份数据库"
  [deploy]="传二进制、留回滚标签、重建并重启、等健康检查"
  [publish]="发布安装包"
  [verify]="上线后核对"
  [cleanup]="清理旧回滚镜像和上线前的数据库备份"
)

usage() { sed -n '2,/^set -E/p' "${BASH_SOURCE[0]}" | sed '$d' | sed -E 's/^# ?//'; printf '步骤:%s\n' "${STEPS[*]}"; exit "${1:-0}"; }

VER="" NOTES="" DESKTOP_NOTES="" FROM="" TO="" ONLY=""
DRY=0 YES=0 WITH_DESKTOP=0 NO_ANDROID=0 FORCE_DUMP=0
need() { [ $# -ge 2 ] && [ -n "$2" ] || { echo "$1 后面要跟一个值" >&2; exit 2; }; }
while [ $# -gt 0 ]; do
  case "$1" in
    --notes) need "$@"; NOTES=$2; shift 2 ;;
    --notes=*) NOTES=${1#*=}; shift ;;
    --desktop-notes) need "$@"; DESKTOP_NOTES=$2; shift 2 ;;
    --desktop-notes=*) DESKTOP_NOTES=${1#*=}; shift ;;
    --desktop) WITH_DESKTOP=1; shift ;;
    --no-android) NO_ANDROID=1; shift ;;
    --dump) FORCE_DUMP=1; shift ;;
    --dry-run|-n) DRY=1; shift ;;
    --yes|-y) YES=1; shift ;;
    --from) need "$@"; FROM=$2; shift 2 ;;
    --to) need "$@"; TO=$2; shift 2 ;;
    --only) need "$@"; ONLY=$2; shift 2 ;;
    -h|--help) usage 0 ;;
    -*) echo "不认识的参数:$1" >&2; usage 2 ;;
    *) [ -z "$VER" ] || { echo "版本号只能给一个" >&2; exit 2; }; VER=$1; shift ;;
  esac
done
[ -n "$VER" ] || usage 2
[[ $VER =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]] || { echo "版本号要像 3.34.0" >&2; exit 2; }
MAJ=$((10#${BASH_REMATCH[1]})) MIN=$((10#${BASH_REMATCH[2]})) PAT=$((10#${BASH_REMATCH[3]}))
(( MIN < 100 && PAT < 100 )) || { echo "次版本号和补丁号都要小于 100(versionCode 是主次补各两位)" >&2; exit 2; }
VCODE=$(( MAJ * 10000 + MIN * 100 + PAT ))
[ -n "$DESKTOP_NOTES" ] || DESKTOP_NOTES=$NOTES

# ---- 输出 ----
CUR=""
say()  { printf '%s\n' "$*"; }
warn() { printf '注意:%s\n' "$*"; }
plan() { printf '  (dry-run)%s\n' "$*"; }
resume_flags() {
  local f=""
  [ -n "$NOTES" ] && f+=" --notes $(printf %q "$NOTES")"
  [ "$DESKTOP_NOTES" != "$NOTES" ] && f+=" --desktop-notes $(printf %q "$DESKTOP_NOTES")"
  (( WITH_DESKTOP )) && f+=" --desktop"
  (( NO_ANDROID )) && f+=" --no-android"
  (( FORCE_DUMP )) && f+=" --dump"
  (( YES )) && f+=" --yes"
  printf '%s' "$f"
}
die() {
  trap - ERR
  printf '\n失败:%s\n' "$*" >&2
  if [ -n "$CUR" ] && (( ! DRY )); then
    printf '修好后从这一步接着跑:scripts/release.sh %s --from %s%s\n' "$VER" "$CUR" "$(resume_flags)" >&2
  fi
  exit 1
}
# 子 shell 里出错只退出子 shell,由外层报一次
trap 'rc=$?; if (( BASH_SUBSHELL > 0 )); then exit $rc; fi; die "第 $LINENO 行的命令出错(退出码 $rc)"' ERR

# ---- 配置:release.env,环境变量优先 ----
load_env() {
  local f=$1 line key val
  [ -f "$f" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    [[ $line =~ ^[[:space:]]*(#|$) ]] && continue
    [[ $line =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    key=${BASH_REMATCH[1]} val=${BASH_REMATCH[2]}
    [[ $val =~ ^\"(.*)\"$ || $val =~ ^\'(.*)\'$ ]] && val=${BASH_REMATCH[1]}
    if [ -z "${!key+x}" ]; then export "$key=$val"; fi
  done < "$f"
}
load_env "$ROOT/release.env"
env_of() { sed -n "s/^$1=//p" "$2" 2>/dev/null | tr -d '\r' | tail -1; }

: "${RELEASE_DIR:=}" "${DEPLOY_SSH:=}" "${APK_CERT_SHA256:=}"
: "${DEPLOY_DIR:=/opt/gopan}"
: "${COMPOSE_FILE:=docker-compose.prod.yml}"
: "${APP_RELEASE_REMOTE:=$DEPLOY_DIR/android-release}"
: "${SERVER_BACKUP_DIR:=/var/backups/gopan}"
: "${KEEP_ROLLBACK:=3}" "${KEEP_PRE_MIN:=3}" "${KEEP_PRE_DAYS:=14}"
: "${COMMIT_TRAILER:=}" "${RELEASE_BRANCH:=main}"
[ -n "${PUBLIC_URL:-}" ] || PUBLIC_URL=$(env_of GOPAN_SERVER_URL "$ROOT/client.env")
PUBLIC_URL=${PUBLIC_URL%/}
if [ -n "${GO_BIN:-}" ]; then PATH="$GO_BIN:$PATH"; fi
export GOTOOLCHAIN=${GOTOOLCHAIN:-local}
[ -z "${GOPROXY:-}" ] || export GOPROXY
if [ -z "${APKSIGNER:-}" ] && [ -n "${ANDROID_HOME:-}" ]; then
  for f in "$ANDROID_HOME"/build-tools/*/apksigner.bat "$ANDROID_HOME"/build-tools/*/apksigner; do
    [ -f "$f" ] && APKSIGNER=$f
  done
fi
: "${APKSIGNER:=}"
: "${DESKTOP_KEY:=${RELEASE_DIR:+$RELEASE_DIR/desktop/updater.key}}"
: "${DESKTOP_KEY_PROPS:=${RELEASE_DIR:+$RELEASE_DIR/desktop/updater.properties}}"
STATE=""; [ -z "$RELEASE_DIR" ] || STATE="$RELEASE_DIR/.release-$VER.state"

need_cfg() {
  local k miss=""
  for k in "$@"; do [ -n "${!k:-}" ] || miss+=" $k"; done
  [ -z "$miss" ] || die "release.env 里缺:$miss(格式见 release.env.example)"
}
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

# ---- 状态:跨步骤要用的值(上线前的数据量、回滚标签)记在发版目录里,--from 接着跑时还在 ----
state_get() {
  if [ -n "$STATE" ] && [ -f "$STATE" ]; then sed -n "s/^$1=//p" "$STATE" | tail -1; fi
}
state_set() {
  if (( DRY )); then return 0; fi
  printf '%s=%s\n' "$1" "$2" >> "$STATE"
}

# ---- 服务器 ----
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15)
ssh_probe() {   # sshd 忙(MaxStartups)时会一连上就断,隔一会儿重试;连上了再动手
  local i
  for i in 1 2 3 4 5 6; do
    if ssh "${SSH_OPTS[@]}" "$DEPLOY_SSH" true 2>/dev/null; then return 0; fi
    say "  连不上 $DEPLOY_SSH,$((i * 10)) 秒后重试…"
    sleep $((i * 10))
  done
  die "连不上 $DEPLOY_SSH"
}
remote_env() {  # 把变量安全地拼进远端命令
  local k out=""
  for k in "$@"; do out+="export $k=$(printf %q "${!k}"); "; done
  printf '%s' "$out"
}
remote() {      # remote 变量名… <<'EOF' 脚本 EOF:在服务器上用 bash 跑标准输入里的脚本
  ssh "${SSH_OPTS[@]}" "$DEPLOY_SSH" "$(remote_env DEPLOY_DIR COMPOSE_FILE "$@")bash -s"
}
remote_sql() {  # 只读查询;每条语句一行结果,列用 | 分隔
  ssh "${SSH_OPTS[@]}" "$DEPLOY_SSH" \
    "cd $(printf %q "$DEPLOY_DIR") && docker compose -f $(printf %q "$COMPOSE_FILE") exec -T postgres sh -c 'psql -U \"\$POSTGRES_USER\" \"\$POSTGRES_DB\" -tA -F\"|\" -v ON_ERROR_STOP=1'" <<<"$1"
}

# ---- 小工具 ----
repo_migration() { ls server/db/migrations | sed -n 's/^0*\([0-9][0-9]*\)_.*\.sql$/\1/p' | sort -n | tail -1; }
# gopan-linux 是从哪个提交编的:server 这一步编之前确认工作区干净,把「提交 + 二进制的 sha256」记进状态文件;
# 上线前拿它和当前提交、现在这个文件的 sha256 对。Go 自己写进去的 vcs 信息只做交叉核对
# (git worktree 里编的二进制没有这段信息)。
bin_check() {   # 对得上返回 0;对不上把原因打出来、返回 1
  local head rev sha
  head=$(git rev-parse HEAD)
  rev=$(state_get BIN_REV) sha=$(state_get BIN_SHA256)
  if [ ! -f gopan-linux ]; then echo "没有 gopan-linux"; return 1; fi
  if [ -z "$rev" ]; then echo "发版记录里没有 gopan-linux 是哪个提交编的(server 这一步没跑过)"; return 1; fi
  if [ "$rev" != "$head" ]; then echo "gopan-linux 是 ${rev:0:7} 编的,当前提交是 ${head:0:7}"; return 1; fi
  if [ "$(sha256sum gopan-linux | cut -d' ' -f1)" != "$sha" ]; then echo "gopan-linux 编完之后被换过"; return 1; fi
}
gradle_version() { sed -n 's/^ *versionName = "\(.*\)".*/\1/p' android/app/build.gradle.kts | head -1; }
desktop_version() { sed -n 's/^  "version": "\(.*\)",*$/\1/p' desktop/src-tauri/tauri.conf.json | head -1; }
confirm() {
  if (( YES )); then return 0; fi
  [ -t 0 ] || die "这一步要确认;非交互运行时加 --yes"
  local a
  read -r -p "$1 [y/N] " a
  [[ $a == [yY]* ]] || die "没确认,停在这一步"
}
version_files() {
  local f=(CHANGELOG.md server.json android/app/build.gradle.kts)
  (( WITH_DESKTOP )) && f+=(desktop/src-tauri/tauri.conf.json desktop/src-tauri/Cargo.toml desktop/src-tauri/Cargo.lock)
  printf '%s\n' "${f[@]}"
}
quiet() {  # quiet 说明 要挑出来看的行(grep -E,可空) 命令…:输出进临时文件,失败打印最后 30 行再停
  local what=$1 pick=$2 out rc=0
  shift 2
  out=$(mktemp)
  "$@" > "$out" 2>&1 || rc=$?
  if (( rc != 0 )); then tail -30 "$out"; rm -f "$out"; die "$what失败(退出码 $rc)"; fi
  if [ -n "$pick" ]; then grep -E "$pick" "$out" | tail -5 || true; fi
  rm -f "$out"
}
today_cn() { node -e "process.stdout.write(new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}))"; }

# 写 latest.json:先把旧的(别的版本)留成 latest.json.bak-<旧版本>,再整体写新的
write_manifest() {  # kind(android|desktop) 目录 文件名 [签名文件]
  KIND=$1 DIR=$(winpath "$2") FILE=$3 SIGFILE=${4:+$(winpath "$4")} \
  VER=$VER VCODE=$VCODE MNOTES=$5 node - <<'EOF'
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const { KIND, DIR, FILE, SIGFILE, VER, VCODE, MNOTES } = process.env
const data = fs.readFileSync(path.join(DIR, FILE))
const latest = path.join(DIR, 'latest.json')
const verKey = KIND === 'android' ? 'versionName' : 'version'
if (fs.existsSync(latest)) {
  const old = JSON.parse(fs.readFileSync(latest, 'utf8'))[verKey]
  if (old && old !== VER) fs.copyFileSync(latest, path.join(DIR, `latest.json.bak-${old}`))
}
const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const sha256 = crypto.createHash('sha256').update(data).digest('hex')
const out = KIND === 'android'
  ? { versionCode: Number(VCODE), versionName: VER, apk: FILE, sha256, size: data.length, notes: MNOTES, publishedAt: now }
  : { version: VER, installer: FILE, sha256, size: data.length, signature: fs.readFileSync(SIGFILE, 'utf8').trim(), notes: MNOTES, publishedAt: now }
fs.writeFileSync(latest, JSON.stringify(out))
console.log(`  ${KIND} latest.json:${VER},${data.length} 字节,sha256 ${sha256.slice(0, 12)}…`)
EOF
}
manifest_field() {  # 文件 字段
  F=$(winpath "$1") K=$2 node -e "const j=JSON.parse(require('fs').readFileSync(process.env.F,'utf8'));process.stdout.write(String(j[process.env.K]??''))"
}

# =====================================================================
step_check() {
  local branch dirty bad cur top today repo_mig info prod_mig base dver changed
  for c in git node pnpm go ssh scp curl; do command -v "$c" >/dev/null || die "找不到 $c"; done
  branch=$(git rev-parse --abbrev-ref HEAD)
  [ "$branch" = "$RELEASE_BRANCH" ] || die "要在 $RELEASE_BRANCH 分支上发版(现在在 $branch)"
  git fetch -q origin main
  git merge-base --is-ancestor origin/main HEAD || die "本地落后于 origin/main,先 git pull"
  dirty=$(git -c core.quotepath=off status --porcelain --untracked-files=all | cut -c4- | sed 's/.* -> //')
  bad=$(printf '%s\n' "$dirty" | grep -vxF -f <(version_files) | grep -v '^$' || true)
  [ -z "$bad" ] || die "有没提交的改动(只许更新日志和版本号文件没提交):"$'\n'"$bad"
  if git rev-parse -q --verify "refs/tags/v$VER" >/dev/null; then die "本地已经有标签 v$VER"; fi
  [ -z "$(git ls-remote --tags origin "refs/tags/v$VER")" ] || die "GitHub 上已经有标签 v$VER"

  cur=$(gradle_version)
  if [ "$cur" = "$VER" ]; then say "  版本号已经是 $VER"
  elif [ "$(printf '%s\n%s\n' "$cur" "$VER" | sort -V | tail -1)" = "$VER" ]; then say "  版本号 $cur → $VER(versionCode $VCODE)"
  else die "$VER 比现在的 $cur 还旧"; fi

  top=$(grep -m1 -E '^## ' CHANGELOG.md || true)
  [[ $top == "## $VER · "* ]] || die "CHANGELOG.md 最上面一版是「$top」,先写好 $VER 这一版"
  today=$(today_cn)
  [[ $top == "## $VER · $today"* ]] || warn "更新日志上写的日期不是今天($today):$top"
  say "  更新日志:${top#\#\# }"

  if (( ! NO_ANDROID )); then
    need_cfg APK_CERT_SHA256 APKSIGNER
    [ -n "$NOTES" ] || die "出安卓包要给 --notes(安卓「检查更新」里显示的一两句)"
    [ -f android/keystore.properties ] || die "没有 android/keystore.properties,出不了正式包"
    [ -f "$APKSIGNER" ] || die "找不到 apksigner:$APKSIGNER"
  fi
  [ -f client.env ] || die "没有 client.env(安装包里写死的站点地址),见 client.env.example"
  dver=$(desktop_version)
  if (( WITH_DESKTOP )); then
    command -v cargo >/dev/null || die "出桌面端要 Rust(cargo)"
    [ -f "$DESKTOP_KEY" ] && [ -f "$DESKTOP_KEY_PROPS" ] || die "找不到桌面端更新签名的私钥或口令文件(DESKTOP_KEY / DESKTOP_KEY_PROPS)"
    [ -n "$DESKTOP_NOTES" ] || die "出桌面端要给 --notes 或 --desktop-notes"
    say "  桌面端:$dver → $VER"
  elif git rev-parse -q --verify "refs/tags/v$dver" >/dev/null; then
    changed=$(git diff --name-only "v$dver" HEAD -- desktop/src desktop/src-tauri | grep -cvE 'Cargo\.lock$' || true)
    if [ "$changed" -gt 0 ]; then warn "桌面端 $dver 之后 desktop/ 改过 $changed 个文件;要发桌面端就加 --desktop"; fi
  fi

  repo_mig=$(repo_migration)
  if [ "$(idx "$CUR_END")" -ge "$(idx backup)" ]; then
    need_cfg DEPLOY_SSH PUBLIC_URL
    ssh_probe
    info=$(remote_sql "select max(version_id) from goose_db_version;")
    prod_mig=$(printf '%s' "$info" | head -1)
    if [ "$repo_mig" -gt "$prod_mig" ]; then say "  有新迁移:线上 $prod_mig → $repo_mig(上线前会先 pg_dump)"
    else say "  没有新迁移(线上和仓库都是 $prod_mig)"; fi
    base=$(sed -n 's/^ARG BASE=//p' Dockerfile.prebuilt)
    remote base <<'EOF' || die "服务器上没有运行层 $base:Dockerfile.prebuilt 换了运行层,先照 doc/09 在服务器上建好它"
set -e
docker image inspect "$base" >/dev/null 2>&1
EOF
    remote <<'EOF' || die "服务器上的仓库有本地改动,git pull 会失败;先去 $DEPLOY_DIR 看一眼"
set -e
cd "$DEPLOY_DIR"
test -z "$(git status --porcelain --untracked-files=no)"
EOF
    say "  服务器:$DEPLOY_SSH 连得上,运行层 $base 在,仓库干净"
  fi
}

step_version() {
  local files=() f
  if (( DRY )); then
    plan "server.json、build.gradle.kts 的版本号 $(gradle_version) → $VER(versionCode $VCODE)"
    (( WITH_DESKTOP )) && plan "tauri.conf.json、Cargo.toml、Cargo.lock 的桌面端版本号 $(desktop_version) → $VER"
    plan "git commit「chore: $VER(更新日志、版本号)」(有改动才提交)"
    return 0
  fi
  sed -i -E "0,/^  \"version\": \"[^\"]*\"/s//  \"version\": \"$VER\"/" server.json
  sed -i -E "s/^( *versionCode = )[0-9]+/\1$VCODE/; s/^( *versionName = )\"[^\"]*\"/\1\"$VER\"/" android/app/build.gradle.kts
  grep -q "^  \"version\": \"$VER\"" server.json || die "server.json 的版本号没改上"
  grep -qE "^ *versionCode = $VCODE\$" android/app/build.gradle.kts || die "versionCode 没改上"
  [ "$(gradle_version)" = "$VER" ] || die "versionName 没改上"
  if (( WITH_DESKTOP )); then
    sed -i -E "0,/^  \"version\": \"[^\"]*\"/s//  \"version\": \"$VER\"/" desktop/src-tauri/tauri.conf.json
    sed -i -E "0,/^version = \"[^\"]*\"/s//version = \"$VER\"/" desktop/src-tauri/Cargo.toml
    awk -v v="$VER" '/^name = "gopan-desktop"$/{hit=1} hit && /^version = /{print "version = \"" v "\""; hit=0; next} {print}' \
      desktop/src-tauri/Cargo.lock > desktop/src-tauri/Cargo.lock.tmp && mv desktop/src-tauri/Cargo.lock.tmp desktop/src-tauri/Cargo.lock
    [ "$(desktop_version)" = "$VER" ] || die "tauri.conf.json 的版本号没改上"
    grep -q "^version = \"$VER\"" desktop/src-tauri/Cargo.toml || die "Cargo.toml 的版本号没改上"
    grep -A1 '^name = "gopan-desktop"$' desktop/src-tauri/Cargo.lock | grep -q "^version = \"$VER\"" || die "Cargo.lock 的版本号没改上"
  fi
  while IFS= read -r f; do
    if [ -n "$(git status --porcelain -- "$f")" ]; then files+=("$f"); fi
  done < <(version_files)
  if [ ${#files[@]} -eq 0 ]; then say "  版本号和更新日志都已经提交过了"; return 0; fi
  git add -- "${files[@]}"
  if [ -n "$COMMIT_TRAILER" ]; then git commit -q -m "chore: $VER(更新日志、版本号)" -m "$COMMIT_TRAILER" -- "${files[@]}"
  else git commit -q -m "chore: $VER(更新日志、版本号)" -- "${files[@]}"; fi
  say "  提交了 $(git log -1 --format='%h %s')(${files[*]})"
}

step_prep() {
  local rt=(android/app/src/main/assets/assistant/runtime.js server/internal/service/airun/runtime.js)
  if (( DRY )); then
    plan "pnpm install(web/)、跑 changelog.test.ts 确认更新日志能解析"
    plan "重新生成助手运行时,和已提交的不一致就停"
    return 0
  fi
  quiet "装网页依赖" "" pnpm -C web install --frozen-lockfile --prefer-offline
  quiet "CHANGELOG.md 解析(web/src/utils/changelog.test.ts)" "" pnpm -C web exec vitest run src/utils/changelog.test.ts
  quiet "生成助手运行时" "" node web/scripts/build-assistant-runtime.mjs
  git diff --quiet -- "${rt[@]}" || die "助手运行时和已提交的不一致(web/src/assistant 改了没重新生成)。已经重新生成好了:看 git diff、提交,再 --from prep"
  say "  依赖装好了,更新日志能解析,助手运行时和已提交的一致"
}

step_web() {
  if (( DRY )); then plan "pnpm build(web/),把 web/dist 拷进 server/cmd/gopan/dist"; return 0; fi
  quiet "网页构建" "built in" pnpm -C web -s build
  [ -f web/dist/index.html ] || die "网页没构建出来"
  find server/cmd/gopan/dist -mindepth 1 ! -name .gitkeep -delete
  cp -r web/dist/. server/cmd/gopan/dist/
  say "  网页已放进 server/cmd/gopan/dist($(find server/cmd/gopan/dist -type f | wc -l) 个文件)"
}

step_server() {
  local head dirty m rev mod
  if (( DRY )); then plan "确认工作区没有未提交的改动,GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build → gopan-linux,记下提交和 sha256"; return 0; fi
  dirty=$(git -c core.quotepath=off status --porcelain --untracked-files=all)
  [ -z "$dirty" ] || die "有没提交的改动,编出来的二进制和提交对不上:"$'\n'"$dirty"
  head=$(git rev-parse HEAD)
  rm -f gopan-linux
  GOOS=linux GOARCH=amd64 CGO_ENABLED=0 quiet "编服务端" "" go -C server build -ldflags='-s -w' -o ../gopan-linux ./cmd/gopan
  m=$(go version -m gopan-linux)
  rev=$(printf '%s\n' "$m" | sed -n 's/.*vcs\.revision=//p') mod=$(printf '%s\n' "$m" | sed -n 's/.*vcs\.modified=//p')
  if [ -n "$rev" ] && [ "$rev $mod" != "$head false" ]; then die "Go 记下的来源是「$rev $mod」,和当前提交 $head 对不上"; fi
  mkdir -p "$RELEASE_DIR"
  state_set BIN_REV "$head"
  state_set BIN_SHA256 "$(sha256sum gopan-linux | cut -d' ' -f1)"
  say "  gopan-linux:$(du -h gopan-linux | cut -f1),提交 ${head:0:7}"
}

step_apk() {
  local apk=android/app/build/outputs/apk/release/app-release.apk
  local map=android/app/build/outputs/mapping/release/mapping.txt
  local meta=android/app/build/outputs/apk/release/output-metadata.json
  local cert want
  if (( DRY )); then
    plan "gradlew :app:assembleRelease;核对 versionCode $VCODE / versionName $VER;apksigner 核对证书 SHA-256 以 ${APK_CERT_SHA256:0:8} 开头"
    plan "拷成 $RELEASE_DIR/gopan-$VER.apk、mapping-$VER.txt;写 latest.json(旧的留成 latest.json.bak-<旧版本>)"
    return 0
  fi
  need_cfg RELEASE_DIR APK_CERT_SHA256 APKSIGNER
  [ -n "$NOTES" ] || die "出安卓包要给 --notes"
  rm -f "$apk"
  quiet "出安卓正式包" "" android/gradlew -p android -q --console=plain :app:assembleRelease
  [ -f "$apk" ] || die "没出包"
  [ "$(tr -d ' \n\r' < "$meta" | grep -o "\"versionCode\":$VCODE,\"versionName\":\"$VER\"")" ] || die "包里的版本号不是 $VER / $VCODE"
  # apksigner 各版本的写法不同(「Signer #1 certificate …」「V2 Signer: certificate …」),只认这一串;所有签名方案的证书得是同一张
  cert=$("$APKSIGNER" verify --print-certs "$(winpath "$apk")" 2>&1 | tr -d '\r' | sed -n 's/.*certificate SHA-256 digest: //p' | sort -u)
  want=$(printf '%s' "$APK_CERT_SHA256" | tr -d ': ' | tr 'A-F' 'a-f')
  [ -n "$cert" ] && [ "$(printf '%s\n' "$cert" | wc -l)" -eq 1 ] && [[ $cert == "$want"* ]] \
    || die "签名证书不对:${cert:-没读到}(应以 ${want:0:8} 开头)"
  mkdir -p "$RELEASE_DIR"
  cp "$apk" "$RELEASE_DIR/gopan-$VER.apk"
  cp "$map" "$RELEASE_DIR/mapping-$VER.txt"
  write_manifest android "$RELEASE_DIR" "gopan-$VER.apk" "" "$NOTES"
  say "  证书 ${cert:0:8}…,安装包和 mapping 放进了发版目录"
}

step_desktop() {
  local target=${CARGO_TARGET_DIR:-desktop/src-tauri/target} exe pw
  exe="gopan_${VER}_x64-setup.exe"
  if (( DRY )); then
    plan "pnpm tauri build(desktop/,用 DESKTOP_KEY 签更新包);拷 $exe 和 .sig 进 $RELEASE_DIR/desktop/,写桌面端 latest.json"
    return 0
  fi
  [ "$(desktop_version)" = "$VER" ] || die "桌面端版本号还是 $(desktop_version),先跑 version 这一步(要带 --desktop)"
  pw=$(env_of TAURI_SIGNING_PRIVATE_KEY_PASSWORD "$DESKTOP_KEY_PROPS")
  quiet "装桌面端依赖" "" pnpm -C desktop install --frozen-lockfile --prefer-offline
  rm -f "$target/release/bundle/nsis/$exe" "$target/release/bundle/nsis/$exe.sig"
  TAURI_SIGNING_PRIVATE_KEY=$(winpath "$DESKTOP_KEY") TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$pw \
    quiet "出桌面端安装包" "Finished" pnpm -C desktop -s tauri build
  [ -f "$target/release/bundle/nsis/$exe" ] && [ -f "$target/release/bundle/nsis/$exe.sig" ] || die "没出桌面端安装包或签名:$target/release/bundle/nsis/$exe"
  mkdir -p "$RELEASE_DIR/desktop"
  cp "$target/release/bundle/nsis/$exe" "$target/release/bundle/nsis/$exe.sig" "$RELEASE_DIR/desktop/"
  write_manifest desktop "$RELEASE_DIR/desktop" "$exe" "$RELEASE_DIR/desktop/$exe.sig" "$DESKTOP_NOTES"
}

step_push() {
  local head why
  head=$(git rev-parse HEAD)
  if ! git diff --quiet || ! git diff --cached --quiet; then
    if (( DRY )); then plan "(现在还有没提交的改动;真跑时 version 那一步会提交更新日志和版本号,别的改动在 check 就会停)"
    else die "还有没提交的改动"; fi
  fi
  say "  要推送的提交:"
  git log --format='    %h %s' origin/main..HEAD
  if (( ! DRY )) && ! why=$(bin_check); then die "$why;先 --from server"; fi
  if (( DRY )); then plan "打标签 v$VER(指向 ${head:0:7}),git push origin main 和 v$VER"; return 0; fi
  [ "$(git rev-parse --abbrev-ref HEAD)" = main ] || die "只从 main 推送(现在在 $(git rev-parse --abbrev-ref HEAD))"
  confirm "推送 main 和标签 v$VER,然后上线到 $DEPLOY_SSH?"
  if git rev-parse -q --verify "refs/tags/v$VER" >/dev/null; then
    [ "$(git rev-parse "v$VER^{commit}")" = "$head" ] || die "标签 v$VER 已经存在,但不指向当前提交"
  else
    git tag "v$VER"
  fi
  git push -q origin HEAD:main
  git push -q origin "v$VER"
  [ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$head" ] || die "推送后 origin/main 不是当前提交"
  say "  推送了 main 和 v$VER(${head:0:7})"
}

step_backup() {
  local repo_mig info mig users nodes
  need_cfg DEPLOY_SSH
  repo_mig=$(repo_migration)
  ssh_probe
  info=$(remote_sql "select max(version_id) from goose_db_version;
select count(*) from users;
select count(*) from nodes where deleted_at is null;")
  mig=$(sed -n 1p <<<"$info") users=$(sed -n 2p <<<"$info") nodes=$(sed -n 3p <<<"$info")
  [ -n "$mig" ] && [ -n "$users" ] && [ -n "$nodes" ] || die "没查到线上的迁移版本和数据量"
  say "  上线前:迁移 $mig,用户 $users,文件和文件夹 $nodes"
  if [ -z "$(state_get BEFORE_MIG)" ]; then
    state_set BEFORE_MIG "$mig"; state_set BEFORE_USERS "$users"; state_set BEFORE_NODES "$nodes"
  fi
  if [ "$repo_mig" -le "$mig" ] && (( ! FORCE_DUMP )); then
    say "  没有新迁移,不 dump(要 dump 加 --dump)"
    return 0
  fi
  if (( DRY )); then plan "pg_dump → $DEPLOY_DIR/pre-$VER.sql.gz(迁移 $mig → $repo_mig)"; return 0; fi
  remote VER <<'EOF'
set -euo pipefail
cd "$DEPLOY_DIR"
# </dev/null:这段脚本本身是从标准输入喂给 bash 的,exec -T 会把后面几行当成自己的输入读走
docker compose -f "$COMPOSE_FILE" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' </dev/null | gzip > "pre-$VER.sql.gz.tmp"
gzip -t "pre-$VER.sql.gz.tmp"
mv "pre-$VER.sql.gz.tmp" "pre-$VER.sql.gz"
echo "  备份好了:$DEPLOY_DIR/pre-$VER.sql.gz($(du -h "pre-$VER.sql.gz" | cut -f1))"
EOF
  # 远端那段要是有哪条命令偷读了标准输入,后面几行会被吞掉、bash 照样退出 0(3.35.0 碰到过:只留下 .tmp,
  # 脚本却接着部署了)。回来再单独确认一次备份在、完整,不在就不往下走
  ssh "${SSH_OPTS[@]}" "$DEPLOY_SSH" "cd $(printf %q "$DEPLOY_DIR") && gzip -t $(printf %q "pre-$VER.sql.gz")" </dev/null \
    || die "上线前的备份没做成:pre-$VER.sql.gz 不在或不完整,先别部署"
  state_set DUMP "pre-$VER.sql.gz"
}

step_deploy() {
  local head origin why tag log rc ok=0 i
  need_cfg DEPLOY_SSH PUBLIC_URL
  head=$(git rev-parse HEAD)
  if (( DRY )); then
    plan "检查 gopan-linux 是当前提交 ${head:0:7} 编的,且 origin/main 也是它"
    plan "scp gopan-linux → $DEPLOY_SSH:$DEPLOY_DIR;docker tag gopan:latest gopan:rollback-<时间>-<旧提交>"
    plan "git pull --ff-only;docker build -f Dockerfile.prebuilt;docker compose -f $COMPOSE_FILE up -d --no-build gopan;等 $PUBLIC_URL/healthz"
    return 0
  fi
  why=$(bin_check) || die "$why;先 --from server"
  origin=$(git ls-remote origin refs/heads/main | cut -f1)
  [ "$origin" = "$head" ] || die "服务器会 git pull 到 origin/main(${origin:0:7}),和二进制(${head:0:7})对不上;先 --from push"
  ssh_probe
  scp -q gopan-linux "$DEPLOY_SSH:$DEPLOY_DIR/gopan-linux.tmp"
  EXPECT=$head TAG=$(state_get ROLLBACK_TAG) log=$(mktemp) rc=0
  remote EXPECT TAG <<'EOF' | tee "$log" || rc=$?
set -euo pipefail
cd "$DEPLOY_DIR"
if [ -z "$TAG" ]; then
  TAG=rollback-$(date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)
  docker tag gopan:latest "gopan:$TAG"
fi
echo "ROLLBACK_TAG=$TAG"
mv gopan-linux.tmp gopan-linux
git pull --ff-only -q
[ "$(git rev-parse HEAD)" = "$EXPECT" ] || { echo "服务器上的代码是 $(git rev-parse --short HEAD),不是 ${EXPECT:0:7}" >&2; exit 1; }
docker build -q -f Dockerfile.prebuilt -t gopan:latest . >/dev/null
docker compose -f "$COMPOSE_FILE" up -d --no-build gopan 2>&1 | grep -vE 'gopan-(postgres|minio|gotenberg|caddy)' || true
want=$(docker image inspect gopan:latest --format '{{.Id}}')
got=$(docker inspect "$(docker compose -f "$COMPOSE_FILE" ps -q gopan)" --format '{{.Image}}')
[ "$want" = "$got" ] || { echo "gopan 容器没换成新镜像" >&2; exit 1; }
echo "新镜像已经跑起来了(${want:7:12})"
EOF
  tag=$(sed -n 's/^ROLLBACK_TAG=//p' "$log" | tail -1); rm -f "$log"
  if [ -n "$tag" ] && [ -z "$(state_get ROLLBACK_TAG)" ]; then state_set ROLLBACK_TAG "$tag"; fi
  (( rc == 0 )) || die "服务器上部署失败(退出码 $rc)。回滚:$(rollback_hint)"
  for i in $(seq 1 24); do
    if curl -fsS -m 5 "$PUBLIC_URL/healthz" >/dev/null 2>&1; then ok=1; break; fi
    sleep 5
  done
  (( ok )) || die "两分钟内健康检查没过。回滚:$(rollback_hint)"
  say "  健康检查通过"
}

rollback_hint() {
  local tag dump
  tag=$(state_get ROLLBACK_TAG); dump=$(state_get DUMP)
  printf "ssh %s 'cd %s && docker tag gopan:%s gopan:latest && docker compose -f %s up -d --no-build gopan'" \
    "$DEPLOY_SSH" "$DEPLOY_DIR" "${tag:-<回滚标签>}" "$COMPOSE_FILE"
  [ -z "$dump" ] || printf '\n  迁移不是只加的那种(看 doc/09 和这版的说明)才需要先用 %s/%s 恢复数据库' "$DEPLOY_DIR" "$dump"
}

publish_one() {  # kind 本地目录 远端目录 文件 [签名文件]
  local kind=$1 ldir=$2 rdir=$3 file=$4 sha key
  key=versionName; [ "$kind" = desktop ] && key=version
  if (( DRY )); then plan "scp $file 和 latest.json → $DEPLOY_SSH:$rdir,核对 sha256,旧 latest.json 留成 latest.json.bak-<旧版本>"; return 0; fi
  [ -f "$ldir/$file" ] || die "发版目录里没有 $file,先跑出包那一步"
  [ "$(manifest_field "$ldir/latest.json" "$key")" = "$VER" ] || die "$ldir/latest.json 不是 $VER 的"
  sha=$(manifest_field "$ldir/latest.json" sha256)
  scp -q "$ldir/$file" "$DEPLOY_SSH:$rdir/$file"
  scp -q "$ldir/latest.json" "$DEPLOY_SSH:$rdir/latest.json.tmp"
  RDIR=$rdir FILE=$file SHA=$sha KEY=$key VER=$VER remote RDIR FILE SHA KEY VER <<'EOF'
set -euo pipefail
cd "$RDIR"
[ "$(sha256sum "$FILE" | cut -d' ' -f1)" = "$SHA" ] || { echo "$FILE 传上去后 sha256 对不上" >&2; exit 1; }
old=$(sed -n "s/.*\"$KEY\":\"\([^\"]*\)\".*/\1/p" latest.json 2>/dev/null || true)
if [ -n "$old" ] && [ "$old" != "$VER" ]; then cp latest.json "latest.json.bak-$old"; fi
mv latest.json.tmp latest.json
echo "  $RDIR:${old:-无} → $VER"
EOF
}

step_publish() {
  need_cfg RELEASE_DIR DEPLOY_SSH
  if (( ! DRY )); then ssh_probe; fi
  if (( ! NO_ANDROID )); then publish_one android "$RELEASE_DIR" "$APP_RELEASE_REMOTE" "gopan-$VER.apk"; fi
  if (( WITH_DESKTOP )); then publish_one desktop "$RELEASE_DIR/desktop" "$APP_RELEASE_REMOTE/desktop" "gopan_${VER}_x64-setup.exe"; fi
  if (( NO_ANDROID && ! WITH_DESKTOP )); then say "  这一版没有安装包要发"; fi
}

step_verify() {
  local info mig users nodes bu bn repo_mig body
  need_cfg DEPLOY_SSH PUBLIC_URL
  repo_mig=$(repo_migration)
  ssh_probe
  info=$(remote_sql "select max(version_id) from goose_db_version;
select count(*) from users;
select count(*) from nodes where deleted_at is null;")
  mig=$(sed -n 1p <<<"$info") users=$(sed -n 2p <<<"$info") nodes=$(sed -n 3p <<<"$info")
  bu=$(state_get BEFORE_USERS) bn=$(state_get BEFORE_NODES)
  say "  迁移 $mig(仓库里最新 $repo_mig),用户 ${bu:-?} → $users,文件和文件夹 ${bn:-?} → $nodes"
  if (( ! DRY )); then
    [ "$mig" = "$repo_mig" ] || die "线上迁移是 $mig,仓库里最新是 $repo_mig"
    [ -z "$bu" ] || [ "$users" = "$bu" ] || warn "用户数变了($bu → $users)"
    [ -z "$bn" ] || [ "$nodes" -ge "$bn" ] || warn "文件和文件夹变少了($bn → $nodes),看看是不是有人在删东西"
  fi
  remote <<'EOF'
cd "$DEPLOY_DIR"
echo "  gopan 容器:$(docker compose -f "$COMPOSE_FILE" ps gopan --format '{{.Status}}')"
errs=$(docker compose -f "$COMPOSE_FILE" logs --since 5m gopan 2>&1 | grep -iE '"level":"(ERROR|error)"|panic' | tail -5)
if [ -n "$errs" ]; then echo "注意:最近 5 分钟的日志里有错误:"; echo "$errs"; else echo "  最近 5 分钟的日志里没有错误"; fi
EOF
  if (( ! NO_ANDROID )); then
    body=$(curl -fsS -m 10 "$PUBLIC_URL/api/app/android/latest" || true)
    if [[ $body == *"\"versionName\":\"$VER\""* ]]; then say "  对外的安卓安装包:$VER"
    elif (( DRY )); then say "  对外的安卓安装包现在是:$(printf '%s' "$body" | grep -o '"versionName":"[^"]*"' || echo 没读到)"
    else die "对外的安卓安装包不是 $VER:${body:0:120}"; fi
  fi
  if (( WITH_DESKTOP )); then
    body=$(curl -fsS -m 10 "$PUBLIC_URL/api/app/desktop/info" || true)
    if [[ $body == *"$VER"* ]]; then say "  对外的桌面端安装包:$VER"
    elif (( ! DRY )); then die "对外的桌面端安装包不是 $VER:${body:0:120}"; fi
  fi
  say "  回滚:$(rollback_hint)"
}

step_cleanup() {
  need_cfg DEPLOY_SSH
  ssh_probe
  DRYRUN=$DRY remote DRYRUN KEEP_ROLLBACK KEEP_PRE_MIN KEEP_PRE_DAYS SERVER_BACKUP_DIR <<'EOF'
set -uo pipefail
act() { if [ "$DRYRUN" = 1 ]; then echo "  (dry-run)会删 $1"; else "${@:2}" >/dev/null && echo "  删了 $1"; fi; }
# 回滚镜像:按镜像的创建时间,留最新的 KEEP_ROLLBACK 个;gopan:latest 不碰。只删 gopan:rollback-* 这几个点名的标签
docker images gopan --format '{{.CreatedAt}}|{{.Tag}}' | grep '|rollback-' | sort -r | tail -n +$((KEEP_ROLLBACK + 1)) | cut -d'|' -f2 |
while read -r t; do act "gopan:$t" docker image rm "gopan:$t"; done
# 上线前的数据库备份:每处留最新的 KEEP_PRE_MIN 份;再旧的过了 KEEP_PRE_DAYS 天才删
for pat in "$DEPLOY_DIR/pre-*.sql.gz" "$SERVER_BACKUP_DIR/pre-*"; do
  ls -1dt $pat 2>/dev/null | tail -n +$((KEEP_PRE_MIN + 1)) |
  while read -r f; do
    if [ -n "$(find "$f" -maxdepth 0 -mtime +"$KEEP_PRE_DAYS")" ]; then act "$f" rm -rf -- "$f"; fi
  done
done
echo "  留着的回滚镜像:$(docker images gopan --format '{{.Tag}}' | grep '^rollback-' | sort -r | tr '\n' ' ')"
echo "  磁盘:$(df -h / | awk 'NR==2 {print $3 " / " $2 ",用了 " $5}')"
EOF
}

# =====================================================================
idx() { local i; for i in "${!STEPS[@]}"; do if [ "${STEPS[$i]}" = "$1" ]; then echo "$i"; return 0; fi; done; echo -1; }
START=0 END=$(( ${#STEPS[@]} - 1 ))
[ -z "$FROM" ] || START=$(idx "$FROM")
[ -z "$TO" ] || END=$(idx "$TO")
if [ -n "$ONLY" ]; then START=$(idx "$ONLY"); END=$START; fi
(( START >= 0 && END >= 0 )) || { echo "没有这个步骤;有:${STEPS[*]}" >&2; exit 2; }
CUR_END=${STEPS[$END]}
need_cfg RELEASE_DIR

if (( ! DRY )) && [ -n "$RELEASE_DIR" ]; then
  mkdir -p "$RELEASE_DIR"
  exec > >(tee -a "$RELEASE_DIR/release-$VER.log") 2>&1
fi
MODE=""; if (( DRY )); then MODE=",dry-run:只打印,不改东西"; fi
say "==== gopan $VER 发版($(date '+%F %T'))$MODE"
say "     步骤:${STEPS[*]:$START:$((END - START + 1))}"

for (( i = START; i <= END; i++ )); do
  CUR=${STEPS[$i]}
  if [ "$CUR" = apk ] && (( NO_ANDROID )); then continue; fi
  if [ "$CUR" = desktop ] && (( ! WITH_DESKTOP )); then continue; fi
  printf '\n== %s/%s %s:%s\n' "$((i + 1))" "${#STEPS[@]}" "$CUR" "${STEP_DESC[$CUR]}"
  "step_$CUR"
done
CUR=""
if (( DRY )); then say $'\n'"dry-run 走完了,什么都没改。"
else say $'\n'"完成:$VER(${STEPS[$START]} → ${STEPS[$END]})。记录在 $RELEASE_DIR/release-$VER.log"; fi
