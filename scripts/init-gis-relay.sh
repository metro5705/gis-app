#!/usr/bin/env bash
# 为已接入内网的 Ubuntu/Debian 服务器配置 GIS-App 的固定 TCP 转发。
set -Eeuo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077

fail() { printf '错误：%s\n' "$*" >&2; exit 1; }
usage() {
    printf '%s\n' '用法：sudo bash init-gis-relay.sh [--https-only] [--check]' \
        '不带参数：交互安装或修改 HTTP 中转（默认 TCP 3000）。' \
        '--https-only：单独安装或修改 HTTPS 透传（默认 TCP 443），不动 HTTP。' \
        '--check：只检查所选入口，不安装软件、不修改服务。'
}
check_only=0
https_only=0
for arg in "$@"; do
    case "$arg" in
        -h|--help) usage; exit 0 ;;
        --check) check_only=1 ;;
        --https-only) https_only=1 ;;
        *) usage >&2; exit 2 ;;
    esac
done
(( check_only || EUID == 0 )) || fail '请用 sudo bash init-gis-relay.sh 运行。'
# shellcheck source=/dev/null
. /etc/os-release
case "$ID" in ubuntu|debian) ;; *) fail '仅支持以 systemd 启动的 Ubuntu 或 Debian。' ;; esac
[[ -d /run/systemd/system ]] || fail '未检测到正在运行的 systemd。请在新服务器系统中直接执行。'

proxy=/usr/lib/systemd/systemd-socket-proxyd
[[ -x $proxy ]] || proxy=/lib/systemd/systemd-socket-proxyd
[[ -x $proxy ]] || fail '缺少 systemd-socket-proxyd，请检查本机发行版的 systemd 软件包。'
packages=()
command -v curl >/dev/null || packages+=(curl)
command -v python3 >/dev/null || packages+=(python3)
if ! command -v ip >/dev/null || ! command -v ss >/dev/null; then packages+=(iproute2); fi
if (( https_only )) && [[ ! -s /etc/ssl/certs/ca-certificates.crt ]]; then packages+=(ca-certificates); fi
if ((${#packages[@]})); then
    (( ! check_only )) || fail "检查依赖缺失：${packages[*]}。请先安装，或直接运行安装模式。"
    read -r -p "需要用系统软件源安装 ${packages[*]}，继续？[y/N] " answer
    [[ ${answer,,} == y ]] || fail '已取消。'
    apt-get update && apt-get install -y --no-install-recommends "${packages[@]}" || fail '依赖安装失败，请检查 apt 软件源后重试。'
fi

port_ok() { [[ $1 =~ ^[1-9][0-9]{0,4}$ ]] && (( $1 <= 65535 )); }
dns_name_ok() {
    local LC_ALL=C
    [[ ${#1} -le 253 && $1 =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$ ]]
}
bracket_address() {
    if [[ $1 == *:* ]]; then printf '[%s]' "$1"; else printf '%s' "$1"; fi
}
health_url() {
    if (( https_only )); then printf 'https://%s:%s/api/health' "$tls_name" "$2"
    else printf 'http://%s:%s/api/health' "$(bracket_address "$1")" "$2"; fi
}
probe() {
    local result
    local -a route_args=()
    # Pin the connection, not TLS identity: keep SNI and normal CA/name validation.
    if (( https_only )); then route_args=(--resolve "$tls_name:$2:$(bracket_address "$1")"); fi
    result=$(curl -qgfsS --noproxy '*' --connect-timeout 3 --max-time 8 --max-filesize 16384 \
        "${route_args[@]}" --write-out $'\n%{http_code}' "$(health_url "$1" "$2")") || return 1
    [[ $result == *$'\n200' ]] || return 1
    printf '%s' "${result%$'\n200'}" | python3 -c '
import json, sys
try:
    body = json.load(sys.stdin)
except ValueError:
    sys.exit(1)
sys.exit(not (isinstance(body, dict) and body.get("status") == "ok" and body.get("service") == "gis-point-app"))'
}

name=gis-app-relay
default_port=3000
tls_name=''
if (( https_only )); then
    name=gis-app-relay-https
    default_port=443
    tls_name=dt.636096.xyz
fi
socket=$name.socket
service=$name.service
unit_dir=/etc/systemd/system
if (( ! check_only )); then
    exec 9>/run/lock/gis-app-relay-init.lock
    flock -n 9 || fail '另一个初始化脚本正在运行。'
fi

# Compare the full unit templates before allowing an update, including the original IPv4-only layout.
render_units() {
    local dir=$1 addr=$2 port=$3 target=$4 binary=$5 version=$6 health_name=${7:-}
    local endpoint bind=ipv6-only families='AF_INET AF_UNIX'
    case "$addr" in
        all) endpoint="[::]:$port"; bind=both ;;
        *:*) endpoint="[$addr]:$port" ;;
        *) endpoint="$addr:$port" ;;
    esac
    if [[ $version == 2 ]]; then families='AF_INET AF_INET6 AF_UNIX'; fi
    {
        printf '[Unit]\nDescription=GIS-App TCP relay listener\n\n[Socket]\nListenStream=%s\n' "$endpoint"
        if [[ $version == 2 ]]; then printf 'BindIPv6Only=%s\n' "$bind"; fi
        printf 'FreeBind=yes\nAccept=no\n\n[Install]\nWantedBy=sockets.target\n'
    } > "$dir/$socket" || return 1
    # https://manpages.debian.org/bookworm/systemd/systemd-socket-proxyd.8.en.html
    cat > "$dir/$service" <<EOF
[Unit]
Description=GIS-App TCP relay to private backend
Requires=$socket
After=$socket
PartOf=$socket

[Service]
# The installer tests HTTP readiness; older proxyd versions may not send READY=1.
Type=exec
ExecStart=$binary $target
Restart=on-failure
RestartSec=2s
DynamicUser=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
RestrictAddressFamilies=$families
EOF
    if [[ -n $health_name ]]; then printf '# TLSHealthName=%s\n' "$health_name" >> "$dir/$service"; fi
}

existing=0
was_active=0
was_enabled=0
stage=$(mktemp -d)
rollback=0
restore_previous() {
    systemctl stop "$socket" "$service" >/dev/null 2>&1 || true
    if (( ! was_enabled )); then
        if [[ -e $unit_dir/$socket ]]; then systemctl disable "$socket" >/dev/null || return 1; fi
    fi
    if (( existing )); then
        cp -p -- "$stage/previous/$socket" "$stage/previous/$service" "$unit_dir/" || return 1
    else
        rm -f -- "$unit_dir/$socket" "$unit_dir/$service" || return 1
    fi
    systemctl daemon-reload || return 1
    if (( was_active )); then systemctl start "$socket" || return 1; fi
}
cleanup() {
    if (( rollback )); then
        printf '%s\n' '新配置未生效，正在恢复安装前的配置和监听状态。' >&2
        if ! restore_previous; then
            printf '自动恢复失败。请查看 systemd 日志；旧单元备份目录：%s/previous\n' "$stage" >&2
            return
        fi
        printf '%s\n' '已恢复。' >&2
    fi
    rm -rf -- "$stage"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for unit in "$socket" "$service"; do
    dropins=$(systemctl show -p DropInPaths --value "$unit") || fail '无法查询 systemd 覆盖配置。'
    [[ -z $dropins ]] || fail "检测到 $unit 的覆盖配置，请先检查。"
    state=$(systemctl show -p LoadState --value "$unit") || fail '无法查询 systemd。'
    if [[ $state == not-found && ! -e $unit_dir/$unit && ! -L $unit_dir/$unit ]]; then
        continue
    fi
    fragment=$(systemctl show -p FragmentPath --value "$unit") || fail '无法查询 systemd 单元路径。'
    [[ $state == loaded && $fragment == "$unit_dir/$unit" && -f $unit_dir/$unit && ! -L $unit_dir/$unit ]] \
        || fail "发现不受本脚本管理的单元 $unit；不会覆盖。"
    (( existing += 1 ))
done

default_ip=10.2.3.12
default_upstream_port=$default_port
default_listen=all
default_listen_port=$default_port
if (( existing )); then
    (( existing == 2 )) || fail '现有中转单元不完整；不会覆盖。'
    unit_value() { awk -v key="$2=" 'index($0, key) == 1 {print substr($0, length(key) + 1)}' "$1"; }
    old_endpoint=$(unit_value "$unit_dir/$socket" ListenStream)
    old_bind=$(unit_value "$unit_dir/$socket" BindIPv6Only)
    default_listen_port=${old_endpoint##*:}
    default_listen=${old_endpoint%:*}
    if [[ $default_listen == \[*\] ]]; then default_listen=${default_listen:1:-1}; fi
    if [[ $default_listen == :: && $old_bind == both ]]; then default_listen=all; fi
    old_version=1
    if [[ -n $old_bind ]]; then old_version=2; fi
    read -r old_proxy old_target _ <<< "$(unit_value "$unit_dir/$service" ExecStart)"
    if (( https_only )); then
        tls_name=$(unit_value "$unit_dir/$service" '# TLSHealthName')
        dns_name_ok "$tls_name" && [[ $old_version == 2 ]] \
            || fail '现有 HTTPS 单元没有可识别的证书域名；不会覆盖。'
    fi
    default_ip=${old_target%:*}
    default_upstream_port=${old_target##*:}
    [[ $old_proxy == /usr/lib/systemd/systemd-socket-proxyd || $old_proxy == /lib/systemd/systemd-socket-proxyd ]] \
        && port_ok "$default_listen_port" && port_ok "$default_upstream_port" \
        || fail '现有中转单元不是本脚本生成的配置；不会覆盖。'
    render_units "$stage" "$default_listen" "$default_listen_port" "$old_target" "$old_proxy" "$old_version" "$tls_name"
    cmp -s "$stage/$socket" "$unit_dir/$socket" && cmp -s "$stage/$service" "$unit_dir/$service" \
        || fail '现有中转单元已手动修改，或不是本脚本的配置；不会覆盖。'
    case $(systemctl show -p ActiveState --value "$socket") in
        active) was_active=1 ;;
        inactive|failed) ;;
        *) fail '中转监听正在启动或停止，请稍后重试。' ;;
    esac
    case $(systemctl is-enabled "$socket") in
        enabled) was_enabled=1 ;;
        disabled) ;;
        *) fail '现有中转的开机状态不是常规 enabled/disabled，请先检查。' ;;
    esac
    printf '检测到现有中转：监听 %s，端口 %s，上游 %s。以下提示回车保留现有值。\n' "$default_listen" "$default_listen_port" "$old_target"
fi

printf '%s\n' '先接通不依赖旧中转机的内网/虚拟局域网。请填写 GIS-App 本机的内网地址，不要填写旧公网入口。'
read -r -p "GIS-App 内网 IPv4 [$default_ip]：" upstream_ip
upstream_ip=${upstream_ip:-$default_ip}
python3 -c '
import ipaddress, sys
ip = ipaddress.IPv4Address(sys.argv[1])
nets = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10")
sys.exit(not any(ip in ipaddress.IPv4Network(net) for net in nets))' "$upstream_ip" 2>/dev/null \
    || fail '上游须是内网 IPv4（支持 10/8、172.16/12、192.168/16、100.64/10）。'
read -r -p "GIS-App 内网端口 [$default_upstream_port]：" upstream_port
upstream_port=${upstream_port:-$default_upstream_port}
port_ok "$upstream_port" || fail '上游端口应是 1–65535 的十进制整数。'
if (( https_only )); then
    read -r -p "GIS-App HTTPS 证书域名 [$tls_name]：" answer
    tls_name=${answer:-$tls_name}
    dns_name_ok "$tls_name" || fail '请输入证书中的完整 DNS 域名，不要加协议、端口或通配符。'
fi
route=$(ip -4 route get "$upstream_ip") || fail "没有到 $upstream_ip 的可用路由。"
[[ $route != 'local '* ]] || fail '上游 IP 属于当前机器。请在新的中转服务器上运行，不要指向自身。'
printf '内网路由：%s\n检查 %s → %s:%s …\n' "${route%%$'\n'*}" "$(health_url "$upstream_ip" "$upstream_port")" "$upstream_ip" "$upstream_port"
if ! probe "$upstream_ip" "$upstream_port"; then
    if (( https_only )); then fail '上游 HTTPS 检查未通过；请检查内网路由、HTTPS 端口、证书域名及证书链。'; fi
    fail '未收到 GIS-App 的健康响应；请检查虚拟局域网、后端监听及后端防火墙后重试。'
fi
printf '上游检查通过。本机 IP 地址：\n'
ip -br addr show
read -r -p "监听地址 [$default_listen]（all=所有 IPv4/IPv6；也可填单一 IP、0.0.0.0 或 ::）：" listen_ip
listen_ip=${listen_ip:-$default_listen}
if [[ $listen_ip != all ]]; then
    [[ $listen_ip != *%* ]] || fail '不支持带接口作用域的 IPv6 地址；请填 all 或其他本机地址。'
    listen_ip=$(python3 -c 'import ipaddress, sys; print(ipaddress.ip_address(sys.argv[1]))' "$listen_ip" 2>/dev/null) \
        || fail '监听地址必须为 all 或 IP 地址，不要加方括号、域名或端口。'
    if [[ $listen_ip != 0.0.0.0 && $listen_ip != :: ]]; then
        ip -o addr show | awk -v addr="$listen_ip" '$3 == "inet" || $3 == "inet6" {sub(/\/.*/, "", $4); if ($4 == addr) found=1} END {exit !found}' \
            || fail '该 IP 未配置在本机；云公网 IP 若由 NAT 映射，请填写对应网卡 IP 或 all。'
        [[ $listen_ip != fe[89ab]*:* ]] || fail 'IPv6 链路本地地址需要接口作用域；请填 all 或其他本机地址。'
    fi
fi
if [[ $listen_ip == all || $listen_ip == *:* ]]; then
    python3 -c 'import socket; socket.socket(socket.AF_INET6).bind(("::1", 0))' 2>/dev/null \
        || fail '本机 IPv6 不可用，请启用 IPv6（包括 ::1），或明确填写 0.0.0.0 仅监听 IPv4。'
fi
read -r -p "对外监听 TCP 端口 [$default_listen_port]：" listen_port
listen_port=${listen_port:-$default_listen_port}
port_ok "$listen_port" || fail '监听端口应是 1–65535 的十进制整数。'

# A managed, active socket has exactly one listener. Refuse any extra listeners on the requested port.
listeners=$(ss -H -lnt "sport = :$listen_port") || fail '无法检查 TCP 监听。'
if [[ -n $listeners ]] && ! { (( was_active )) && [[ $listen_port == "$default_listen_port" && $listeners != *$'\n'* ]]; }; then
    printf '%s\n' "$listeners" >&2
    fail "端口 $listen_port 已有其他监听，请选择其他端口。"
fi
render_units "$stage" "$listen_ip" "$listen_port" "$upstream_ip:$upstream_port" "$proxy" 2 "$tls_name"
systemd-analyze verify "$stage/$socket" "$stage/$service" || fail 'systemd 单元校验失败。'

printf '\n配置：监听 %s，TCP %s -> %s:%s' "$listen_ip" "$listen_port" "$upstream_ip" "$upstream_port"
if (( https_only )); then printf '（HTTPS 透传，证书域名 %s）\n' "$tls_name"
else printf '（明文 HTTP）\n'; fi
if (( check_only )); then
    printf '%s\n' '检查通过，未安装软件、未修改服务。'; exit 0
fi
if (( was_active && was_enabled )) \
    && cmp -s "$stage/$socket" "$unit_dir/$socket" && cmp -s "$stage/$service" "$unit_dir/$service"; then
    printf '%s\n' '配置未变化，中转保持运行，未重启。'
    exit 0
fi
if [[ $listen_ip == 127.* || $listen_ip == ::1 ]]; then
    printf '%s\n' '仅本机能访问。若需要远程客户端连接，请取消并填写相应网卡 IP 或 all。'
else
    printf '请先在云安全组/主机防火墙限制 TCP %s 的入站来源，同时检查 IPv4 和 IPv6 规则。脚本不会修改防火墙、网卡或 DNS。\n' "$listen_port"
    if (( ! https_only )); then
        printf '%s\n' 'HTTP 不加密；不要对整个互联网开放。正式登录请优先使用已受信任的 HTTPS 入口。'
    fi
fi
if (( was_active )); then printf '%s\n' '应用变更会短暂中断现有中转连接。'; fi
read -r -p '确认以上设置并启用中转？输入 yes 继续：' answer
[[ $answer == yes ]] || fail '已取消。'

if (( existing )); then
    mkdir "$stage/previous"
    cp -p -- "$unit_dir/$socket" "$unit_dir/$service" "$stage/previous/"
fi
rollback=1
if (( existing )); then systemctl stop "$socket" "$service"; fi
install -m 0644 -- "$stage/$service" "$stage/$socket" "$unit_dir/"
systemctl daemon-reload
systemctl start "$socket"
case "$listen_ip" in
    all) test_ips=(127.0.0.1 ::1) ;;
    0.0.0.0) test_ips=(127.0.0.1) ;;
    ::) test_ips=(::1) ;;
    *) test_ips=("$listen_ip") ;;
esac
for test_ip in "${test_ips[@]}"; do
    probe "$test_ip" "$listen_port" \
        || fail "经 $test_ip 访问 $(health_url "$test_ip" "$listen_port") 失败；查看 journalctl -u $service。"
    printf '中转健康检查通过：%s（连接地址 %s）\n' "$(health_url "$test_ip" "$listen_port")" "$test_ip"
done
systemctl enable "$socket"
systemctl is-enabled --quiet "$socket"
systemctl is-active --quiet "$socket"
systemctl is-active --quiet "$service"
rollback=0
if (( https_only )); then
    printf '\n已开机自启。先用 curl --resolve %s:%s:<中转IP> %s 从实际客户端验证，再切换 DNS。\n' \
        "$tls_name" "$listen_port" "$(health_url "$test_ip" "$listen_port")"
else
    printf '\n已开机自启。请从实际客户端检查 TCP %s 上的 /api/health，再切换。IPv6 网址需给地址加方括号。\n' "$listen_port"
fi
printf '查看日志：sudo journalctl -u %s -u %s -n 50 --no-pager\n' "$socket" "$service"
