# 发布 OrcaX（BruceCheung666/OrcaX）

[Release OrcaX](https://github.com/BruceCheung666/OrcaX/actions/workflows/fork-release.yml) 仅在这个仓库收到新的稳定版标签 `vX.Y.Z` 时运行。推送 `main`、预发布标签、移动端标签或删除标签都不会发布桌面版。流程使用 GitHub Actions 自带的 `GITHUB_TOKEN`，只有最后的发布任务可以写入 Release。

## 版本管理

OrcaX 从 `1.0.0` 开始独立编号。桌面端、CLI、内置服务和独立服务端共用版本号，移动客户端各自维护版本号和构建号。

- 修复问题时递增补丁号，例如 `1.0.0` → `1.0.1`。
- 增加向后兼容的功能时递增次版本号，例如 `1.0.1` → `1.1.0`。
- 引入不兼容的变更时递增主版本号，例如 `1.1.0` → `2.0.0`。

根目录 `package.json` 的 `version` 是本地构建的基础版本，也是该提交可发布的最低版本。发布时以 Git 标签为准，构建任务只在临时检出目录写入版本号。合并上游 Orca 变更时，保留 OrcaX 的 `package.json.version`。要让本地构建跟进新版本，修改并提交 `version` 即可，无需打标签。

插件兼容性单独跟踪上游 Orca。设置和“关于”会显示 [`ORCA_PLUGIN_COMPATIBILITY_VERSION`](../src/shared/plugins/compatibility/orca-plugin-sdk.ts)，插件清单的 `engines.orca`、目录的 `minimumOrca`、安装、升级和 CLI 验证都以它为准。只有同步上游插件能力时才调整该值。

## 同步上游 Orca

在干净的 `main` 上执行以下命令。版本号可以带 `v`，也可以跳过中间版本。

```sh
pnpm sync:orca 1.4.315
```

脚本会从 `origin` 快进本地分支，从 `upstream` 读取指定的稳定版标签，并在临时分支上合并。成功后，本地 `main` 保留 OrcaX 的定制和独立版本号，`vendor/orca` 的文件树与上游版本完全相同。默认不会推送，也不会创建 OrcaX 发布标签。

- **遇到冲突时**，留在 `sync/orca-v1.4.315`，用 `git status` 查看冲突，解决后逐项执行 `git add` 或 `git rm`，再运行同一条命令。脚本会继续这次合并。要放弃尚未提交的合并，可执行 `git merge --abort`，然后 `git switch main`。
- **合并完成后**，用 `git diff origin/main main` 查看升级内容，用 `git diff vendor/orca main` 查看保留的定制。重点检查品牌、更新渠道、服务选择、数据迁移、插件和受影响的客户端。若需修正，暂存修正后用 `git commit --amend --no-edit` 更新尚未推送的这笔合并提交，保留两个父提交。
- **确认要推送时**，运行 `pnpm sync:orca 1.4.315 --push`。脚本复用本地结果，执行 `pnpm check:changed`，通过后将两个分支一起推送到 `origin` 并核对提交。检查失败时，本地合并仍保留。若远端已前进，先核对差异，避免强制推送。

如果本机 pnpm 启动器无法切换到仓库指定版本，可用 `npm run sync:orca -- 1.4.315`，显式推送时在末尾加 `--push`。若合并期间依赖清单存在冲突，先解决清单冲突再运行命令。手动同步和首次基线对齐见 [AGENTS.md](../AGENTS.md#manual-sync-and-baseline-reconciliation)。

## 发版

发布流程会将两个 macOS DMG 的 SHA-256 写入 `orcax.rb`，随安装包发布。Homebrew 安装使用独立的 `orcax` 命令，保留原有的 `orca` 命令和配置目录。

先确认 [Actions](https://github.com/BruceCheung666/OrcaX/actions) 里目标提交的检查结果，再检查 [已有版本](https://github.com/BruceCheung666/OrcaX/releases)。版本号必须高于已发布的所有稳定版，且不能低于目标提交的 `package.json`。三个数字都不能带前导零或超过 65535。

以下命令以 `v1.0.0` 为例。最后一行会触发公开发布，请先确认 `origin` 指向自己的仓库，并核对目标提交。

```sh
git remote get-url --push origin
git fetch origin main
git log -1 --oneline origin/main
git tag -a v1.0.0 origin/main -m "OrcaX v1.0.0"
git push origin refs/tags/v1.0.0
```

## 安装与更新

应用标识为 `pub.cld.orcax`，对外使用 `orcax://` 链接。桌面数据目录为 macOS 的 `~/Library/Application Support/orcax`、Windows 的 `%APPDATA%\orcax` 和 Linux 的 `${XDG_CONFIG_HOME:-~/.config}/orcax`。首次启动从空白配置开始。原版 Orca 的安装和数据保持独立，请重新添加项目、登录并配对设备。

应用显示为「OrcaX」。macOS 应用目录和可执行文件分别为 `OrcaX.app` 和 `OrcaX`。Windows 主程序为 `OrcaX.exe`。Linux 系统包的主程序为 `/opt/OrcaX/orcax`。文件路径使用英文，更新和签名脚本按这些名称查找产物。

在 macOS 上运行 `pnpm build:icons` 可从 `src/shared/app-lifecycle/identity/orcax-mark.ts` 和 `resources/icon-source/generate.mjs` 重新生成桌面端、移动端和文档图标。鸿蒙打包时使用 `mobile/assets/icon.png`。

| 平台                         | 下载文件                                                            | 安装方式                                            |
| ---------------------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
| macOS Apple 芯片 / Intel     | `orcax-macos-arm64.dmg` / `orcax-macos-x64.dmg`                     | 临时签名，未经 Apple 公证，手动安装                 |
| Windows x64                  | `orcax-windows-setup.exe`                                           | 未签名，手动安装                                    |
| Linux x64 / ARM64            | AppImage、DEB、RPM                                                  | 沿用客户端现有的 Linux 更新方式                     |
| Ubuntu Server 等无桌面 Linux | `orcax-server-linux-x64.tar.gz` / `orcax-server-linux-arm64.tar.gz` | 按架构选择，使用 `orcax-server-sha256sums.txt` 校验 |

从原版 Orca 切换时，请从[本仓库的发布页](https://github.com/BruceCheung666/OrcaX/releases)手动安装 OrcaX。两款应用各自检查更新。

之后，macOS 和 Windows 客户端检测到清单中的 `vendor.manualInstall` 标记时会提示手动安装，并打开该版本的 GitHub 发布页。原有签名校验保持启用。系统可能提示未验证的开发者，请核对下载来源和校验值。

每个版本附带 `SHA256SUMS.txt`。例如，在 Ubuntu Server 上把该文件和 x64 服务端压缩包下载到同一目录，运行 `sha256sum --check --ignore-missing SHA256SUMS.txt`，确认对应文件显示 `OK`。

Ubuntu Server 解压后使用 `bin/orcax`，默认的 systemd 用户服务为 `orcax-server.service`。详见[使用 Tailscale 安装和配对](../docs/site/content/docs/remote-servers.mdx#install-only-the-server-on-linux)。

## 发布失败

- 构建阶段会验证服务端启动和配对。任一平台缺包、清单指向错误的仓库、版本或校验值不符时，流程会在公开发布前停止。
- 上传阶段先创建草稿。全部文件的大小和 SHA-256 与 GitHub 返回的值一致，且标签仍指向原提交，才会公开发布并设为最新版。
- 如果只是上传中断，可在同一次 Actions 运行中选择 **Re-run failed jobs**，复用仍有效的构建产物。流程只会补传本次运行草稿中缺少的文件。
- 如果标签已移动、草稿来自其他运行或已有文件校验不符，请先检查失败日志和草稿。修复代码后使用新版本号，避免覆盖已有版本。
