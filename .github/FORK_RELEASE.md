# 发布 OrcaX（BruceCheung666/OrcaX）

[Release OrcaX](https://github.com/BruceCheung666/OrcaX/actions/workflows/fork-release.yml) 仅在这个仓库收到新的稳定版标签 `vX.Y.Z` 时运行。推送 `main`、预发布标签、移动端标签或删除标签都不会发布桌面版。流程使用 GitHub Actions 自带的 `GITHUB_TOKEN`，只有最后的发布任务可以写入 Release。

## 版本管理

OrcaX 从 `1.0.0` 开始独立编号。桌面端、CLI、内置服务和独立服务端共用版本号，移动客户端各自维护版本号和构建号。

- 修复问题时递增补丁号，例如 `1.0.0` → `1.0.1`。
- 增加向后兼容的功能时递增次版本号，例如 `1.0.1` → `1.1.0`。
- 引入不兼容的变更时递增主版本号，例如 `1.1.0` → `2.0.0`。

根目录 `package.json` 的 `version` 是本地构建的基础版本，也是该提交可发布的最低版本。发布时以 Git 标签为准，构建任务只在临时检出目录写入版本号。重放 OrcaX 扩展时，保留 OrcaX 的 `package.json.version`。要让本地构建跟进新版本，修改并提交 `version` 即可，无需打标签。

插件兼容性单独跟踪上游 Orca。设置和“关于”会显示 [`ORCA_PLUGIN_COMPATIBILITY_VERSION`](../src/shared/plugins/compatibility/orca-plugin-sdk.ts)，插件清单的 `engines.orca`、目录的 `minimumOrca`、安装、升级和 CLI 验证都以它为准。验证插件 API、清单和运行时兼容性后再调整该值。

## 同步上游 Orca

OrcaX 在 Orca 上增加功能。每次同步先把开发线 `main` 上的扩展 rebase 到 `upstream/main`。发布某个上游版本时，从官方稳定标签解引用得到的真实提交创建独立的 `release/orca-vX.Y.Z`，按顺序用 `cherry-pick -x` 只重放扩展。上游有时会从发布分支打标签，版本线可以包含 `upstream/main` 没有的回退或修补。不能用开发线的最终目录覆盖它。

| 引用                        | 用途                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `origin`                    | OrcaX 仓库 `BruceCheung666/OrcaX`。只有用户明确要求时才推送                             |
| `upstream/main`             | 只读的 `stablyai/orca` 开发线。上游贡献从这里新建 `upstream/fix-<slug>`                 |
| `main`                      | OrcaX 的线性扩展提交。开发分支从这里建立，以保持线性历史的方式合入。同步会改写提交 ID   |
| `refs/upstream/orca/vX.Y.Z` | 官方标签对象的本地独立引用。用 `^{commit}` 解引用，保留标签核对依据                     |
| `release/orca-vX.Y.Z`       | 该版本的 OrcaX 维护分支。后续修复先在开发线完成，再单独移植需要的扩展。保留已发布的历史 |
| `vendor/orca`               | 历史快照，只读留档。停止导入、合并和推送快照                                            |

### 首次切换记录

[此次重建记录](./ORCA_REBUILD_1.4.326.md)保留了两条线的基线、原提交去向和补充修复。首次本地切换后，`main` 接替开发候选分支 `rebuild/upstream-main`，`release/orca-v1.4.326` 继续独立维护。以下迁移步骤只适用于旧快照历史的首次切换。日常同步直接使用下一节的流程。

迁移时记录并备份原 `main`、`origin/main` 和两个候选提交的完整 ID。确认远端仍与审查前一致，并检查其他工作树、未提交内容和并发开发。若有新工作，先核对去向，再重新审查。获准切换后，在原 `main` 工作树安全地分离 HEAD，使用 `git update-ref refs/heads/main "$reviewed" "$before"` 做带旧值校验的更新，再切回 `main`。切换前后都使用 `git switch --no-overwrite-ignore` 保护被忽略的本地文件。第一次迁移的两个候选分支由人工重建，没有自动同步的发布记录。另获推送授权后，先检查推送地址、实际远端旧值和稳定分支尚未创建，再按下文的发布约束操作。保留旧历史供查阅。

### 日常操作

开始前确认工作区干净，`origin/main` 没有未纳入的提交。远端不存在时，脚本会添加只读来源 `upstream`。手动添加可用 `git remote add --no-tags -t main upstream https://github.com/stablyai/orca.git`。更新引用时用 `git fetch --no-tags`，避免把 Orca 的同名标签导入本仓库。

```sh
git switch main
git status --short --branch
git remote -v
git fetch --no-tags origin main
```

- 仅更新开发线时执行 `pnpm sync:orca main`。
- 建立新稳定线时执行 `pnpm sync:orca 1.4.327`，版本号换成目标稳定版，也可带前缀 `v`。一条命令会先同步开发线。已有的版本分支不会被覆盖。
- pnpm 启动器不可用时可用 `npm run sync:orca -- 1.4.327`。脚本需要支持 `git rebase --empty=stop` 的 Git 版本。

[同步脚本](../config/scripts/release/fork/sync-orca.mjs)核对远端地址、标签对象、包名与版本，要求分叉点唯一、提交线性，且第一个扩展提交把 `package.json.name` 从 `orca` 改为 `orcax`。同步前创建 `refs/orcax/backups/main/<旧提交>`。在分离的 HEAD 上执行 rebase，禁用自动更新其他分支、自动折叠提交和复用冲突解决结果。版本同步会先备份重放后的开发线，再从真实标签提交重放扩展。只有两段都完成校验后，才用 Git 引用事务同时更新本地 `main` 和新版本线，并返回 `main`。全程保留具体的基线 ID，即使操作期间上游有新提交也不会换基线。

### 处理冲突与中断

1. 用 `git status` 确认阶段。`git rev-parse --git-path orcax-sync.json` 给出本次工作树的进度文件路径。需要查阅说明时用 `git show main:.github/FORK_RELEASE.md`，重放中途可能还没有同步脚本。
2. 查看 `git diff --name-only --diff-filter=U`、`git diff`、`git show REBASE_HEAD` 或 `git show CHERRY_PICK_HEAD`。核对上游对应提交、变更动机、调用方和测试。遇到移动或改名，沿新路径找实现。上游删掉的入口、行为和过时依赖一起移除。上游替换的流程直接扩展新实现。保留迁移、权限、错误处理、竞态保护和平台差异，特别注意无冲突的自动合并。
3. 只有已明确的产品差异可以偏离上游。不确定时暂停该项，向用户说明两个行为、影响和建议，取得明确决定并记录。禁止用整文件还原、全选某一侧、`-s ours` 或无说明的 `--skip` 解决冲突。若某项已被上游完整吸收，先核对原提交的所有用途，获确认后独立整理扩展历史、更新映射并重新同步。脚本会拦截数量、顺序或来源异常。
4. 只暂存审过的路径。删除用 `git rm -- <路径>`，保留用 `git add -- <路径>`。检查 `git diff --cached --check` 和 `git diff --cached`。按当前阶段执行 `git -c rerere.enabled=false -c commit.cleanup=strip rebase --continue` 或 `git -c rerere.enabled=false -c commit.cleanup=strip cherry-pick --continue`，保留双语标题、`OrcaX-Source` 和稳定线的 `(cherry picked from commit …)`。每次暂停都重新审查。
5. Git 操作完成后留在当前分离的 HEAD，再运行原命令。脚本沿用固定的提交，核对身份、应用版本、命令入口、更新目标、扩展来源和推送服务源文件。若推送服务存在差异，先看上游 `cloud` 的改动，按需运行 `node config/scripts/release/fork/sync-push-sources.mjs --write`，逐项检查生成物及自托管差异。仍在分离的候选提交上时，可只暂存审过的改动并用 `git commit --amend --no-edit` 保留来源，再运行原命令。已更新的分支或已发布的版本需单独处理。
6. 若要放弃未完成的候选结果，在有相应 Git 操作时先执行 `git rebase --abort` 或 `git cherry-pick --abort`。确认没有需保留的手动修改，执行 `git switch --no-overwrite-ignore main`，再执行 `pnpm sync:orca 1.4.327 --abort`（或原目标 `main`）。如果本地分支事务已完成但切回失败，检查本地文件和其他工作树，清除阻碍后重跑原命令完成收尾。不要手改进度文件或丢弃他人的工作。

### 每次同步的审查清单

脚本打印两类 JSON 报告的路径，分别为 `orcax-review-development-<提交>.json` 和 `orcax-review-release-<提交>.json`。可用 `git rev-parse --git-path <文件名>` 定位。报告中 `oldBase..oldTip` 表示待移植的扩展，`base..tip` 表示候选结果。稳定线的前一组是刚重放完的开发线。

- [ ] 核对每一段的基线、第一笔扩展的父提交及最后一笔提交。用 `git log --reverse --format='%h %s%n%b' <base>..<tip>` 审查来源，确认没有夹带旧快照、合并提交或仅属于另一条上游线的修复。
- [ ] 对照 `git diff --find-renames <oldBase> <base>`、`git diff <base> <tip>` 和 `git range-diff <oldBase>..<oldTip> <base>..<tip>`。逐项检查 `overlap`。重点查看 `unchanged` 中上游改过但最终与原扩展完全相同的文件。检查同一文件内删除的交互、调用、数据字段和保护逻辑，路径比对看不到这些变化。
- [ ] `restored` 是旧基线存在、新基线移除或移动、扩展又加回的路径。默认应移除误恢复的内容，修正候选后重新审查。仅在用户逐项确认确有必要保留后，才在原命令后附加 `--confirm-restored=<报告中的完整 tip>`。每次改动后重新核对。
- [ ] 验证当前仓库的切换、移除和过期请求。源码管理与 Checks 使用同一仓库。没有“所有仓库”、跨仓库提交、推送、同步或建 PR。普通项目保护主仓库与最后一个成员。独立和已托管项目可为空。核对本地、远程、纯文件夹、移动端及旧主机回退。
- [ ] 验证品牌、安装隔离、独立版本和更新目标，保留直连、可选自托管推送和本地诊断。保留上游托管服务实现，检查入口、后台任务、RPC、凭据和网络请求是否按 [OrcaX 服务配置](../src/shared/app-lifecycle/identity/orcax-service-policy.ts) 隔离。
- [ ] 核对数据库、守护进程协议、升级与回退、插件清单及生成文件。针对改动分别进行类型检查、定向测试和必要的后台验证。遵循 [仓库检查规则](../AGENTS.md)。确认上线限制并记录用户决策。参见 [v1.4.326 审查记录](./ORCA_REBUILD_1.4.326.md)。

### 发布已审查的分支

本地同步与推送分开。用户明确授权后，在同一工作树的 `main` 执行 `pnpm sync:orca 1.4.327 --push` 或 `pnpm sync:orca main --push`，目标必须与本地准备记录一致。脚本检查本地提交、远端地址、同步前的 `origin/main` 以及版本标签是否仍指向审过的对象，拒绝覆盖现有版本分支。推送前脚本只运行一次 `pnpm check:changed`，无需另行执行。用带明确旧值的 `--force-with-lease` 更新 `main`，版本分支通过同一原子推送创建，全程禁用自动推送标签。不要使用裸 `--force`。

首次人工切换没有同步脚本的记录。仅在得到该次推送授权后，核对 `git ls-remote --refs origin refs/heads/main refs/heads/release/orca-v1.4.326` 仅返回审过的原 `main`，留存其完整 ID 为 `before`，并将审过的开发、稳定提交分别记为 `reviewed`、`stable`。确认这两个提交仍是本地对应分支的尖端，按同一规则执行。

```sh
test "$(git rev-parse refs/heads/main)" = "${reviewed:?}" &&
test "$(git rev-parse refs/heads/release/orca-v1.4.326)" = "${stable:?}" &&
test -n "${before:?}" &&
ORCA_BACKGROUND_LAUNCH=1 pnpm check:changed &&
git push --atomic --no-follow-tags \
  "--force-with-lease=refs/heads/main:$before" \
  --force-with-lease=refs/heads/release/orca-v1.4.326: \
  origin "$reviewed:refs/heads/main" "$stable:refs/heads/release/orca-v1.4.326"
```

推送后用 `git ls-remote --refs origin` 核对两条目标分支。远端有新工作、标签移动、租约失败、受保护分支拒绝改写或网络结果不明时先检查实际状态。需要恢复时从备份引用建立独立检查分支，保留现有提交，重新审查后再决定如何切换。切换其他开发者的工作树前，各自保存本地改动和旧分支，在新主线上只重放未合入的开发提交。`vendor/orca`、`refs/upstream/orca/*` 和备份引用始终留在原位。发布 Git 分支不会发布安装包。

## 发版

发布流程会将两个 macOS DMG 的 SHA-256 写入 `orcax.rb`，随安装包发布。Homebrew 安装使用独立的 `orcax` 命令，保留原有的 `orca` 命令和配置目录。

先确认 [Actions](https://github.com/BruceCheung666/OrcaX/actions) 里目标提交的检查结果，再检查 [已有版本](https://github.com/BruceCheung666/OrcaX/releases)。版本号必须高于已发布的所有稳定版，且不能低于目标提交的 `package.json`。三个数字都不能带前导零或超过 65535。

发布安装包另需明确授权。以下示例选取 `release/orca-v1.4.326` 的已审查提交。先设置 `ORCAX_NEW_TAG` 为核准的全新 OrcaX 稳定版标签，设置 `ORCAX_REVIEWED_COMMIT` 为该版本分支批准发布的完整提交 ID。不要直接复用上游版本号或移动已有标签。

```sh
git remote get-url --push origin
git fetch --no-tags origin refs/heads/release/orca-v1.4.326:refs/remotes/origin/release/orca-v1.4.326
git log -1 --oneline origin/release/orca-v1.4.326
```

确认发布地址、提交、标签和远端检查结果后执行。最后一行会触发公开发布。

```sh
test "$(git rev-parse refs/remotes/origin/release/orca-v1.4.326)" = "${ORCAX_REVIEWED_COMMIT:?}" &&
git tag -a "${ORCAX_NEW_TAG:?}" "$ORCAX_REVIEWED_COMMIT" -m "OrcaX $ORCAX_NEW_TAG" &&
ORCA_BACKGROUND_LAUNCH=1 pnpm check:changed &&
git push --no-follow-tags origin "refs/tags/$ORCAX_NEW_TAG:refs/tags/$ORCAX_NEW_TAG"
```

## 安装与更新

应用标识为 `pub.cld.orcax`，对外使用 `orcax://` 链接。桌面数据目录为 macOS 的 `~/Library/Application Support/orcax`、Windows 的 `%APPDATA%\orcax` 和 Linux 的 `${XDG_CONFIG_HOME:-~/.config}/orcax`。首次启动从空白配置开始。原版 Orca 的安装和数据保持独立，请重新添加项目、配置所需的第三方账户并通过局域网或 Tailscale 配对设备。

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
