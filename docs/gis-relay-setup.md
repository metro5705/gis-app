# GIS-App 中转机替换（Ubuntu / Debian）

这不是 GIS-App 安装脚本，中转机不需要 Node.js、项目库、数据库或证书私钥。脚本管理两个互相独立的 TCP 入口，默认监听所有 IPv4 和 IPv6：不带参数配置 HTTP `3000 → 10.2.3.12:3000`；带 `--https-only` 配置 HTTPS 透传 `443 → 10.2.3.12:443`。HTTPS 证书仍由 GIS 主机提供，域名默认 `dt.636096.xyz`。

## 准备与执行

1. **先接好独立内网链路。** 给新机自己的内网节点地址，不要复用仍在线的旧节点地址。若使用 OpenP2P，保证新机加入同一虚拟局域网并能直达 `10.2.3.12:3000`，且路径不经过旧机。如果旧机同时是网络控制端、路由器或唯一中继，请先保证这些功能在旧机掉线时仍可用。脚本不会配置或复制 VPN/OpenP2P。
2. 从 `/app/gis-app/scripts/init-gis-relay.sh` 将这一个文件复制到新服务器。在 SSH 终端运行：

   ```bash
   sudo bash ./init-gis-relay.sh
   ```

   上述命令配置 HTTP。若已用 OpenP2P 或其他方式提供 HTTP 3000，或者只想部署 HTTPS，直接执行 `sudo bash ./init-gis-relay.sh --https-only`，无需重装或停止 HTTP。也可加 `--check`（例如 `bash ./init-gis-relay.sh --https-only --check`）只检查所选入口，不安装依赖、不修改服务。
3. 初装时按模式使用默认的上游和端口。监听地址回车接受 `all`，即所有 IPv4 和 IPv6。也可填 `0.0.0.0`（仅所有 IPv4）、`::`（仅所有 IPv6）或一个本机地址（不加方括号）。如果系统禁用了 IPv6，先启用 IPv6 或明确选择 IPv4。监听所有地址不等于拥有公网 IPv6，还需有可达的 IPv6 地址和路由。
4. 在确认 `yes` **之前**，请在云安全组和主机防火墙为所选入口配置 TCP 入站规则，IPv4 和 IPv6 规则都要检查。让后端防火墙允许来自中转机内网 IP 的访问。脚本不会改动防火墙、网卡、SSH、DNS 或应用。3000 是明文 HTTP，只适合可信网络或临时兼容；正式登录用受信任 HTTPS。若启用 HTTPS，内网链路须能直达 `10.2.3.12:443`，并确保所填域名在后端证书中；如果 443 已有监听，脚本不会替换它。

## 验证并切换

脚本先直连上游 `/api/health` 检查 HTTP 200 和 GIS-App 标识，启动后再从本机测试中转。默认双栈下会分别验证 IPv4 和 IPv6，都通过才完成配置。

请从实际客户端所在的网络测试，不要用新机本地测试替代安全组或公网验收：

```bash
curl -fsS --max-time 8 http://NEW_RELAY_IP:3000/api/health
curl -gfsS --max-time 8 'http://[2001:db8::10]:3000/api/health'  # 换成实际 IPv6
# 用 HTTPS 域名校验证书，强制通过旧中转机 IP（不提前更改 DNS）：
curl -fsS --max-time 8 --resolve dt.636096.xyz:443:43.196.109.41 https://dt.636096.xyz/api/health
```

在真实客户端验证 HTTPS 后，如需让 IPv4 客户端访问 `dt.636096.xyz` 时经过此中转，可再设置相应 A 记录，保留现有 AAAA。直接用 `https://43.196.109.41` 会证书名称不匹配；不要加 `-k` 将它当作通过验收。

预期返回 JSON，其中 `"status":"ok"`、`"service":"gis-point-app"`。在可信网络再用测试账号检查页面、登录和附件读取。转发不改变应用鉴权，不新增请求体大小限制；后端看到的是中转机的内网 IP，因此按 IP 的 API 限流可能由多个客户端共享。若入口更换了 IP，浏览器会按新主机单独保存会话，通常需要重新登录。

原先填写 `43.196.109.41:3000` 的客户端需换用新 IP（或可切换的域名）；脚本不能接管旧 IP。当前微信小程序开发版的默认 HTTP 地址写在 `gis-app-wechat/miniprogram/lib/api.js` 的 `DEVELOP_ORIGIN`，如果确实使用该开发版，按需更新后重新编译；正式版 HTTPS 入口不变。建议趁旧机还能用时平行部署新机，从客户端验证后切换；本方案不做自动故障切换。

## 修改配置或停用

把最新版脚本复制到中转机，按要修改的入口再次运行（HTTP 不带参数；HTTPS 带 `--https-only`）。脚本会读取所选入口的现有配置作为提示默认值，按回车保留。旧脚本装的 IPv4 监听也可直接迁移：在监听地址一项填 `all`。配置未变化且已启用时不重启；有实际变更时只会短暂断开所选入口的连接，启动或健康检查失败则恢复原来的单元和监听状态。手工修改过的单元或有自定义覆盖文件的单元不会被覆盖。

```bash
sudo systemctl status gis-app-relay.socket gis-app-relay.service --no-pager
sudo journalctl -u gis-app-relay.socket -u gis-app-relay.service -n 50 --no-pager
sudo systemctl disable --now gis-app-relay.socket
# 仅停止 HTTPS，不影响 HTTP：
sudo systemctl disable --now gis-app-relay-https.socket
```

进程按需启动，首次请求之前 `.service` 可以是 inactive，`.socket` 应为 listening。停用会断开该中转上的连接，不会停止内网 GIS-App。
