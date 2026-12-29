# OrcaX 自托管 Push

只需复制整个 `push/` 目录（包括隐藏文件和 `patches/`）。服务负责主机认证、设备注册和通知投递。它不依赖 OrcaX 主仓库、登录服务或中继。默认用 SQLite，单实例即可启动。

## 本机试运行

在安装了 Docker 和 Compose v2 的机器上执行：

```sh
cd push
docker compose config --quiet
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/ready
```

`/health` 返回协议版本和运行模式，`/ready` 在数据库可用时返回 `{"ok":true}`。默认的 `local-test` 项目只用于验证启动。两个检查都不会连接 Apple 或 Google，也不能证明通知已送达。用 `docker compose logs --tail=100 push` 查看启动错误。

## 部署到公网

1. 在当前目录创建仅部署用户可读的 `.env`，按需填写下面的变量。修改后执行 `docker compose up -d --wait` 重新创建容器。
2. 在宿主机用反向代理终止 TLS，保留请求路径和 Authorization 头，把请求转发到 `127.0.0.1:8080`。Compose 仅监听回环地址。让代理覆盖外部传入的 `X-Forwarded-For`，写入真实客户端 IP。单层代理保持 `ORCA_PUSH_TRUSTED_PROXY_HOPS=0`。多层代理从右向左跳过真实 IP 之后追加的可信代理地址，最多 8 个。
3. 将客户端的 Push 网关设为同一个公开地址。主机认证会校验该地址，必须使用 HTTPS，不能带路径、末尾斜杠或默认端口。仅本地回环地址可用 HTTP。
4. 用实际设备注册并触发一次通知，分别确认所用平台的收件结果。

```dotenv
ORCA_PUSH_PUBLIC_URL=https://push.example.com
PUSH_PORT=8080
ORCA_PUSH_TRUSTED_PROXY_HOPS=0
```

### Android（FCM）

使用与 Android 构建相同的 Firebase 项目，启用 FCM HTTP v1 并授予服务账号发送消息的权限。把服务账号 JSON 保存到 `secrets/fcm.json`，确保容器内的 `node` 用户能读取文件。Compose 将该目录只读挂载到 `/run/secrets`。在 `.env` 中追加：

```dotenv
ORCA_PUSH_FCM_PROJECT_ID=my-firebase-project
PUSH_FCM_CREDENTIALS_FILE=/run/secrets/fcm.json
```

Compose 会将文件路径传给 Google SDK 的 `GOOGLE_APPLICATION_CREDENTIALS`。只使用 iOS 时可保留默认的 FCM 项目占位值。

### iOS（APNs）

在 `.env` 中同时提供以下三项凭据。用实际的十位 Key ID、Team ID 和完整的 .p8 私钥替换示例，单引号内保留真实换行。Topic 必须匹配应用的 Bundle ID，默认值为 `pub.cld.orcax`。

```dotenv
ORCA_PUSH_APNS_KEY_ID=ABCDE12345
ORCA_PUSH_APPLE_TEAM_ID=TEAM123456
ORCA_PUSH_APNS_TOPIC=pub.cld.orcax
ORCA_PUSH_APNS_KEY='-----BEGIN PRIVATE KEY-----
替换为私钥内容
-----END PRIVATE KEY-----'
```

不要提交或共享 `.env`、凭据和数据库。拥有 Docker 管理权限的人可以读取容器环境。排查配置时使用 `docker compose config --quiet`，避免在日志中输出展开后的密钥。

## 数据与升级

- 命名卷 `push-data` 保存 `/data/orca-push.sqlite` 及其日志。不要让多个实例共享该文件。升级前运行 `docker compose stop push` 并备份整个数据卷，再用新版目录执行 `docker compose up -d --build --wait`。保持 Compose 项目名一致，以便复用原卷。
- 如有独立 PostgreSQL，在 `.env` 设置 `ORCA_PUSH_DATABASE_URL`，例如 `postgresql://push:password@db.example.com:5432/push?sslmode=verify-full`。数据库需预先创建，账号需有建表、建索引及读写权限。服务启动时自动执行建表语句。连接池上限 `ORCA_PUSH_DATABASE_POOL_MAX` 默认为 10，可设为 1–100。切换后不会自动迁移 SQLite 数据。
- `docker compose down` 保留命名卷。加上 `-v` 会删除卷和其中的注册信息、会话及待发通知。

## 本地开发

使用 `.node-version` 指定的 Node.js 和 `package.json` 指定的 pnpm，在本目录执行 `pnpm install --frozen-lockfile`、`pnpm build`。直接运行 `pnpm start` 需要自行导出 `ORCA_PUSH_PUBLIC_URL` 及 `ORCA_PUSH_FCM_PROJECT_ID` 等环境变量。默认端口为 8080，数据目录为 `./data/push`，可用 `PORT` 和 `ORCA_PUSH_DATA_DIR` 修改。直接运行时请自行限制端口访问。
