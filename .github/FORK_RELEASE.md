# 发布 BruceCheung666/orca

[Release Orca Fork](https://github.com/BruceCheung666/orca/actions/workflows/fork-release.yml) 仅在这个仓库收到新的稳定版标签 `vX.Y.Z` 时运行。推送 `main`、预发布标签、移动端标签或删除标签都不会发布桌面版。流程使用 GitHub Actions 自带的 `GITHUB_TOKEN`，只有最后的发布任务可以写入 Release。

## 版本管理

本仓库的独立版本从 `1.0.0` 开始。桌面端、CLI、内置服务和独立服务端共用版本号，移动客户端各自维护版本号和构建号。

- 修复问题时递增补丁号，例如 `1.0.0` → `1.0.1`。
- 增加向后兼容的功能时递增次版本号，例如 `1.0.1` → `1.1.0`。
- 引入不兼容的变更时递增主版本号，例如 `1.1.0` → `2.0.0`。

根目录 `package.json` 的 `version` 是本地构建的基础版本，也是该提交可发布的最低版本。发布时以 Git 标签为准，构建任务只在临时检出目录写入版本号。要让本地构建跟进新版本，修改并提交 `version` 即可，无需打标签。

## 发版

先确认 [Actions](https://github.com/BruceCheung666/orca/actions) 里目标提交的检查结果，再检查 [已有版本](https://github.com/BruceCheung666/orca/releases)。版本号必须高于已发布的稳定版，且不能低于目标提交的 `package.json`。三个数字都不能带前导零或超过 65535。

以下命令以首版 `v1.0.0` 为例。最后一行会触发公开发布，请先确认 `origin` 指向自己的仓库，并核对目标提交。

```sh
git remote get-url --push origin
git fetch origin main
git log -1 --oneline origin/main
git tag -a v1.0.0 origin/main -m "Orca v1.0.0"
git push origin refs/tags/v1.0.0
```

## 安装与更新

| 平台                         | 下载文件                                                          | 安装方式                                           |
| ---------------------------- | ----------------------------------------------------------------- | -------------------------------------------------- |
| macOS Apple 芯片 / Intel     | `orca-macos-arm64.dmg` / `orca-macos-x64.dmg`                     | 临时签名，未经 Apple 公证，手动安装                |
| Windows x64                  | `orca-windows-setup.exe`                                          | 未签名，手动安装                                   |
| Linux x64 / ARM64            | AppImage、DEB、RPM                                                | 沿用客户端现有的 Linux 更新方式                    |
| Ubuntu Server 等无桌面 Linux | `orca-server-linux-x64.tar.gz` / `orca-server-linux-arm64.tar.gz` | 按架构选择，使用 `orca-server-sha256sums.txt` 校验 |

从 `1.4.311` 等旧版本切换时，请从[本仓库的发布页](https://github.com/BruceCheung666/orca/releases)手动下载安装独立版本。旧客户端会把 `1.0.0` 视为更低的版本，不会提示升级。

之后，macOS 和 Windows 客户端检测到清单中的 `vendor.manualInstall` 标记时会提示手动安装，并打开该版本的 GitHub 发布页。原有签名校验保持启用。系统可能提示未验证的开发者，请核对下载来源和校验值。

每个版本附带 `SHA256SUMS.txt`。例如，在 Ubuntu Server 上把该文件和 x64 服务端压缩包下载到同一目录，运行 `sha256sum --check --ignore-missing SHA256SUMS.txt`，确认对应文件显示 `OK`。

## 发布失败

- 构建阶段会验证服务端启动和配对。任一平台缺包、清单指向错误的仓库、版本或校验值不符时，流程会在公开发布前停止。
- 上传阶段先创建草稿。全部文件的大小和 SHA-256 与 GitHub 返回的值一致，且标签仍指向原提交，才会公开发布并设为最新版。
- 如果只是上传中断，可在同一次 Actions 运行中选择 **Re-run failed jobs**，复用仍有效的构建产物。流程只会补传本次运行草稿中缺少的文件。
- 如果标签已移动、草稿来自其他运行或已有文件校验不符，请先检查失败日志和草稿。修复代码后使用新版本号，避免覆盖已有版本。
