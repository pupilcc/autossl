# AutoSSL

[English](README.md)

**其他域名只需添加一条 CNAME，AutoSSL 就能自动申请和续期证书。**

先把一个域名（例如 `alias.com`）托管在 Cloudflare，并将它的 API Token 配置给 AutoSSL。其他需要证书的域名，即使使用不同的 DNS 服务商，也只需添加一条 CNAME，指向 `alias.com` 下的对应验证记录。AutoSSL 随后通过 [acme.sh DNS 别名模式](https://github.com/acmesh-official/acme.sh/wiki/DNS-alias-mode)完成证书签发和续期，不再需要这些域名各自的 DNS API 凭据。

AutoSSL 为目标基础域名和通配符域名申请同一张证书，通过固定的证书与私钥 URL 提供给部署脚本。控制台新申请默认使用 ECDSA P-384，也可选择 ECDSA P-256 或 RSA 2048、3072、4096。

![AutoSSL console](docs/images/console.zh-CN.png)

## AutoSSL 解决什么问题

| 直接使用目标域名的 DNS API | 使用 AutoSSL |
| --- | --- |
| 保存每个目标 DNS 区域的 API 凭据。 | 只保存验证区域的一份 Cloudflare Token。 |
| 依赖每家目标 DNS 服务商提供 API。 | 目标 DNS 服务商只需支持 CNAME。 |
| 每台服务器分别签发、续期和部署证书。 | 集中签发和续期，目标服务器只需下载文件。 |

目标域名无需使用 Cloudflare，无需向 AutoSSL 提供自身 DNS API，也无需更换 NS。CNAME 只需配置一次，后续自动续期会继续使用它。

## 工作原理

假设 Cloudflare 托管的统一验证域名是 `alias.com`，现在需要为 `example.com` 签发证书。

1. 在 AutoSSL 中设置 `ACME_ALIAS=alias.com` 和 `ACME_ALIAS_PER_DOMAIN=true`。
2. 在 `example.com` 的 DNS 区域添加：

   ```dns
   _acme-challenge.example.com. CNAME _acme-challenge.example.com.alias.com.
   ```

3. 在 AutoSSL 控制台提交基础域名 `example.com`。
4. AutoSSL 使用 Cloudflare DNS 钩子调用 acme.sh：

   ```sh
   acme.sh --issue --dns dns_cf \
     -d example.com -d '*.example.com' \
     --challenge-alias example.com.alias.com \
     --challenge-alias example.com.alias.com \
     --keylength ec-384
   ```

5. acme.sh 使用 `CF_Token` 在 Cloudflare 区域写入 TXT 验证记录。Let's Encrypt 查询目标域名后会沿着 CNAME 找到该记录：

   ```text
   _acme-challenge.example.com
     CNAME -> _acme-challenge.example.com.alias.com
                 TXT <- acme.sh 通过 Cloudflare API 写入
   ```

6. Let's Encrypt 验证 TXT 记录后，为 `example.com` 和 `*.example.com` 签发证书。AutoSSL 将完整证书链和私钥安装到固定的下载 URL。

AutoSSL 每天在容器时间 01:30 运行 `acme.sh --cron`。请保留所有 CNAME，并持久化 `/root/.acme.sh`，让续期继续使用相同的验证路径和 ACME 账户。

## 配置与部署

### 1. 准备 Cloudflare 验证域名

将 `alias.com` 这样的域名添加到 Cloudflare，并将它专门用作 DNS-01 验证区域。创建仅授权该区域的 API Token，授予 DNS 编辑和区域读取权限，然后记录 Zone ID。

这个 Token 只需要访问 `alias.com`，不需要访问任何目标域名。

### 2. 添加目标域名的 CNAME

为每个目标基础域名添加上文所示的 CNAME。如果目标域名也使用 Cloudflare，请将记录的代理状态设为 **仅限 DNS**。签发完成后不要删除该记录，自动续期仍会使用它。

### 3. 部署 AutoSSL

创建 `docker-compose.yml`：

```yaml
services:
  autossl:
    image: ghcr.io/pupilcc/autossl:latest
    container_name: autossl
    restart: always
    ports:
      - "3000:3000"
    volumes:
      - data:/root/data
      - acme:/root/.acme.sh
    environment:
      DOMAIN: https://ssl.example.com
      ADMIN_USERNAME: admin
      ADMIN_PASSWORD: replace-with-a-long-random-password
      DOWNLOAD_AUTH_ENABLED: "true"
      DOWNLOAD_AUTH_TOKEN: replace-with-a-long-random-token
      ACME_CA: letsencrypt
      ACME_EMAIL: admin@example.com
      ACME_DNS: dns_cf
      ACME_ALIAS: alias.com
      ACME_ALIAS_PER_DOMAIN: "true"
      ACME_DEBUG: "false"
      CF_Zone_ID: xxxxxxxx
      CF_Token: xxxxxx

volumes:
  data:
  acme:
```

启动服务：

```sh
docker compose up -d
```

配置 HTTPS 反向代理，将 `ssl.example.com` 转发到 Web 控制台的 `3000` 端口。Go API 仅在容器内监听 `127.0.0.1:1323`，不应直接公开。登录后只需提交 `example.com` 这样的基础域名，AutoSSL 会自动加入通配符域名。

## 配置项

| 变量 | 用途 |
| --- | --- |
| `DOMAIN` | 控制台公开 URL，用于限制管理操作来源和生成 `/dl/...` 下载链接，请勿以 `/` 结尾。 |
| `ADMIN_USERNAME` | 控制台用户名。 |
| `ADMIN_PASSWORD` | 控制台密码和 JWT 签名密钥，请使用足够长的随机值。 |
| `DOWNLOAD_AUTH_ENABLED` | 仅 `true` 启用下载鉴权；未设置或其他值保持原有的免令牌下载。 |
| `DOWNLOAD_AUTH_TOKEN` | 下载鉴权令牌；启用下载鉴权时必填。 |
| `ACME_CA` | acme.sh CA 名称，例如 `letsencrypt`。 |
| `ACME_EMAIL` | ACME 账户邮箱。 |
| `ACME_DNS` | acme.sh DNS 钩子；Cloudflare 验证区域使用 `dns_cf`。 |
| `ACME_ALIAS` | 由 Cloudflare 托管的统一验证域名。 |
| `ACME_ALIAS_PER_DOMAIN` | 仅 `true` 为每个目标域名使用 `<目标基础域名>.<ACME_ALIAS>`；其他值使所有域名共用 `ACME_ALIAS`。详见下文。 |
| `ACME_DEBUG` | `true` 表示启用 acme.sh 一级调试日志。 |
| `CF_Zone_ID` | Cloudflare 验证域名所在区域的 Zone ID。 |
| `CF_Token` | 有权管理该区域 DNS 记录的 API Token。 |

### `ACME_ALIAS_PER_DOMAIN` 如何工作

该变量决定 AutoSSL 是为每个目标域名生成独立验证别名，还是让所有目标域名直接共用 `ACME_ALIAS`。只有值为 `true`（不区分大小写）时才会启用；未设置、`false` 或其他值均表示关闭。

假设 `ACME_ALIAS=alias.com`，签发目标为 `example.com`：

| 设置 | 传给 acme.sh 的验证别名 | CNAME 目标 | 结果 |
| --- | --- | --- | --- |
| `ACME_ALIAS_PER_DOMAIN=true` | `example.com.alias.com` | `_acme-challenge.example.com.alias.com` | 每个目标基础域名使用独立记录，推荐。 |
| 未设置或非 `true` | `alias.com` | `_acme-challenge.alias.com` | 所有目标域名共用同一记录，并发验证可能互相干扰。 |

启用后，别名按 `<目标基础域名>.<ACME_ALIAS>` 生成。AutoSSL 会移除输入末尾的点和开头的 `*.`，并转为小写；例如 `*.Example.COM.` 会得到 `example.com.alias.com`。同一张证书中的 `example.com` 和 `*.example.com` 会共用这个别名，但其他目标域名使用各自的别名，因此可以安全地共享同一个 Cloudflare 区域和 API Token。

每个目标域名的 CNAME 必须与当前模式匹配。该变量只在 AutoSSL 发起新的 `acme.sh --issue` 时参与生成参数；`acme.sh --cron` 会使用已保存的签发配置。修改 `ACME_ALIAS` 或此变量时，请保留旧 CNAME，直到相关证书按新配置重新签发并确认续期路径已经更新。

## Cloudflare Universal SSL 冲突

如果目标域名也使用 Cloudflare，Universal SSL 可能在目标区域发布隐藏的 `_acme-challenge` TXT 记录，导致 Let's Encrypt 以 `Incorrect TXT record` 拒绝委派验证。

遇到此问题时，请在目标域名所在区域的 **SSL/TLS -> Edge Certificates** 中关闭 Universal SSL，等待 DNS 缓存过期后重试。此操作会影响依赖 Cloudflare 边缘证书的代理站点，请先确认这些站点已经配置其他有效的边缘证书。详情参见 [Cloudflare 说明](https://developers.cloudflare.com/dns/manage-dns-records/troubleshooting/unexpected-dns-records/#acme_challenge-txt-records)。

## 证书分发

在证书详情中点击 **更换密钥**，选择 ECDSA P-384（默认）、ECDSA P-256 或 RSA 2048、3072、4096。确认后，AutoSSL 会按所选算法生成新私钥，使用当前 ACME 和 DNS 配置为原有域名重新签发证书。校验成功后，原下载链接会提供配套的新证书和私钥。

控制台会为每张证书提供独立的 `.crt` 和 `.key` URL。两个下载码可以分别轮换，轮换后对应的旧 URL 会立即失效。私钥响应带有 `Cache-Control: no-store`；仍应将私钥 URL 视为机密信息，并且只通过 HTTPS 暴露 AutoSSL。

### 同步到 Dooki CDN

1. 在 Dooki 控制台的「API 令牌」页面创建个人访问令牌，仅授权需要同步的主域名和 `ssl:write` 权限。
2. 在 AutoSSL 控制台侧边栏选择 **同步到云厂商**（手机上先点 **菜单**）。在 **Dooki CDN** 下填入令牌值，点击 **保存令牌**。无需加 `Bearer` 前缀。所有域名共用此令牌。原先通过环境变量配置的令牌需在此重新填写。
3. 选择 **本地证书**，手动填写 **Dooki 远端域名**，点击 **添加域名**。核对证书和远端域名后，点击 **添加并上传**。首次上传成功后，这条记录会出现在 **已添加域名** 列表中，自动参与每日同步。
4. 同一张证书可以添加多个远端域名。例如，选择覆盖 `*.example.com` 的证书，先添加 `cdn.example.com`，再填写并添加 `img.example.com`。每次填写一个具体域名，无需加协议、路径或通配符。

在 **已添加域名** 列表中点击 **移除同步** 并确认，只会停止将该证书同步到对应的远端域名。其他域名的同步不受影响，AutoSSL 和 Dooki 上的证书都会保留。

**上传会将覆盖的站点切换到自定义证书模式，可能替换已有证书。** 请先确认目标主域名已在 Dooki 中创建，证书覆盖所需站点。

AutoSSL 通过 HTTPS 将填写的远端域名、完整 PEM 证书链和私钥发送到 Dooki 的 Certimate Webhook。无需填写 ID 或安装 Certimate。旧版同步记录保留原先使用的基础域名。

每天的续期任务结束后，AutoSSL 会逐个检查远端域名，仅在证书链有变化时上传。更换密钥并重签成功后会立即同步。若部分域名同步失败，下次定时任务会重试这些域名。

在 **同步到云厂商** 中可更换或移除 Dooki 令牌。移除令牌后所有域名暂停同步，重新保存令牌后恢复列表中域名的同步。控制台只显示配置状态，不回显令牌。

令牌以明文保存在 `/root/data/dooki.token`（文件权限 `0600`），同步记录保存在 `/root/data/cert/<code>/dooki.sha256`。请持久化 `/root/data` 并限制对该目录及备份的访问。删除 AutoSSL 证书会移除本地同步记录，Dooki 上的证书仍会保留。

### 下载鉴权

`DOWNLOAD_AUTH_ENABLED` 只配置在 AutoSSL 服务端，目标服务器上的分发脚本不读取这个开关。

| AutoSSL 服务端配置 | 下载要求 |
| --- | --- |
| `DOWNLOAD_AUTH_ENABLED=false` 或未设置 | 无需令牌。 |
| `DOWNLOAD_AUTH_ENABLED=true` | 必须设置 `DOWNLOAD_AUTH_TOKEN`，请求必须携带 `Authorization: Bearer <DOWNLOAD_AUTH_TOKEN>`。缺少或错误的令牌会返回 `401 Unauthorized`。 |

令牌应通过请求头传递，不要追加到下载 URL。

### 使用分发脚本

在每台目标服务器上使用 [scripts/distribute-certificates.sh](scripts/distribute-certificates.sh)：

1. 替换 `urls_and_paths` 中的占位 URL 和目标路径。
2. 保留目标文件名 `fullchain.pem` 和 `privkey.pem`。
3. 根据 AutoSSL 服务端的下载鉴权配置，以 root 身份运行脚本：

| AutoSSL 服务端配置 | 命令 |
| --- | --- |
| 鉴权关闭 | `sudo scripts/distribute-certificates.sh` |
| 鉴权开启 | `sudo env DOWNLOAD_AUTH_TOKEN=your-token scripts/distribute-certificates.sh` |

脚本会原子下载文件，在 OpenSSL 可用时校验内容，修正文件权限，并且只在文件变化且 `nginx -t` 成功后重新加载 Nginx。
