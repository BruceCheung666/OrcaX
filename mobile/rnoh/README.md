# OrcaX · HarmonyOS

开发预览版，面向 HarmonyOS 6.0（API 20）及以上的 ARM64 手机和平板。应用标识为 `pub.cld.orcax`。可与之前的 Orca 安装包共存。两者不共享沙箱、配对凭据和草稿，首次使用 OrcaX 需重新配对。

## 构建

使用 Node.js 24+、npm、仓库指定的 pnpm 以及 DevEco Studio 和 HarmonyOS SDK。当前工程使用 SDK 26 构建，最低兼容 API 20。在配置好 `ohpm`、`hvigorw` 和 `DEVECO_SDK_HOME` 的终端中，从仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
npm ci --prefix mobile/rnoh --ignore-scripts
pnpm -C mobile harmony
```

生成的包位于 `mobile/rnoh/harmony/entry/build/default/outputs/default/`。真机运行时在 DevEco Studio 打开 `mobile/rnoh/harmony`，为 `pub.cld.orcax` 配置本机调试签名后使用 `entry-default-signed.hap`。不要提交证书、签名材料或包含密码的工程配置。

只更新 RN 宿主包可运行 `pnpm -C mobile harmony:bundle`。修改宿主或其引用的共享源码后，先重新生成宿主包，再通过 DevEco 构建。业务页面由已配对的桌面端提供，手机运行时无需 Metro。

## 代码边界

- `index.jsx` 注册 React Native 入口。`app.jsx` 直接复用 iOS 和 Android 的 `MobileHomeScreen`、RPC 连接管理和查询客户端。动态、Bots、智能体、使用情况、自动化五个标签由应用提供，未配对或电脑离线时也能打开首页。
- `bundle.cjs` 用 esbuild 打包共享源码，再由 Harmony Metro 打包入口。`platform/` 在鸿蒙构建中适配导航、安全区、手势、动画、图标和系统服务。React Native for OpenHarmony 0.86.1 使用 RN 0.86.3，依赖和锁文件独立安装。iOS 和 Android 沿用 Expo 和 RN 0.88.2。
- `computers.js` 兼容旧版的 `{name, offer}` 记录。每台电脑的配对信息和设备密钥保存在同一条系统安全资产中。首页和已配对的工作区共享直连。`crypto.js` 和 `framing.js` 适配系统安全随机数、SHA-256 和只允许 v2 的握手策略。
- 新配对时复用 iOS 和 Android 的设备注册流程，优先上报产品名，取不到时使用型号。重连保留原有名称。旧配对需要更新名称时可重新配对。不支持设备注册的电脑仍可使用原配对方式。
- `session.js` 复用配对票据兑换、DirectRpcClient、Web Bundle 兼容性判断、资源下载和 BridgeHost。从首页进入电脑、任务或新建工作区时，检查目标电脑的清单、页面路由及缓存文件的长度和哈希。语言包按共享页面协议按需获取。
- `harmony/entry/src/main` 内的 C++ 和 ArkTS 注册 OrcaShell TurboModule，负责扫码、安全资产存储、文件缓存和 ArkWeb。页面只能使用消息通道，不能直接调用 TurboModule。缓存按内容哈希复用，打开新版本后清理其余文件。ArkWeb 使用 Android 同款 DOM 终端渲染，避免 WebGL 画布空白。
- 设置复用移动端的外观、语言、用量百分比、智能体默认视图和网络诊断。首页与工作区同步主题和语言。工作区页面可保存默认会话视图、新智能体界面、用量显示和聊天文字偏好，其他页面键值仅在当前会话内有效。
- 鸿蒙平板的聊天正文默认与手机一致（17 px，行高 25 px）。双指缩放后，再次进入对话时沿用已保存的字号。
- 可在首页查看多台直连电脑，一次打开一个工作区页面。首页查询结果只在进程内缓存。Relay、共享智能体邀请、离线推送、听写、媒体上传、应用内更新和多版本回退尚未接入。

## 真机验收

1. 未配对时检查首页的五个标签、扫码和粘贴配对码入口。在电脑端开启手机配对，选择手机可访问的直连地址，确认地址后连接。检查首次加载、中文界面和工作区列表。
2. 在测试工作区打开终端，执行 `echo orca-rnoh`。检查回显、中文输入、文件浏览、AI 对话及系统返回。输入和写操作会发往已配对的电脑。
3. 在配对确认页开启「记住这台电脑」，重启应用，检查首页自动重连、智能体状态、任务和工作区入口。默认不持久化新凭据，最多保存八台电脑。长按电脑可编辑、断开或移除。「移除」只删除本机记录，撤销授权请在电脑端操作。
4. 在相同电脑版本下重新连接，核对资源复用。更新桌面端页面后再次连接，确认可以加载新版本。下载时断网或取消连接，不应打开不完整的页面。
5. 在浅色、深色和不同屏幕宽度下检查状态栏、底部手势区和标签位置。切换标签后按系统返回应回到动态，从工作区返回应保留原标签。
6. 在「设置 → 外观」切换语言和用量显示，从首页打开工作区，确认两处使用相同的语言。重启后检查设置仍然生效。
