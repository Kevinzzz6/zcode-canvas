# 设计约束

这份文档记录 Canvas 往后一直生效的规则：什么必须保证、什么只是尽力而为、依赖了 ZCode 的哪些内部实现、哪些问题要修、哪些不修。调研过程和实测结论见 [analysis.md](analysis.md)，那份是历史记录；两者冲突时以本文为准。

写代码、做评审、提 issue 之前先读一遍。

## 1. 安全底线

> Canvas 的任何功能出问题时，最坏结果只能是“这个功能没生效”。它绝不能让 ZCode 启动失败或功能受损，也绝不能阻碍官方更新。

这是最高优先级，代码评审和测试都以它为准。具体来说：

- 运行时的每个入口都要包在 `try/catch` 里，出错只写 `runtime.log`，不抛给 ZCode。
- 运行时加载失败时，引导脚本照常启动 ZCode；`ZCODE_CANVAS_DISABLE=1` 总能完全绕开 Canvas。
- 更新期间，任何 Canvas 进程都不能从 ZCode 安装目录里运行，也不能占用安装目录里的文件（官方安装器会结束这类进程并整体替换目录内容）。
- 拿不准的时候宁可不做：`app.asar` 和预期不一致就拒绝改写，读不懂的新版 IPC 消息就忽略。

## 2. 各部分的稳定程度

| 部分 | 等级 | 承诺 |
|---|---|---|
| asar 补丁与还原、CSS 白名单、主题格式、配置读写、保存为主题 | 稳定 | 还原与官方文件逐字节一致；macOS 上 `restore` 之后整个 ZCode.app 与官方安装逐字节一致，官方签名在内（旧版 Canvas 重签时没有留底的安装除外，那种要重装一次 ZCode）；theme.json format 1 只做向后兼容的新增；CSS 值只接受白名单语法；保存出的主题自包含，且与保存前外观一致 |
| 菜单、托盘、快捷键、外观中心入口 | 尽力而为 | ZCode 改版后允许暂时失效，但不能影响 ZCode 本身 |
| 主题里的装饰（`decor`：底纹、水印、品牌标、按钮材质与动效、选区与光标）、暗色档位（`darkTiers`）、进度条启动板（`startup.animation: "rail"`） | 尽力而为（格式稳定） | 字段属于 theme.json format 1，只做兼容新增，值按白名单校验，非法项忽略并记日志；ZCode 改版后允许某项装饰不再显示或位置不对，但只影响这一项，不影响配色、壁纸，更不影响 ZCode 本身 |
| 桌宠的状态感知与测速 | 尽力而为 | 读不懂日志时只会待机，读不了用量表时不显示速度，不报错、不影响 ZCode；默认关闭 |

改动稳定部分时，必须保持上表里的承诺，并补测试锁定。尽力而为部分的改动，只要求不越过安全底线。

## 3. 依赖 ZCode 内部实现的地方

这些都不是官方接口，ZCode 任何一次发版都可能改掉。ZCode 发新版时按这张表逐条核对；以后加契约测试时，检查范围就是这张表。基线版本为 ZCode 3.14.3（`zai-org/ZCode` @ `29628c9`）。

| 依赖 | ZCode 源码位置 | Canvas 使用位置 | 失效时的表现 |
|---|---|---|---|
| `--color-*` 设计 token，`.dark` / `.theme-zai-*` 主题 class | `packages/ui/src/styles.css` | `src/shared/css.ts` | 配色或透明度部分失效 |
| 分区玻璃的区域划分：侧栏没有自己的背景，透出的是窗口外框；主区域是外框上的 `bg-background`；输入框聚焦时换成 `input-focused` | `WorkspaceShellLayout.tsx`、`prompt-editor/ChatPromptEditor.tsx` | `src/shared/css.ts` 的 `SURFACES`、`src/shared/glass.ts` | 某个区域的透明度调了没反应，或跟着别的区域变 |
| Tailwind 背景工具类 `.bg-background`、`.bg-panel`、`.bg-card`、`.bg-input`（毛玻璃模糊挂在它们上面） | ZCode 组件的 className | `src/shared/glass.ts` 的 `BLURRED_SURFACES`，供 `src/shared/css.ts` 的模糊和 `regionHighlightCss` 的区域高亮共用 | 对应区域的模糊失效，透明度不受影响；调这个区域时高亮不显示 |
| 窗口外框 `[data-desktop-window-frame]` | `packages/ui/src/DesktopWindowFrame.tsx` | `src/shared/css.ts`、`src/shared/glass.ts` 的 `regionHighlightCss` | 毛玻璃失效；调侧栏时高亮不显示 |
| 打开设置时工作区不卸载，只盖在设置页下面并设为 `opacity-0`，外层带 `data-root-workspace-surface="inert"`；侧栏里打开的插件页面（MCP App 的 `<webview>`）被移进 `body` 下的 `[data-sandbox-page-parking]`，不在 `#root` 和工作区里（3.15 起） | 3.15.1 构建产物，未对照源码：`RootWorkspaceContent`，插件页面挂载处（`data-testid="plugin-ui-webview"`） | `src/shared/css.ts` 的 `COVERED_WORKSPACE`、`PLUGIN_PAGE_LAYER` | 毛玻璃下打开设置，侧栏里的插件页面透过设置页显示出来 |
| 启动画面 `#loading`、`.startup-logo-shell`、`body.zcode-startup-ready` | `packages/desktop/src/renderer/index.html` | `src/shared/css.ts` | 启动画面定制失效 |
| 启动画面的退场时机：React 首次渲染完成、且收到 `.startup-logo-shell` 的 `animationend` 后才移除；这段脚本构建后并入主程序包，包开始执行后才开始监听，等不到就 1 秒兜底；减少动画模式下不等动画，由官方样式让 logo 静止 | `packages/desktop/src/renderer/index.html` 的内联脚本与样式 | `src/shared/css.ts` 的启动动画 | 启动画面多停留最多 1 秒，或动画没播完就被撤下 |
| 主窗口页面路径 `out/renderer/index.html`，其他窗口带 `windowKind` 参数 | `packages/desktop/src/main` 中创建窗口的代码 | `src/runtime/preload.ts`、`src/runtime/main.ts` 的 `senderIsMainWindow` | 样式不注入，或注入到错误的窗口 |
| 主渲染页允许 preload 向文档根节点追加自有 Shadow DOM；入口默认位于右侧、底部上方约 220px 的几何假设 | 主渲染页与窗口布局（不查询状态栏、编辑器或通知容器） | `src/runtime/overlay.ts` | 浮层可能无法显示，或入口与宿主内容重叠；可拖动、隐藏、重置，快捷键/托盘仍可唤起 |
| 装饰挂靠的页面结构（4.2.0 构建产物，未对照源码）：对话区 `section[data-workspace-conversation-frame]`，以及它里面（隔着 ZCode 自己的一层 `div` 包装）的对话视图 `main.relative`；侧栏 `[data-workspace-sidebar-panel]`；新任务页 `[data-testid="chat-empty"]` 与其中的 `[data-v4-draft-greeting]`；会话行 `[data-task-item-key]`；提问 / 批准卡片 `[data-elicitation-dialog-card]`；实心主按钮 `button.bg-brand` | `WorkspaceShellLayout` 一带的构建产物 | `src/shared/css.ts` 的 `FRAME`、`PANE`、`SIDEBAR`、`GREETING`、`ROW`、`ASK_CARD`、`PRIMARY` | 对应的装饰画不出来；水印只靠 `:has([data-testid="chat-empty"])` 在新任务页收起，这个选择器失效时水印会出现在新任务页上。其余装饰和全部配色不受影响 |
| 装饰里只靠类名和属性认出来的元素（4.2.0 构建产物）：已更改文件卡片是 `.rounded-xl.border.border-border.bg-card.shadow-none:has(> div > button[aria-label])`（没有 testid）；输入框 `[data-composer-layout]`（ZCode 写死 32px 圆角）、用户消息气泡 `[data-v4-user-input-bubble]`（24px）、分享卡片 `.highspeed-share-dialog__card` / `.highspeed-sidebar-share-card`；新任务页 ZCode 自己的标志是 `[data-testid="chat-empty"]` 下带 `aria-hidden` 且含 svg 或 `[data-v4-draft-logo]` 的那个 div | `ConversationFileSummaryPanel`、新任务空状态 `Run` 组件、`styles.css` 的构建产物 | `src/shared/css.ts` 的 `FILES_CARD`、`ROUND_CONTROL`、`ROUND_CARD`、`ZCODE_LOGO` | 彩条画不到卡片上，或画到别的同形卡片上；输入框回到 ZCode 自己的大圆角；新任务页同时出现 ZCode 标志和主题品牌标。其余外观不受影响 |
| 进度条启动板由主进程通过首次握手和当前窗口的显式预览响应传递参数。preload 可能早于 `<html>` 执行，等根节点出现就挂载并停止观察 | 无（只用文档根节点、自有 Shadow DOM 和 `prefers-reduced-motion`） | `src/runtime/startup-rail.ts`，由 `src/runtime/preload.ts` 调用 | 启动板不出现或提前消失；它不拦截点击、到时间必被撤下，页面加载后不再留下任何东西 |
| `mask-image` 引用的图片：Chromium 不为 `file://` 页面绘制 `url(file://…)` 形式的遮罩，只认 data URL | Chromium 的行为 | `src/shared/css.ts` 的 `cssMaskUrl`（1 MiB 以内的图片内联为 data URL） | 遮罩读不出来时退回文件地址，该遮罩不显示（渐变遮罩、背景图不受影响） |
| 应用菜单整体重建时调用 `Menu.setApplicationMenu` | `desktopApplicationMenu.ts` 的 `rebuildApplicationMenu` | `src/runtime/main.ts` 的 `wrapApplicationMenu` | 菜单入口消失 |
| 托盘菜单整体重建时调用 `Tray.setContextMenu` | `desktopTray.ts` 的 `rebuildContextMenu` | `src/runtime/main.ts` 的 `wrapTrayMenu` | Windows 托盘入口消失 |
| 快捷键录制状态的 IPC 通道 `zcode:set-shortcut-recording-active` | `packages/shared/src/channels.ts` 的 `SetShortcutRecordingActive` | `src/shared/protocol.ts`、`src/runtime/main.ts` 的 `observeZCodeIpc` | 录制快捷键期间 Canvas 快捷键不再让位 |
| 卡片通知的 IPC 通道 `zcode:show-task-notification`：渲染层弹出提问或审批卡片时发送（ZCode 设置里的“通知”关闭时不发；只发当前打开的会话；切换到会话时已存在的卡片不发），载荷 `{ taskId: 会话 id, status: "permission_request" \| "elicitation_request", requestId: 卡片 id }` | `packages/shared/src/channels.ts` 的 `ShowTaskNotification`、`validation.ts` 的 `taskNotificationPayloadSchema`、`ui/src/hooks/useTaskNotifications.ts` | `src/runtime/main.ts` 的 `observeZCodeIpc`、`src/shared/pet-state.ts` 的 `parsePromptNotification` | 桌宠不再显示“等你回应” |
| Electron 的 `EnableEmbeddedAsarIntegrityValidation` fuse 必须为关闭。补丁方案还依赖 `RunAsNode` 开启 | Windows 和 Linux 的 ZCode 可执行文件。macOS 的 `Electron Framework`，包括通用二进制的每个架构切片 | `src/installer/integrity.ts` 的 `assertAsarIntegrityDisabled`，由 `src/installer/zcode.ts` 的 `applyPatch` 和 Windows 延后替换流程 `runPendingSwap` 调用 | 完整性校验启用或 fuse 状态无法确认时，Canvas 拒绝改写 `app.asar`（见第 5 节） |
| 事件日志的位置和文件名：`ZCODE_LOG_DIR`，否则 `~/.zcode/cli/log/zcode-<本地日期>.jsonl`，每行一个 JSON，只追加 | `apps/zcode-cli/packages/adapters/src/logging/index.ts`、`retention.ts` 的 `formatLocalLogDate` | `src/runtime/pet-log.ts` | 桌宠一直待机 |
| ZCode 用 `BrowserWindow` 列表挑窗口（`isLastWindow`、OAuth 深链与更新弹窗里 `getAllWindows()[0]` 的兜底、`browser-window-created`），并靠 `window-all-closed` 在 macOS/Linux 上退出；任何还开着的 `BaseWindow` 都会让 `window-all-closed` 不触发 | `packages/desktop/src/main/index.ts`、`desktopOAuthDeepLink.ts`、`autoUpdater.ts`、`forceUpdatePrompt.ts` | `src/runtime/pet-desktop.ts`（桌面桌宠用 `BaseWindow`，这些逻辑都看不到它）、`src/runtime/main.ts` 的 `track`/`syncDesktopPet`（主窗口页面清零时同步销毁桌宠） | ZCode 改成按 `BaseWindow` 挑窗口时，可能选中桌宠；销毁时机失效时，ZCode 关完窗口不退出（只能在任务管理器结束），这是桌面模式最需要回归的一条 |
| ZCode 的 ARMS 采集脚本经全局 `web-contents-created` 注入所有页面（含 Canvas 自建的桌宠页面），回传依赖默认会话里的 `arms-rum-preload.cjs` | ZCode 主进程的遥测初始化 | `src/runtime/pet-desktop.ts` 的独立会话分区 `zcode-canvas-pet` | 桌宠页面里仍会出现 `ArmsRumBrowser`、`RumSDK`，但独立分区里没有回传通道，控制台打出 `ArmsEventBridge is not available, events dropped`，数据被丢弃；若 ZCode 改成别的回传方式，桌宠页面可能被当成 ZCode 页面上报 |
| 日志事件及字段：`turn.started` / `turn.completed` / `turn.failed`（手动停止时 `status` 为 `cancelled`），`model.request.started`，`tool.call.started` / `completed` / `failed` 的 `toolCallId`，`tool.permission.resolved` 的 `context.requestId`（与卡片 id 相同，回答、批准、拒绝都会写），`context.querySource`（`main_turn` / `subagent`），子代理会话 id `sess_subagent_<agentId>` 及父会话的 `subagent.*` 事件 | ZCode core runtime、`core/tool/executor/call-runner.ts`、`permission-flow.ts`、subagent 模块的日志调用 | `src/shared/pet-state.ts` 的 `parseLogLine` | 对应的状态不再出现，或桌宠停在某个状态直到超时兜底（回合 10 分钟，卡片 4 小时） |
| 测速用的日志事件及字段（3.18.2 @ `fec9759` 核对）：上面几个回合事件的 `turnId`；`model.request.completed` 的 `context.querySource`，core.runtime 那条写在该请求的用量行落库之后；`ttft.model.first_content` 的 `context.at`（首个 token 的时刻，文本、推理、工具调用都算）和 `context.querySource`。日志里的 token 数一律是 `"[Redacted]"`，所以数量只能从用量表读 | `core/src/runtime/methods/turn-model-step.ts`（`recordMainTurnModelUsage` 之后写日志），adapters 模型层的 ttft 诊断日志 | `src/shared/pet-tps.ts` 的 `parseTpsLine` | 进行中的速度停在“热身”或不更新，回合结束才出数；只调工具、没有首 token 时刻的请求不计入 |
| 用量表 `model_usage`：`~/.zcode/cli/db/db.sqlite`（或环境变量 `ZCODE_SESSION_DB_PATH` / `ZCODE_SESSION_DB`），WAL 模式；每次模型请求在结束时写一行，流式输出期间不写；读 `session_id`、`turn_id`、`query_source`、`started_at`、`first_token_at`（只认文本和推理 token，只调工具的请求为空）、`completed_at`、`output_tokens`（含推理 token） | `apps/zcode-cli/packages/adapters/src/storage/session-store/`（`paths.ts`、`migrations.ts`、`repositories/usage.ts`），`core/src/runtime/methods/usage-observability.ts` | `src/runtime/pet-usage.ts`，`src/shared/pet-tps.ts` 的 `pace` | 气泡里不显示速度（`runtime.log` 记一次），其他照常；查询计划变差时每次读取变慢（只在请求结束时读，读的是索引覆盖的少数行） |
| 每个窗口打开的是哪个对话：渲染层在活动标签页的当前任务变化时经 `zcode:sync-active-task-session` 发给主进程，载荷是会话 id 字符串，或 `null` / 空串表示没有；主进程按发送方窗口记下。监听在 `registerCuaPipActiveSessionIpc` 里无条件注册。3.18.2 起有，更早的版本未核对 | `packages/shared/src/channels.ts` 的 `SyncActiveTaskSession`、`ui/src/root/useRootPlatformEffects.ts`、`desktop/src/main/desktopCuaPipIpc.ts` | `src/runtime/main.ts` 的 `noteViewing`、`petPages` | 收不到时退回“只有一个在跑才显示它”，几个同时跑只显示“在忙 · N”；载荷形状变了时按“没有打开对话”处理，只计数 |
| ZCode 的 Electron 自带可用的 `node:sqlite`（ZCode 自己的存储也用它），经 `process.getBuiltinModule` 按需加载 | ZCode 打包的 Electron / Node 版本 | `src/runtime/pet-usage.ts` | 没有时不显示速度，`runtime.log` 记一次；运行时其余部分不受影响（不在加载时 `require`） |
| macOS 上 ZCode 的 Computer Use 只服务官方签名的 ZCode：辅助程序（`dev.zcode.cua-helper`）启动时校验 `--launcher-pid` 指向的主进程，之后每个连入的进程连同它的父进程也都要过校验。要求是 `identifier` 为 `dev.zcode.app`（或 `dev.zcode.app.preview`）且叶子证书的 `subject.OU` 是 ZCode 的 Team ID，由原生 `verifyProcessCodeSignature` 调 `SecCodeCheckValidity` 完成（按 pid 的动态校验，不比对资源封印）。生产版没有旁路开关 | `zcode-cua` broker 的 `helperMain`、`verifyPeer`，原生模块 `ax_native.node`（3.18.2 的构建 10443、10627 都核对过） | `src/installer/signature.ts`、`src/cli/index.ts` 的 `computerUseHint` | 打补丁期间（ad-hoc 签名）Computer Use 用不了：辅助程序拒绝启动或拒绝连接，Canvas 的影响只是提示文案过时，其他功能照常 |
| ad-hoc 重签名（`codesign --force --deep --sign -`）在 ZCode.app 里改写哪些文件：主程序、`Contents/Frameworks` 下各 framework 的二进制、各 helper app 的可执行文件、crashpad handler，以及外层封印，共 12 个、196 MB | ZCode 的打包配置（electron-builder） | `src/installer/signature.ts` 的 `signedBundleFiles`：取“Resources 之外的 Mach-O 文件和封印文件”这个超集，3.18.2 上是 21 个、224 MB | 规则漏掉被改写的文件时，放回官方签名后的 `codesign --verify` 不过，ZCode 被重新签回 ad-hoc，`restore` 报告失败；多取的文件只多占备份空间 |

新增任何对 ZCode 内部实现的依赖，都要先在这张表里加一行。

### 外观浮层的边界

- 只在现有 URL / `windowKind` 判定通过的顶层主渲染页挂载。样式与控件封装在自有 Shadow DOM 中，不观察宿主通知、编辑器或状态栏的 DOM，不修改官方 renderer 代码。
- 外观中心只在主窗口页内显示，不创建独立窗口。入口、托盘、应用菜单、快捷键和 `zcode-canvas open` 都打开页内面板；没有可用主窗口时，`open` 安全地打开 Canvas 配置目录。
- 页面提供主题色卡、已导入壁纸库，以及通用界面和壁纸微调。添加单张图片走由主窗口拥有的原生选择器；批量导入/管理继续留给 CLI 等独立工具。
- 壁纸缩略图使用 `loading="lazy"`；GIF 加载后用 canvas 捕获静帧并释放动画图片，不给 88 张图片增加虚拟化。实际壁纸 GIF 继续播放。
- 拖动滑杆时，主进程只读校验输入并生成完整 CSS；当前窗口替换预览样式，不写配置、不广播，过期响应忽略。松手后才通过既有白名单校验和原子写入提交，失败清除预览并恢复已保存状态；watcher 再同步所有主窗口。
- 选择库内壁纸只接受受校验的平面文件 ID，主进程解析到 Canvas 自有库；不接受渲染层指定的任意路径。既有配置写入模型保持不变。
- 通用界面可调透明度、毛玻璃模糊和图片亮度；分区玻璃可分别调侧栏、主区域、卡片、输入框的透明度，以及后三者的模糊；壁纸可调铺放、X/Y 位置（含居中）、模糊、压暗、缩放、饱和度、亮度、对比度和灰度。主题还可覆盖强调色、圆角、材质和智能配色。
- 控件被其他条件挡住时就近说明原因，不静默失效：只有在任何窗口下都确定无效时才禁用（不透明时的毛玻璃模糊、拉伸且未缩放时的位置、没有壁纸时的图片调节）；依赖窗口尺寸的判断（某方向没有裁切余量）只提示不禁用。图片尺寸由渲染层按主进程给出的 file URL 自行测量，不新增 IPC。
- 数值可直接输入，渲染层按显示单位解析并限制在范围内，主进程仍按白名单范围二次校验。单项恢复通过 `unset` 删除该项个人覆盖，让主题值重新生效，不写入默认值；位置只恢复被重置的轴。
- 用户覆盖跨主题切换保留；恢复主题默认删除个人 `glass`（含分区）、`accent`、`radius`、`palette`、`decor`、`darkTier` 和 `startup.animation` 覆盖，保留壁纸选择和其他启动画面设置。`config.accent` 覆盖主题强调色生成的 `primary`、`brand`、`ring`、`primary-foreground`，但用户 `config.colors` 中显式 token 优先。在外观中心应用智能配色会删除个人 `accent`，之后再选强调色仍会覆盖配色的主色。
- 新导入壁纸在个人配置尚无 `dim` 时设为 `0`，CLI 导入行为相同；既有配置不自动迁移。旧版非零遮罩会在常用图片亮度控制旁提示，可清除。外观中心和 `wallpaper import` 都经 `src/shared/wallpaper-store.ts` 写入壁纸库：同一套格式白名单、带内容摘要的平面文件名、拒绝写穿库内指向库外的链接，以及上述 `dim` 规则。
- 入口位置与隐藏状态使用带命名空间的本地 UI 偏好，不混入外观配置；入口可直接拖动，菜单只提供隐藏/显示与重置位置。关闭浮层不撤销已提交外观。
- 简单 / 高级模式也是本地 UI 偏好。简单模式只隐藏「主题细节」「分区玻璃」「壁纸细节」三组控件，不改变任何已保存的外观；默认是简单模式。
- 智能配色的取色在渲染层完成：把主进程给出的当前壁纸 file URL 画进一张最长边 96px 的自有 canvas，读出像素后算出种子色和平均色，随即释放图片。跨进程只传 `#rrggbb` 种子色、风格名和平均色，主进程按白名单校验后才写入 `config.palette`；整套 token 由主进程从种子重新生成，渲染层生成的色卡只用于预览缩略图。读不到像素（例如图片解码失败）时就近提示，并保留自选颜色这条路。
- 悬停配色风格时走既有的只读预览，移开即恢复；点击才提交。
- 有个人外观覆盖时，页脚上方出现保存条：「另存为」新建用户主题，「保存」写回当前用户主题（内置主题和「原生」只能另存为，`apply` 会覆盖内置主题），「丢弃」要点两次，删除全部个人外观覆盖（含壁纸选择）。保存后切到该主题并清空个人覆盖，修改从此归主题所有。渲染层只传主题名称，主进程生成 id、只写 Canvas 自有的 `themes/` 目录。保存逻辑在 `src/shared/save-theme.ts`，与 `zcode-canvas new` 共用；它与 `resolveLook` 共用同一套逐层合并（`mergeLayers`），保存前后生成的 CSS 语义相同，由测试对所有内置主题锁定。
- 分区玻璃没单独设置的区域跟随整体「界面透明」「界面模糊」，拖动整体滑杆时这些区域的滑杆同步移动。区域的透明看不出效果时就近说明原因：侧栏（即窗口外框）不透明时其他区域只能透出侧栏颜色；主区域不会比它下面的侧栏更通透。
- 使用分区玻璃的控件时（按住或键盘聚焦滑杆、指针停在该行上），给这个区域在 ZCode 里对应的界面描一圈强调色内描边：侧栏描窗口外框，其余区域描挂毛玻璃的那些背景类。松手约 1 秒后、移开或失焦、关闭面板时撤掉；整体控件不高亮。只靠 CSS：描边规则是常量，由 preload 用自己的一份 `insertCSS` 插入和移除，与预览和已提交的样式互不干扰；不查询宿主 DOM，不新增 IPC，不写配置、不广播。

### 装饰的边界

- 装饰（`decor`）使用白名单字段。`schema/theme.schema.json` 和运行时的字段语法必须一致，并用测试覆盖。主题装饰图片只能引用主题目录里的本地文件，个人装饰图片以 Canvas 配置目录为界。渲染和保存共用路径校验，连未选中的徽标也要检查。颜色按颜色语法校验，不能借 `vars` 指定图片或触发启动板。Canvas 不接受主题自带的样式表。
- 网格、斜纹和水印画在伪元素上，对应容器用 `isolation: isolate` 把负层级的图案留在背景上方。波纹和柔光使用对话区背景图，按钮材质只改变可用主按钮的背景图。关闭装饰时撤下对应样式。系统开启「减少透明度」或「提高对比度」时，底纹、水印和按钮材质整体不画。开启「减少动画」时不画按钮动效，也不播放启动板。
- 圆角分两层：跟随 Tailwind 变量的 `rounded-*` 由主题的 `vars` 缩放；ZCode 写死圆角的少数元素（输入框、气泡、分享卡片）由 `decor.corners` 按像素覆盖，不碰 `rounded-full` 的头像、开关和状态点。
- 水印、底纹与正文叠在一起，所以墨色按模式的固定淡度调（亮色约 5%，暗色约 13%），不跟随主题强调色；文字对比度仍由配色一侧的检查负责，装饰不计入。
- 外观中心的装饰控件只写与主题不同的值，调回主题的默认就删掉这项个人覆盖；主题没有的装饰不提供开关。个人覆盖跨主题切换保留，“恢复主题默认”和“丢弃”会一并删除 `decor` 和 `darkTier`；“另存为”把用到的图片复制进新主题。
- 暗色档位（`darkTiers`）是主题自己声明的几套暗色 token 覆盖，在主题 `colors.dark` 之上、用户 `colors` 之下生效；另存为时把正在用的档位写进 `colors.dark`。亮色模式不受它影响。
- 通知、提示音、菜单与标签页的重绘不在 Canvas 的范围内：它们要么挂在 `#root` 之外，要么需要改官方组件的结构。

### 桌宠的边界

- 默认关闭，只有 `config.pet.enabled` 为 true 且 Canvas 总开关打开时才出现。它不是外观的一部分：不写进主题，“丢弃”外观覆盖时保留，`unsaved` 也不计它。
- 住在两处之一：ZCode 主窗口页面里（默认，**每个主窗口一只**），或者桌面模式（`config.pet.desktop`，Windows 和 macOS 上生效）下 Canvas 自建的独立窗口里（**全局一只**，窗口里的那只隐藏）。两处共用显示层 `src/runtime/pet-display.ts`（素材、气泡、台词、音效、按压、表情、透明像素判定），只有摆放不同：窗口内是 `pet.ts`，桌面是 `pet-desktop-page.ts` 加主进程的 `pet-desktop.ts`。
- 窗口内：和外观浮层一样只挂在主渲染页，DOM 封装在自有的 closed Shadow DOM 里，不查询、不观察宿主 DOM。唯一的全局监听是窗口上的被动 `pointermove`，用来判断指针是否在图片不透明的像素上，从而让透明部分的点击穿透给 ZCode。按下时阻止默认行为，不会抢走输入框焦点。
- 桌面模式的窗口：
  - `BaseWindow` 加 `WebContentsView`，不是 `BrowserWindow`，ZCode 按 `BrowserWindow` 挑窗口的逻辑都看不到它（第 3 节）。透明、无边框、不进任务栏、不可聚焦（点她不会把系统焦点交给一个 ZCode 不认识的窗口），置顶用 `"screen-saver"` 级别（其他级别实测不真正置顶）。先显示再加载页面：页面在隐藏的 `BaseWindow` 里开始绘制时永远不上屏（实测）。macOS 上窗口类型是 `"panel"`（不激活的面板，出现在每个桌面空间、浮在全屏 app 上面）；不用 `setVisibleOnAllWorkspaces({ visibleOnFullScreen })`，它每次调用都会把整个 app 切成 UI 元素再切回来，ZCode 自己的窗口和 Dock 图标会短暂消失。
  - 生命周期只看 `main.ts` 的 `renderers`（通过 `CHANNEL_GET` 握手和 `senderIsMainWindow` 校验的主窗口页面）：数量归零时在 `destroyed` 回调里同步销毁桌宠，否则 `window-all-closed` 不会触发；数量大于零且桌面模式开着时确保桌宠存在。不用 `browser-window-created` 判断主窗口。握手失效时 `renderers` 为空，桌宠不出现。桌宠窗口的 `close` 永远不阻止；窗口 `closed` 时显式关闭 `WebContentsView` 的 webContents（它不随窗口释放）。显示器、缩放变化时销毁重建。
  - 页面在独立的非持久化会话分区 `zcode-canvas-pet` 里，`contextIsolation`、`sandbox`、无 Node；专用 preload 只暴露桌宠用的通道，主进程按 webContents 身份（不按 URL）认它。它收得到 `CHANNEL_PET` 推送、可以请求 `CHANNEL_PET_GET`，但不在 `renderers` 里：不收 CSS，也不影响生命周期判断。拒绝打开新窗口、拒绝导航。
  - 点击穿透分三态：离得远时完全穿透（不装钩子）；进入狐娘外扩 96px、离开 128px 的范围内时穿透并转发鼠标移动（系统级低层鼠标钩子，一直开着会让别的窗口光标闪烁，所以只在附近开）；页面判定光标在不透明像素或打开的气泡上时可交互。判定只在光标还停在判定时的位置时有效；光标停下而没有收到移动时，主进程 250ms 一次的轮询会请页面判定当前点。拖动期间锁定为可交互。每 5 秒、拖动结束、休眠恢复后重新设置一次原生状态。
  - `setContentProtection(true)`：ZCode 的电脑操作会截屏再按坐标点击，桌宠不能出现在截图里挡住目标、截走点击。代价是用户也截不到她。
  - 拖动用固定尺寸的 `setBounds` 移动窗口（`setPosition` 在小数缩放下每次让窗口长大约 1px）。位置是 UI 偏好，存 Canvas 目录下的 `pet-position.json`（不进 `config.json`，热重载不监听它），记离最近工作区边缘的距离和所在工作区，恢复时限制在工作区内；吸附贴屏幕工作区边缘，靠左时转身。
  - Linux 上开关不可用并说明原因：Wayland 下应用不能自己定位窗口，也不支持“透明处穿透、不透明处可点”。只为真机验证，用环境变量 `ZCODE_CANVAS_PET_DESKTOP=force` 启动 ZCode 时也启用（面板注明“尚未验证”，`runtime.log` 记一行），不写进配置，Canvas 自己从不设置它。macOS 的验证步骤见 [mac-test-plan.md](mac-test-plan.md) 的 H 节。
- 状态来自两处，都是只读的（第 3 节）。一是 ZCode 的事件日志：主进程里的定时器每 500ms 读一次追加的内容，桌宠关闭时停止；启动时从当天日志的末尾开始，不回放历史；一次积压超过 1MB 时跳过旧的部分。二是 ZCode 渲染层发给主进程的卡片通知：只在被观察的两个通道上包一层监听，原样转交给 ZCode 自己的处理函数，其他通道保持 ZCode 注册的原函数，`removeListener` 不受影响。日志里没有“等待用户”的记录，所以“等你回应”只来自卡片通知，不做推断。
- 不开端口、不起额外进程（桌面模式的页面进程是 Electron 在 ZCode 进程树里起的渲染进程，见第 6 节）、不写 ZCode 的任何文件、不读对话内容（只用事件名、会话 id、回合 id、工具调用 id 和卡片 id；测速另读用量表里每次请求的 token 数和时间戳，都是数字）。
- 各会话分别跟踪，按紧急程度合并成一个状态：等你回应 > 出错 > 干活 > 思考 > 完成 > 待机。“完成”和“出错”只看主会话这一轮的结束；手动停止（`turn.failed` 且 `status` 为 `cancelled`）不算出错；子代理运行时只算干活。回合 10 分钟没有任何事件就当作已经结束。思考、干活、待机之间的切换至少保持 1.5 秒，避免闪烁。
- “等你回应”：卡片弹出即进入，按卡片 id 去重，多张卡片全部处理完才退出。同一 id 的 `tool.permission.resolved` 出现即退出（回答、批准、拒绝、自动作答都会写）；这一轮结束时清掉该会话的卡片；id 不是 `perm_` 开头的卡片没有对应日志，在该会话的下一条事件时退出；4 小时兜底。ZCode 不发通知的情况就不提醒：卡片在没打开的会话里、切到会话时卡片已经存在、设置里关闭了“通知”、卡片已在时刷新或重启。
- 读不懂的行直接忽略；跟随出错时每种错误只写一次 `runtime.log`。旧版主进程没有桌宠通道时，新版 preload 的请求被拒绝，桌宠不出现，其他功能照常。
- 测速（`config.pet.tps`，默认开，与“说话”互不影响）显示主会话当前这一轮的输出速度：Σ 输出 token ÷ Σ（每次请求从首个 token 到结束的时间），不算等首字和跑工具的时间。ZCode 在流式输出期间不暴露任何 token 数（日志脱敏，用量行在请求结束时才写，流从宿主进程直接到页面），所以：
  - 回合进行中是估算（≈）：本轮已结束请求的速度；第一个请求结束前（“热身”）用这个会话最近 20 次请求的速度，新会话用任意主会话最近 20 次的，都没有就只显示“···”。回合结束后读齐本轮的行，换成精确值（=），盖“实测”章，显示 12 秒。手动停止的回合有数据也照样出数，一个 token 都没写出就什么都不显示。
  - 每只桌宠先显示它所在窗口打开的那个对话：窗口内模式下各窗口各看各的；桌面模式下跟最近获得焦点的 ZCode 窗口。切换对话、切换窗口立即更新，不等下一次轮询。那个对话这一轮在跑、或刚结束还在显示精确值时，显示它。
  - 打开的对话没在跑（或停在首页、设置）时不显示任何数字：别的对话再快，也不是眼前这个对话的，所以只显示“在忙 · N”，N 是正在跑的主会话数；N 为 0 时气泡里什么都不显示。ZCode 没告诉打开的是哪个对话时（旧版本），只有一个对话在跑、或只有它刚结束且精确值还在显示，才显示它；几个同时跑就只计数。为此不读会话目录，也不读日志里的模型名。
  - 按首 token 到结束算超过 600 tok/s 的请求，算作“没有看到它在写”：或是中转（反代）把回复攒着最后整段转发，或是模型（如 Claude Opus）先思考、思考内容不显示而 token 照样计入输出，这段时间只覆盖尾巴。这样的请求不计入，和没有首 token 的请求一样（实测用量表：不思考的模型不超过 340 tok/s，DeepSeek V4 Flash 790 次请求里 1 次超过；Claude Opus 有 12% 落在 600 到 7000 之间）。一整轮都是这种请求时，改从每次请求开始计时，这是唯一可靠的下界，数字含等首字的时间，会偏低，并标“含等待”。热身用的历史请求同样剔掉这类请求。不读日志里的流摘要，所以不再依赖 `model.sdk.stream.completed`，也不把哪个会话整体记成“经中转”。
  - 主数字只用输出速度。含首 token 等待的端到端速度不显示：它取决于回复长短、上下文大小和排队，同一模型能差几倍，实测 GLM-5.3 highspeed 输出速度最快（420）而端到端最慢（32）。首 token 等待作为单独的一行，只在精确值气泡里出现，是本轮各次请求“请求开始到首 token”的平均值（只认请求自己的首 token 时刻，或日志补上的）。精确值气泡分两拍：台词在的前 5 秒不显示这一行，台词退场后它补上空出的位置，气泡不加大（桌面模式的窗口和桌宠一样大，加大会被裁）。从请求开始计时的回合没有可信的首 token 时刻，这一行改为“含等待”，说明这个数是从请求开始算的。
  - 中途才打开测速（或桌宠）时，从这一轮的下一个请求接上，之前的请求按回合 id 一并计入。子代理和标题、摘要等旁路请求不计入。
  - 悬停召回：指针在她身上或打开的气泡上停 300 ms，显示这个对话上一轮的精确值，盖“上轮”章，按当时的样子出现（不重新计数、不重新盖章）；移开 250 ms 后收起，点气泡关掉后，这次停留不再出现。只记桌宠启动以后结束的回合，只在内存里，不写文件。谁判定悬停：桌面模式是主进程（指针一离开她，窗口就变成点击穿透，页面此后收不到指针），经 `zcode-canvas:pet-hover` 告诉页面；窗口内是页面自己，用本来就在监听的那个全局 `pointermove`（判断指针在不透明像素上）。拖动她的时候不算。
  - 用量表只在测速打开、桌宠打开、且日志说有请求结束、回合开始或结束时才读，每次只读有桌宠在显示的那几轮（桌面模式下窗口里隐藏的桌宠不算）。此外，有桌宠知道打开的是哪个对话时，没被显示的已结束回合也各读一次，为了悬停召回；读失败只是没有这个值，不报错。每次读取都以只读方式打开、执行一条走索引的查询、立即关闭，不等锁（不设 busy timeout）；读失败后暂停 10 秒再试。只读连接不做 checkpoint，不删 WAL；WAL 读者在 `-shm` 里占一个读标记，这是 SQLite 并发读的正常机制，不阻塞 ZCode 写入。
  - 展示：写东西时是缩小的气泡，代替头顶的“···”表示在忙。它一直开着，所以不接收点击，指针直接穿过去，不挡 ZCode 也不挡桌面上的其他窗口（桌面模式判定为透明处）。“在忙 · N”也在这个小气泡里，同样不接收点击。完整气泡（台词、精确值）照旧点一下就关，关掉的读数本阶段不再出现。等你回应时让位给“!”；点桌宠说的随机台词期间暂时让位。减少动画模式下数字直接跳到位，≈ 不起伏，不盖章动画。
- 窗口内的位置是本地 UI 偏好（`localStorage` 的 `zcode-canvas:pet:v1`），不写进配置；桌面模式的位置见上。
- 素材随包发布在 `pets/`，`apply` 时部署到运行时目录，以 `file:` URL 加载，不联网。

## 4. 修复门槛

- **违反安全底线的问题：** 立即修，并补一个能复现它的测试。
- **稳定部分违反承诺的问题：** 立即修。
- **尽力而为部分，在少见情况下没生效：** 记成 issue，等真实用户反馈再决定，不预先修补。
- **时序类问题**（安装器、更新器、进程退出顺序之类）：先在真实环境里复现（见第 7 节），再动代码。不根据推演出来的时序组合去修补。

评审意见也按这个门槛分级。尽力而为的部分在少见情况下没生效本身不是 bug；只有它影响了 ZCode 或官方更新，才是。

## 5. 退路

- **`apply` 只接受已确认关闭 ASAR 完整性校验的构建。** 启用校验、目标 fuse 已移除或无法读取时，`apply` 会提示原因并停止。Windows 延后替换的补丁也要通过检查，否则取消挂起的替换。现有补丁仍可通过 `restore` 还原。macOS 的 `ElectronAsarIntegrity` 记录启用校验后使用的哈希，是否启用由 fuse 决定。Electron 目前在 macOS 和 Windows 执行该校验，Canvas 在 Linux 上也要求 fuse 确认为关闭。[Electron 的 ASAR 完整性说明](https://www.electronjs.org/docs/latest/tutorial/asar-integrity)
- **长期方向：** 向上游 `zai-org/ZCode` 提议官方的用户 CSS 扩展点，以 theme.json format 1 作为参考实现。一旦官方支持，就不再需要改 `app.asar`，第 3 节的大部分依赖也都可以删除。

## 6. 不做的事

- 不开调试端口，不走 CDP。理由：CDP 注入要求 ZCode 始终由 Canvas 的启动器带着 `--remote-debugging-port` 启动，而 Dock、Spotlight、登录项、更新后的自动重启都会绕过启动器，主题随启动方式时有时无；真机验证过第二实例在建立 renderer target 前就会因 ZCode 的单实例锁退出，连旁路启动都不可行。CDP 也拿不到主进程能力（外观中心面板、菜单栏入口、vibrancy 开关、启动画面），并让调试端口在应用整个生命周期对本地所有进程敞开。而它想避免的代价——ad-hoc 重签名——不影响登录、钥匙串和启动，唯一实际的代价是 macOS 上打补丁期间 Computer Use 用不了（第 3 节）。“不重签名”不是出路：Gatekeeper 在经 LaunchServices 启动时会校验内容自上次扫描后有变化的 bundle，封印过期的官方签名会被判成“已损坏”（macOS 26.5.1 实测，与是否有 quarantine 标记无关），那会越过第 1 节的底线。所以改为重签名之前留存官方签名，`restore` 时放回（第 8 节）。"不改 app"的正解是第 5 节的官方扩展点，不是 CDP。
- 不留常驻进程；只允许一次性的后台助手，任务完成或超时就退出。例外：桌宠桌面模式会在 ZCode 自己的进程树里多一个渲染进程（约 26 MB），随最后一个 ZCode 主窗口页面关闭而销毁，不会比 ZCode 活得更久。
- 不修改官方 renderer 的代码，不向官方命令面板注册命令。
- 不执行、不解包、不修改 Wallpaper Engine 内容，只导入静态图片（GIF 由浏览器自己播放）。
- 官方更新后不自动重新打补丁，由用户重新执行 `zcode-canvas apply`：自动重打要和官方安装器竞争时序，还需要隐藏的后台辅助进程。
- 不联网。

有人提这类需求时，引用本节说明原因。

## 7. 验收方式

- **稳定部分：** 单元测试（`npm test`），加上在隔离沙箱里手动验证：Windows 用 `scripts/sandbox.mjs`，macOS 用 `scripts/sandbox-mac.mjs`。
- 任何时候都不要在开发者自己正在使用的 ZCode 上做这些验证。

## 8. 架构决策

已定下的产品和技术方向。每条写明决定、理由和当前状态；推翻其中任何一条之前，先在这里改。

| 决策 | 理由 | 状态 |
|---|---|---|
| **分发走 npm 包和 GitHub Release**，用户用 `npm install -g zcode-canvas` 或 `npx zcode-canvas apply` 安装；clone 后自己编译只用于开发 | 安装门槛决定有多少人真正用起来；CLI 是单个 JS 文件，不需要用户编译 | 已实施（0.5.0） |
| **官方更新后由用户手动 `apply`，不自动重打补丁** | 见第 6 节。省下的只是一条命令，代价是和官方安装器竞争时序、依赖没有文档的外部行为，还要起隐藏的 PowerShell 进程，容易被安全软件当成恶意行为 | 已实施；自动恢复的代码已删除 |
| **打补丁前只读检测 ASAR 完整性校验** | 启用校验的 ZCode 在 `app.asar` 被修改后会拒绝启动，违反第 1 节的安全底线。这项检查是发版前置条件 | 0.8.0 起启用。各平台的检测行为见第 3 节和第 5 节 |
| **把 ZCode 插件作为第二个入口**：一个 skill 和 `/canvas` 命令，让用户在 ZCode 里直接用自然语言换主题、调外观，由 AI 调用 CLI；再带一个 `SessionStart` hook，发现补丁丢了就提醒用户运行 `apply` | 插件和 hooks 是 ZCode 官方支持的扩展点，更新后仍在，不依赖第 3 节的内部实现；hook 正好补上手动 `apply` 留下的提醒缺口。hook 只提醒、不自动执行 `apply`：自动执行需要用户授权，且没有验证过 | 计划中 |
| **macOS 上留存 ZCode 的官方签名，`restore` 时放回，用 `restore` 在 Canvas 和 Computer Use 之间切换** | 重签名必须保留，ZCode 才能启动（第 6 节）；Computer Use 只认官方签名（第 3 节）。同一个被改动的 bundle 过不了这两道关，只能二选一。重签名只改写十几个代码文件，所以 `apply` 在重签之前把它们（约 225 MB）备份到 Canvas 目录，`restore` 还原 asar 之后放回去，`codesign --verify` 整包通过才算成功，否则重新签回 ad-hoc。两种模式各需重启一次 ZCode。不能还原的旧安装（官方签名已被覆盖且没有留底）如实提示重装 | 已随 0.7.0 发布。在从未启动过的官方 ZCode 3.18.2 隔离副本上，`restore` 后与官方镜像逐字节一致，签名和 Computer Use 辅助程序的启动与连接校验均通过。曾启动过的真实安装仍待验证，包括 macOS「App 管理」授权和实际 Computer Use 操作。两者同时生效需要 ZCode 放宽校验或提供官方样式扩展点。见 [macOS 验证记录](mac-test-plan.md) |
| **CI 覆盖 Windows、macOS、Ubuntu 三个平台**，三个平台都跑类型检查、测试和构建 | 安装器、进程检测和 home 目录处理都按平台分支；只在一个平台跑测试，另外两个平台的分支等于没测 | 部分实施：目前只在 Ubuntu 上跑 |
| **把第 3 节的依赖清单做成契约测试**：拉取最新的 `zai-org/ZCode`，检查清单里的选择器、token、IPC 通道和函数还在不在 | ZCode 改版时由 CI 先发现，而不是等用户报告“主题坏了” | 计划中 |
| **长期目标是官方扩展点**，见第 5 节 | 只有官方支持用户 CSS，才能彻底不改 `app.asar` | 尚未向上游提议 |
