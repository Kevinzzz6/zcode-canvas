<div align="center">

<h1><img src="docs/images/canvas-wordmark.svg" alt="ZCode Canvas" width="800"></h1>

**给官方版 ZCode 换一身皮肤。**

主题 · 壁纸 · 毛玻璃 · 启动画面 · 桌宠<br>
不用编译，不用维护 fork，随时逐字节还原。

[![ZCode 4.2.0 已在 Windows x64 验证](https://img.shields.io/badge/ZCode-4.2.0_Windows_已验证-111?style=flat-square)](#平台支持)
[![npm](https://img.shields.io/npm/v/zcode-canvas?style=flat-square&color=111&label=npm)](https://www.npmjs.com/package/zcode-canvas)
[![platform](https://img.shields.io/badge/platform-Windows_%7C_macOS_%7C_Linux-111?style=flat-square)](#平台支持)
[![license](https://img.shields.io/badge/license-MIT-111?style=flat-square)](LICENSE)

[快速开始](#快速开始) · [主题](#主题) · [外观中心](#外观中心) · [桌宠](#桌宠) · [文档](docs/theme-format.md)

<img src="docs/images/hero.webp" alt="同一个 ZCode 窗口的三种样子：樱、终末地 · 谷地黄、尼尔 · 寄叶沿斜线拼在一起，随后依次扫过、铺满整个窗口" width="100%">

</div>

<br>

<table>
<tr>
<td width="33%" valign="top"><img src="docs/images/icon-theme.svg" width="28" alt=""> <b>主题</b><br>一个文件夹就是一套主题：<code>theme.json</code> 加上用到的图片。</td>
<td width="33%" valign="top"><img src="docs/images/icon-wallpaper.svg" width="28" alt=""> <b>壁纸</b><br>常见图片格式都能用，GIF 会直接播放，模糊、缩放、色彩都能调。</td>
<td width="33%" valign="top"><img src="docs/images/icon-glass.svg" width="28" alt=""> <b>毛玻璃</b><br>侧栏、主区域、卡片、输入框分别调透明度和模糊，也能透出系统原生材质。</td>
</tr>
<tr>
<td valign="top"><img src="docs/images/icon-palette.svg" width="28" alt=""> <b>智能配色</b><br>从壁纸里取色，一键生成整套界面颜色，文字对比度自动把关。</td>
<td valign="top"><img src="docs/images/icon-splash.svg" width="28" alt=""> <b>启动画面</b><br>背景、logo 和动画都能换，从第一帧开始就是你的主题。</td>
<td valign="top"><img src="docs/images/icon-live.svg" width="28" alt=""> <b>实时生效</b><br>改完约 1 秒刷新，不用重启 ZCode。</td>
</tr>
<tr>
<td colspan="3" valign="top"><img src="docs/images/icon-pet.svg" width="28" alt=""> <b>桌宠</b> <sub>0.3.0 新增</sub><br>窗口角落住着一只狐娘，AI 在思考、干活、等你回应还是已经完成，看她一眼就知道。</td>
</tr>
</table>

<img src="docs/images/demo.webp" alt="在外观中心里依次切换终末地 · 武陵青、樱主题，选一张壁纸，拖动透明度和模糊滑杆；再切到高级模式拖动“输入框”的透明度，ZCode 的输入框描上一圈强调色边框，界面当场刷新" width="100%">

<p align="center"><sub>换主题、换壁纸、拖滑杆，界面当场刷新；调分区玻璃时，被调的区域会描上边框</sub></p>

### 放心用

- **不改原有字节**：补丁只往 `app.asar` 里追加文件，`restore` 能还原出和官方逐字节一致的文件。macOS 上 Canvas 还会先留一份官方签名，`restore` 之后整个 ZCode.app 和刚装好的官方版一模一样。
- **出错也不影响 ZCode**：Canvas 任何部分出问题，最坏结果只是外观没生效，ZCode 照常启动。
- **不留常驻进程**：不开调试端口，不联网。
- **官方更新照常进行**：更新后只是回到官方原样，重新 `apply` 一次即可。

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

01 / START

## 快速开始

需要 Node.js 20 或更高版本。

```sh
npm install -g zcode-canvas

zcode-canvas apply          # 给 ZCode 打补丁
zcode-canvas use endfield   # 切换主题，ZCode 实时刷新
```

不想全局安装，也可以一次性运行：`npx zcode-canvas apply`。

Windows 上 ZCode 装在受保护目录时要用管理员终端，Linux 用 `sudo`。在 Windows 上 ZCode 正在运行时 `apply`，要从托盘**彻底退出**一次 ZCode 才会换上补丁。其他细节见[平台支持](#平台支持)。

<details>
<summary><b>apply 之后看不到变化</b></summary>

<br>

先运行 `zcode-canvas status`：

- 显示“有待 ZCode 退出后替换的文件”：ZCode 还没彻底退出。请从托盘退出（关闭窗口只会缩到托盘），再重新打开。
- 补丁显示“未安装”：ZCode 可能刚更新过，重新 `apply` 一次。
- Canvas 显示“已关闭”：`config.json` 里的 `enabled` 被设成了 `false`。点外观中心右上角的「开」，或运行 `zcode-canvas set enabled true` 即可恢复。

</details>

<details>
<summary><b>从源码安装（想改代码或主题）</b></summary>

<br>

```sh
git clone https://github.com/Kevinzzz6/zcode-canvas.git
cd zcode-canvas
npm install && npm run build && npm link
```

</details>

<details>
<summary><b>想让 Agent 帮你装？</b>把这段话发给它</summary>

<br>

```text
帮我安装 ZCode Canvas（npm 包 zcode-canvas）。
先 npm install -g zcode-canvas，再 zcode-canvas apply，
装好后用 zcode-canvas status 确认补丁已安装。
需要管理员权限、sudo 或退出 ZCode 的步骤请交给我，不要自己结束 ZCode 进程。
最后切换到 endfield 主题。
```

</details>

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

02 / STUDIO

## 外观中心

每个 ZCode 主窗口右侧都有一个 **外观** 小按钮。点开就是面板，背后的界面就是实时预览。也可以用快捷键 `Ctrl/Cmd+Alt+Shift+O`、托盘菜单、应用菜单或 `zcode-canvas open` 打开。

<table>
<tr>
<td width="50%" align="center" valign="top"><img src="docs/images/panel-tuning.webp" alt="壁纸细节：模糊、饱和度、对比度、灰度、缩放、位置" width="85%"></td>
<td width="50%" align="center" valign="top"><img src="docs/images/panel-endfield.webp" alt="在终末地主题下打开外观中心" width="85%"></td>
</tr>
<tr>
<td align="center"><sub>展开“壁纸细节”，每一项都能精确调节</sub></td>
<td align="center"><sub>换成终末地主题后，面板也跟着换色</sub></td>
</tr>
</table>

**挑一个起点**

- **主题**：点色卡切换。你改过的强调色、圆角、材质和壁纸在切换时都会保留。
- **我的壁纸**：点一下就用上。“添加图片”会把图片复制进 Canvas 自己的壁纸库。

**调到满意**

- **智能配色**：从当前壁纸取出几个种子色（也可以自选），再选自然、鲜艳、柔和、OLED 或高对比，整套界面颜色一起生成。悬停预览，点击才应用；文字不够清楚时面板会提示。
- **分区玻璃**：侧栏、主区域、卡片、输入框分别调透明度和模糊，没单独调的区域跟随整体设置。按住或指向某个区域的滑杆时，ZCode 里对应的界面会描上一圈强调色边框，调的是哪一块一眼就能看出来。
- **滑杆**：拖动时实时预览，松手才保存，并同步到所有窗口。点数值可以直接输入，比如 `18px`、`1.5×`。
- **简单 / 高级**：简单模式只留常用调节，高级模式展开主题细节、分区玻璃和壁纸细节。

<p align="center"><img src="docs/images/palette.webp" alt="智能配色：从壁纸取出的几个颜色里点一个，悬停各个风格就能预览，点“鲜艳”应用后，再换粉色、紫色、金色，整套界面和面板的强调色跟着变" width="70%"></p>

<p align="center"><sub>点一个从壁纸里取出的颜色，悬停就能预览各种风格；换个颜色，整套界面跟着变</sub></p>

**留下来**

- **保存为主题**：有个人修改时，面板底部会出现保存条，可以存成新主题或写回当前主题，见[做一个自己的主题](#做一个自己的主题)。
- **单项重置**：偏离主题默认值的项，行尾会出现 ↺，点一下只恢复这一项。

<details>
<summary>更多细节</summary>

<br>

- 某项调节被其他设置挡住时，面板会就近说明原因。比如界面完全不透明时，壁纸就看不到。
- 入口默认在窗口右侧、状态栏上方。可以拖到左右两侧的边缘，右键可以隐藏或重置位置。
- 面板浮在界面上方，不会挤压编辑器。再次点击入口、按 Esc、点击面板外部或点关闭按钮都能收起，已应用的外观会保留。
- 切换简单 / 高级模式不会改动已保存的设置。
- “恢复主题默认”会删除个人的透明度与模糊（含分区）、材质、强调色、圆角和智能配色，保留壁纸相关的设置。
- 在 ZCode 里录制快捷键时，Canvas 的快捷键会自动让开。

</details>

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

03 / COLLECTION

## 主题

<table>
<tr>
<td width="50%"><img src="docs/images/theme-yorha-light.webp" alt="尼尔 · 寄叶，亮色：暗角沙色纸面、细网格、45° 构造线、上下两条点阵分隔带，右侧淡淡的寄叶徽标"></td>
<td width="50%"><img src="docs/images/theme-yorha-dark.webp" alt="尼尔 · 寄叶，暗色：炭黑底配沙色线条，同一套构图"></td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/images/nameplate-yorha.svg" alt="01 · 尼尔 · 寄叶主题与配色" width="480"><br><sub>照 NieR:Automata 的系统设置界面做：中心亮、四周压暗的沙色纸面，细网格、构造线和点阵分隔带，全直角无阴影，右侧一枚几乎看不出的寄叶徽标。暗色是同一套构图的炭黑版。</sub></td>
</tr>
</table>

<img src="docs/images/splash-yorha.webp" alt="尼尔 · 寄叶的启动画面：黑底细网格上淡入寄叶徽标、YoRHa 字标和 For the Glory of Mankind，随后溶进沙色界面" width="100%">

<p align="center"><sub>启动画面还原游戏的开机画面，淡入后才是沙色界面。非官方同人作品，寄叶徽标的权利归 SQUARE ENIX，不属于 MIT 许可，见 <a href="NOTICE.md">NOTICE.md</a>。</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/images/theme-endfield-dark.webp" alt="终末地 · 谷地黄，暗色"></td>
<td width="50%"><img src="docs/images/theme-endfield-light.webp" alt="终末地 · 谷地黄，亮色"></td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/images/nameplate-endfield.svg" alt="02 · 终末地 · 谷地黄主题与配色" width="480"><br><sub>谷地黄强调色、细网格与斜纹底纹、微圆角。暗色是墨黑底，亮色是奶油纸底；新任务页带品牌标，对话页底部有 ENDFIELD / INDUSTRIES 水印。</sub></td>
</tr>
<tr>
<td><img src="docs/images/theme-endfield-wuling-dark.webp" alt="终末地 · 武陵青，暗色"></td>
<td><img src="docs/images/theme-sakura-light.webp" alt="樱，亮色"></td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/images/nameplate-endfield-wuling.svg" alt="03 · 终末地 · 武陵青主题与配色" width="100%"><br><sub>同一套设计的青色版本，亮色和暗色都有。</sub></td>
<td align="center" valign="top"><img src="docs/images/nameplate-sakura.svg" alt="04 · 樱主题与配色" width="100%"><br><sub>柔和的樱粉渐变配粉色强调，适合亮色模式。</sub></td>
</tr>
</table>

<img src="docs/images/splash-endfield.webp" alt="终末地主题的启动画面：墨黑底上的 END FIELD 字标" width="100%">

<p align="center"><sub>主题也能换掉启动画面。样式在首帧之前注入，不会先闪一下官方画面。终末地 · 谷地黄默认使用字标淡入。也可以在外观中心的「主题细节」里选择「进度条」，左侧的谷地黄进度条填满后会横扫淡出。<br>上面两张终末地 · 谷地黄的截图是它换成工业风之前的样子，新外观的截图要等 Windows / macOS 沙箱里重拍。</sub></p>

<details>
<summary>全部内置主题</summary>

<br>

| id | 名称 | 说明 |
|---|---|---|
| `endfield` | 终末地工业 · 谷地黄 | 改编自 [dsh-theme-endfield-industries](https://github.com/Cyfarw9dd/dsh-theme-endfield-industries)（源自 [dsh-theme-endfield](https://github.com/ymh0000123/dsh-theme-endfield)）。三档暗色，工业底纹、按钮材质与动效、水印、品牌标；美术素材不属于 MIT，见 [NOTICE.md](NOTICE.md) |
| `endfield-wuling` | 终末地 · 武陵青 | 同一设计的青色版本，保留等高线地形壁纸，改编自 [dsh-theme-endfield](https://github.com/ymh0000123/dsh-theme-endfield) |
| `yorha` | 尼尔 · 寄叶 | 仿 NieR:Automata 系统设置界面，带寄叶徽标水印和游戏开机画面；非官方同人作品，徽标不属于 MIT，见 [NOTICE.md](NOTICE.md) |
| `sakura` | 樱 | 樱粉渐变，粉色强调 |
| `aurora` | 极光 | 深蓝夜空与极光渐变壁纸，青色强调，适合暗色 |
| `eye-care` | 护眼 | 偏暖低亮的底色配高对比正文，亮暗都有；配色改编自 [zcode-eye-care](https://github.com/VoodooB0Ys/zcode-eye-care) |
| `glass` | 原生毛玻璃 | 保留官方配色，只透出系统原生毛玻璃 |
| `mica` | Mica | 保留官方配色，改用 Windows 11 Mica 材质（其他平台等同 `glass`） |

</details>

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

04 / CREATE

## 做一个自己的主题

<img src="docs/images/panel-save.webp" alt="外观中心底部的保存条：主题名、有未保存的修改，以及保存、另存为、丢弃三个按钮" width="50%" align="right">

1. 在外观中心选一张壁纸（或者不用壁纸）。
2. 在“智能配色”里点一个种子色和一种风格，再按喜好调透明度、模糊和圆角。
3. 点底部保存条上的“另存为…”，起个名字，回车。

保存条上的“保存”会写回当前的用户主题，“丢弃”（点两次）回到主题原样。保存之后，修改就归主题所有，切走再切回来也还在。内置主题会随 Canvas 升级被覆盖，所以只能另存为。

<br clear="right">

新主题存在 `~/.zcode-canvas/themes/<id>/`：一个 `theme.json` 加上它用到的图片，图片都已复制进来，不依赖目录外的文件。放进这个目录的主题都会出现在外观中心里，用 `zcode-canvas use <id>` 启用时会按 schema 完整校验一遍。

想手写或精修 `theme.json`，照 [docs/theme-format.md](docs/theme-format.md) 改即可，[schema/theme.schema.json](schema/theme.schema.json) 能让编辑器补全和校验。主题格式目前是 format 1，以后只做向后兼容的新增。命令行里的 `zcode-canvas new <id>` 也能把当前外观存成主题，但不会切换过去。

<details>
<summary>个人修改和主题是怎么叠加的</summary>

<br>

- 个人修改在切换主题时会保留，所以切到另一个主题后，保存条仍可能显示“有未保存的修改”。它们会叠加在新主题上，想去掉就点“丢弃”。
- “保存”写回前，会把原来的文件留作同目录下的 `theme.json.bak`。想撤销这次保存，把它改名回 `theme.json`，ZCode 会立即刷新。保存时清空的个人修改不会一起回来。
- “另存为”不会改动原主题，不想要新主题时删掉它的文件夹即可。

</details>

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

05 / WALLPAPERS

## 壁纸

<img src="docs/images/wallpaper-rain.webp" alt="雨夜街头的两只玩偶铺满 ZCode，侧边栏和输入框半透明" width="100%">

<p align="center"><sub>任何一张喜欢的图，都能铺满整个 ZCode</sub></p>

最简单的是在外观中心点“添加图片”，之后在“我的壁纸”里点一下就能换。支持 png、jpg、webp、avif、svg 和 GIF。命令行也可以：

```sh
zcode-canvas set wallpaper.image ~/pic.jpg          # 换壁纸
zcode-canvas set glass.opacity 0.5                  # 界面半透明，让壁纸透出来
zcode-canvas set wallpaper.dark.image ~/night.jpg   # 暗色模式单独用一张
```

<table>
<tr>
<td width="50%"><img src="docs/images/wallpaper-light.webp" alt="同一张壁纸在亮色模式下"></td>
<td width="50%"><img src="docs/images/wallpaper-dark.webp" alt="同一张壁纸在暗色模式下"></td>
</tr>
<tr>
<td colspan="2" align="center"><sub>同一张壁纸，亮色和暗色下界面会自动换成对应的底色</sub></td>
</tr>
</table>

设置了壁纸却看不到，通常是界面完全不透明把它盖住了：把 `glass.opacity` 调低，或者在外观中心调低“界面透明”。在 Windows 上，壁纸会盖住系统原生的毛玻璃材质，两者只能看到一个。

**导入 Wallpaper Engine 壁纸**：`zcode-canvas wallpaper import <项目目录>` 会导入 `type: image` 项目的原图。`scene`、`video`、`web` 类型只有加上 `--preview` 才会导入预览图。整个过程只读取你指定的目录，不联网，不执行其中的任何内容，也不修改 Wallpaper Engine 的文件。

```sh
zcode-canvas wallpaper import "D:\SteamLibrary\steamapps\workshop\content\431960\<项目 id>"
```

导入的图片存在 `~/.zcode-canvas/imports/wallpaper/`，也会出现在外观中心的“我的壁纸”里。

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

06 / COMPANION

## 桌宠

一只住在 ZCode 窗口角落的狐娘，看一眼就知道 AI 在干什么：

<p align="center"><img src="docs/images/pet.webp" alt="ZCode 窗口右下角的狐娘：AI 思考时头顶冒出 ···，等你批准时跳起来说“主人，该你了！”并冒出 !，完成后蹦一下说“做完了！夸我！”并冒出星星" width="360"></p>

<p align="center"><sub>思考、干活、等你批准、完成，各有各的样子</sub></p>

| AI 在…… | 她会…… |
|---|---|
| 思考 | 歪头，头顶冒出 `···` |
| 跑命令、改文件 | 小幅颠动 |
| 等你回答问题或批准操作 | 跳起来，说一句“主人，该你了！”之类的话，再冒出 `!` |
| 完成这一轮 | 蹦一下，说一句“做完了！夸我！”之类的话，再冒出星星 |
| 这一轮失败了 | 抖一下然后蔫掉 |

自己手动停掉的回合不算出错；子代理跑完也不会喊“完成”，只有主会话这一轮结束时才会。同时开着几个会话时，她显示最需要你关注的那一个。

**测速**（0.6.0 起）：AI 写东西时，她头顶的小气泡里会显示这一轮的输出速度。写的过程中是估算 `≈ 48 tok/s`，按本轮已经写完的请求算；刚开始还没有数据时参考这个会话最近的速度，写着“热身中~”。`≈` 会跟着速度起伏，越快抖得越急；下面一排五格能量条，大约每过 40、80、150、300 tok/s 多亮一格，过 1000 直接“破表”。这一轮结束后，数字换成 ZCode 用量记录里的精确值 `= 48.3 tok/s`，`≈` 变直成 `=`，再盖一个“实测”章；她说完“做完了！夸我！”之类的话后，下面会补一行 `⏱ 首字 2.3 s`，是这一轮平均等第一个字等了多久。速度只算从第一个字到写完的时间，不算等首字和跑工具的时间。有些请求这样量不出写字速度：经过会缓冲再整段转发的中转（反代）时，第一个字和最后一个字几乎同时到达；有的模型（目前是 Claude Opus）在正文出现之前先思考，思考的内容不显示，token 却照样算作输出。这类请求单算会是上千 tok/s，她会把它剔掉；一整轮都是这种请求时，她改用从发出请求到写完的时间来算：能出数，但包含等待，会比实际偏低，所以这时下面那行显示的是 `含等待`。写东西时的小气泡不挡鼠标，点击会直接落到下面；等你回应时它让位给 `!`。

同时开着几个对话时，她只显示**你正在看的那个**（桌面模式下是最近用过的那个 ZCode 窗口里打开的对话），切过去就跟过去。你正在看的对话没在跑、别的对话在跑时，她只显示“在忙 · 2”，不显示别人的数字（0.7.0 起）。

错过了精确值，把鼠标停在她身上，会再显示一次这个对话上一轮的精确值（盖“上轮”章），移开就收起（0.7.0 起）。只记桌宠启动以后的回合，不写文件。

不想看的话，在外观中心关掉“测速”，或运行 `zcode-canvas set pet.tps false`。

桌宠默认关闭，在外观中心的“桌宠”里打开，或者运行 `zcode-canvas pet on`。点她会 Q 弹一下、发出声音、说一句随机台词；拖到窗口边缘附近会吸附，靠左时自动转身。图片透明的地方不挡鼠标。大小、音效、音量、“说话”和“测速”开关都在外观中心里。

从 0.2 升级上来的，记得重新 `zcode-canvas apply` 一次并重启 ZCode：桌宠的图片和音效随运行时一起部署，不重新 `apply` 的话，打开桌宠也看不到她。

### 桌面模式（Windows、macOS）

默认每个 ZCode 窗口里各住一只，ZCode 一最小化、缩到托盘或被别的窗口挡住就看不到她。打开外观中心“桌宠”里的“桌面模式”（或运行 `zcode-canvas set pet.desktop true`），窗口里的桌宠会收起，换成**全局一只**，住在 Canvas 自己的透明小窗里，始终在最上层：ZCode 最小化、缩到托盘、被挡住时都看得到她，“等你回应”也照常提醒。macOS 上她还会跟着你切换桌面（Space），也浮在全屏 app 上面。

- 可以拖到屏幕任意位置，靠近屏幕边缘会吸附，靠左时转身；位置记在 Canvas 自己的目录里（`~/.zcode-canvas/pet-position.json`），按离屏幕边缘的距离保存，换分辨率、拔掉显示器后她会回到同一个角落。
- 只有她身上不透明的地方能点；周围透明的地方点击直接落到下面的窗口。
- **截图、录屏和屏幕共享里看不到她。** 这是有意的：ZCode 让 AI 操作电脑时会先截屏再按坐标点击，她出现在截图里可能挡住目标、截走点击。代价是你也截不到她。
- 多一个页面进程，约 26 MB 内存，动画时约 1% CPU；随最后一个 ZCode 窗口关闭而销毁，不影响 ZCode 退出和更新。
- Windows 从 0.4.0 起提供，macOS 从 0.5.0 起提供。Linux 上不提供：Wayland 下应用不能自己摆放窗口，也做不到“透明处穿透、不透明处可点”，开关不可用。

状态来自 ZCode 自己写的事件日志 `~/.zcode/cli/log/zcode-<日期>.jsonl`，以及 ZCode 弹出提问或审批卡片时发出的通知。测速另外读 ZCode 的用量记录 `~/.zcode/cli/db/db.sqlite`，查询每次请求的 token 数和时间戳，不读对话内容和标题。桌宠会监听 ZCode 窗口切换对话时发给主进程的会话 id。Canvas 在 ZCode 主进程里只读旁听，不开端口，不起额外进程。“等你回应”只对当前打开的会话生效，并且需要开着 ZCode 设置里的“通知”。这些都不是官方接口，ZCode 改版后她可能暂时只会待机，但不会影响 ZCode 本身。

形象、气泡、台词和音效来自 [zcode-fox-widget](https://github.com/pigeon189/zcode-fox-widget)（MIT），详见 [NOTICE.md](NOTICE.md)。

<img src="docs/images/canvas-divider.svg" alt="" width="100%">

07 / REFERENCE

## 命令行

```sh
zcode-canvas status                               # 查看安装状态和当前主题
zcode-canvas themes                               # 列出主题
zcode-canvas use <id | none>                      # 切换主题
zcode-canvas set accent "#7c5cff"                 # 强调色
zcode-canvas set radius 0                         # 全直角
zcode-canvas set palette.seed "#5eead4"           # 智能配色：从一个颜色生成整套界面颜色
zcode-canvas set palette.variant oled             # natural | vivid | soft | oled | contrast
zcode-canvas set glass.regions.input.opacity 0.9  # 只让输入框更不透明，其余跟随 glass.opacity
zcode-canvas set darkTier 微暖工业灰             # 主题声明了暗色档位时，切换其中一档
zcode-canvas set decor.watermark on            # 主题自带的水印、底纹、按钮材质等装饰，on | off
zcode-canvas unset wallpaper                      # 删除一项或一组设置，回到主题默认值
zcode-canvas new <id>                             # 把当前外观存成新主题
zcode-canvas open                                 # 打开外观中心；ZCode 没运行时打开配置目录
zcode-canvas pet on                               # 打开桌宠（off 关闭）
zcode-canvas set pet.scale 1                      # 桌宠大小 0.6~2.5（默认 1.5），也可设 pet.volume / pet.sound / pet.bubble / pet.tps
zcode-canvas set pet.desktop true                 # 桌宠桌面模式：全局一只，ZCode 最小化时也在（Windows、macOS）
zcode-canvas help                                 # 所有命令和可设置的键
```

所有设置都存在 `~/.zcode-canvas/config.json`，直接编辑也可以，保存后立即生效。个人设置会叠加在主题之上：比如 `accent` 会覆盖主题的强调色，在 `colors` 里显式写出的 token 优先级最高。主题可以自带装饰（`decor`：底纹、水印、品牌标、按钮材质与动效）和几档暗色配色（`darkTiers`），外观中心里都有对应的开关，写法见 [主题格式](docs/theme-format.md)。

## 更新与卸载

官方更新会整体替换 `app.asar`，补丁也就随之消失，ZCode 回到官方原样，不会损坏。重新运行一次 `zcode-canvas apply` 就能恢复，只需要几秒。主题和配置都在 `~/.zcode-canvas/`，不受更新影响。

升级 Canvas 本身也要再 `apply` 一次。运行时是在 `apply` 时装进 `~/.zcode-canvas/` 的，只更新 npm 包不会换掉它：

```sh
npm install -g zcode-canvas@latest
zcode-canvas apply             # 换上新的运行时，重启 ZCode 后生效
```

每个版本改了什么，见 [Releases](https://github.com/Kevinzzz6/zcode-canvas/releases)。

卸载：

```sh
zcode-canvas restore           # 还原 app.asar，和官方文件逐字节一致（macOS 上连官方签名一起还原）
zcode-canvas restore --purge   # 同时删除 ~/.zcode-canvas（包括你的主题和壁纸库）
```

想临时关掉 Canvas 有两种方法：点外观中心右上角的「关」（等同于 `zcode-canvas set enabled false`，主题、壁纸等设置都会保留，再点「开」即恢复）；或者用环境变量 `ZCODE_CANVAS_DISABLE=1` 启动 ZCode，这时补丁什么都不会加载。

## 平台支持

**Windows x64 最新实测版本为 ZCode 4.2.0（构建 `11320`）**。从官方安装包提取隔离副本，实测 `apply`、启动、打开外观中心和 `restore`。还原后的 `app.asar` 与原包一致，重启后可正常进入官方界面。

早期验证覆盖 ZCode 3.14.4 / 3.14.5 / 3.15.3（Electron 41）。

| 平台 | 安装格式 | 状态 |
|---|---|---|
| Windows 10 / 11 | NSIS 安装版 | 已验证 |
| Fedora / RHEL 等 rpm 系 | `.rpm`（装在 `/opt/ZCode`） | 已验证 |
| Debian / Ubuntu、Arch | `.deb` / `.pacman` | 目录结构相同，未逐一验证 |
| macOS | `.dmg`（拖入 /Applications） | `apply` 后重签为 ad-hoc（官方签名先留一份，`restore` 时放回） |
| Linux AppImage | — | 不支持 |

ZCode 装在非默认位置时，可以用 `--zcode <目录>` 指定。

<details>
<summary><b>Windows</b></summary>

<br>

- ZCode 装在 Program Files 这类受保护目录时，需要用管理员身份运行终端。
- ZCode 正在运行时 `app.asar` 会被占用。Canvas 会先准备好补丁，再启动一个一次性小进程，等 ZCode 退出后替换，然后立即结束。所以直接在 ZCode 自带的终端里运行也没问题，从托盘彻底退出再打开就能看到效果。

</details>

<details>
<summary><b>macOS</b></summary>

<br>

- ZCode.app 不可写时加 `sudo`。建议先启动过一次 ZCode 再 `apply`。macOS Tahoe 实测带着 quarantine 标记也能正常打开，Canvas 重签后也会顺手清掉它，但旧系统版本可能仍要求先放行一次。
- **Canvas 会在修改 `.app` 后自动做 ad-hoc 重签名**，随后自检签名。此前的真机测试确认重签后启动正常，登录态、钥匙串和历史会话都不受影响。ZCode 的凭据存放在本地文件里。自 0.7.0 起，Canvas 在重签前将要被改写的文件（约 225 MB）备份到 `~/.zcode-canvas/signature/`，`restore` 时将官方签名和 `app.asar` 一起放回。逐字节还原和签名校验已在从未启动过的官方 ZCode 3.18.2 隔离副本上验证。曾启动过的真实安装仍待验证，包括 macOS「App 管理」授权。用旧版 Canvas 重签过且未留存官方签名的安装，需要重新安装一次 ZCode 再 `apply`。
- **macOS 上的 Computer Use（电脑操作）需要官方签名**。要使用它，运行 `zcode-canvas restore` 并重启 ZCode，Canvas 外观也随之下线。之后可以再 `apply` 恢复 Canvas 外观。运行 `zcode-canvas status` 可查看签名状态和 ad-hoc 签名下的还原提示。还原过的隔离副本已通过 Computer Use 辅助程序的启动和连接校验，完整的 Computer Use 操作仍待在真实安装上验证。[macOS 验证记录](docs/mac-test-plan.md)
- **毛玻璃材质**：macOS 的 ZCode 窗口官方就带 under-window vibrancy。`glass.material` 保持默认（`acrylic`）时沿用官方原生材质观感，不会透出壁纸；设为 `none` 会关闭 vibrancy，界面透明区域改为透出窗口后方的内容。想透出壁纸，调低 `glass.opacity` 即可。

</details>

<details>
<summary><b>Linux</b></summary>

<br>

- ZCode 装在 `/opt/ZCode`，属于 root，所以 `apply` 需要 sudo。Canvas 会识别 `SUDO_USER`，把运行时和配置装到**你的**用户目录而不是 `/root`，文件所有权也会交还给你。
- 如果 sudo 找不到命令，可以用 `sudo env "PATH=$PATH" zcode-canvas apply` 或 `sudo "$(which zcode-canvas)" apply`。文件可以随时替换，重启 ZCode 后生效。
- 窗口透明依赖桌面合成器。合成器不支持时，毛玻璃会退化成纯色；壁纸不受影响，因为它是画在页面内部的。
- 不支持 AppImage：它的 `app.asar` 封在只读文件系统里，没法打补丁。请改装 rpm、deb 或 pacman 包，比如 Fedora 上用 `sudo dnf install ./ZCode-*.x86_64.rpm`。

</details>

## 工作原理

1. **补丁只追加，不修改**。`app.asar` 里只多出三样东西：一个改了 `main` 字段的 `package.json`、一个约 20 行的引导脚本，以及还原所需的记录。第一次打补丁前，Canvas 会先验证官方 `app.asar` 能被逐字节还原，验证不通过就拒绝打补丁。
2. **样式在首帧之前注入**。运行时在 ZCode 主进程里给页面注册预加载脚本，用 `webFrame.insertCSS` 注入样式，所以连启动画面都能改。样式不写进 DOM，React 碰不到它。
3. **只依赖稳定的结构**：ZCode 的 `--color-*` 设计 token、主题 class、窗口外框和启动画面节点。ZCode 本来就用了半透明窗口，只是被不透明的外框盖住了，所以毛玻璃只需要把这些 token 调成半透明。
4. **为什么改 `app.asar`，而不是远程注入**：CDP 类方案要求 ZCode 一直由第三方启动器带着调试端口启动，从 Dock 或 Spotlight 直接打开就没有主题，而且拿不到外观中心面板、菜单栏入口和启动画面。修改 `app.asar` 换来的 ad-hoc 重签名不影响登录、钥匙串和启动，代价是 macOS 上打补丁期间 Computer Use 不可用（它只认官方签名，`restore` 会把官方签名放回去）。等上游提供官方扩展点后，这条路会被取代。

调研过程见 [docs/analysis.md](docs/analysis.md)，依赖了哪些 ZCode 内部实现、各部分的稳定性承诺见 [docs/design.md](docs/design.md)。

## 开发

改代码或提 issue 前请先读 [docs/design.md](docs/design.md)，它规定了安全底线、各部分的稳定程度，以及哪些问题要修、哪些不修。

```sh
npm run typecheck
npm test
npm run build
```

<details>
<summary>沙盒与冒烟测试</summary>

<br>

- `scripts/sandbox.mjs` 会启动一份官方 ZCode 的副本，身份和数据目录完全隔离；配合 `scripts/cdp.mjs` 可以截图验证，不会碰到你正在用的 ZCode。这两个脚本目前只支持 Windows，仅供开发使用，Canvas 本身不使用 CDP。
- `node scripts/runtime-smoke.mjs` 会在隔离的 Electron 实例里验证多窗口同步、辅助窗口排除和 IPC 越界拒绝，不打开调试端口。
- `node scripts/overlay-smoke.mjs` 会在开发沙箱里验证真实外观中心的点选、预览与提交、失败恢复、入口拖动与隐藏等行为，并保存截图。它只接受明确指定的沙箱目录，临时改动的配置会在结束时还原。
- `endfield` 的底纹、水印、品牌标、按钮材质和启动字标，以及 `endfield-wuling` 的壁纸和启动字标，由 `npm run build:endfield` 生成，生成结果已经提交。只有想换地形（`--seed <n>`）或改排版时才需要重新运行；它会校验所用官方素材的哈希。
- `yorha` 主题的壁纸和启动画面由 `npm run build:yorha` 生成，生成结果已经提交。加 `-- --no-emblem` 会生成不带徽标的版本。

</details>

## 致谢

以下社区项目在 ZCode 开源之前就做出了外观增强，是本项目的重要参考：
[zcode-beautify](https://github.com/Logocceai/zcode-beautify)、
[zcode-dream-skin](https://github.com/Alan-dong-dong/zcode-dream-skin)、
[zcode-eye-care](https://github.com/VoodooB0Ys/zcode-eye-care)、
[zcode-skin-center](https://github.com/Theater-ahyeon/zcode-skin-center)、
[zcode-mod-kit](https://github.com/Adam1290-0/zcode-mod-kit)、
[zcode-miku-theme](https://github.com/foambai/zcode-miku-theme)、
[dream-work-theme](https://github.com/xxxhh336/dream-work-theme)。

`endfield` 两套主题改编自 DSH 主题 [dsh-theme-endfield-industries](https://github.com/Cyfarw9dd/dsh-theme-endfield-industries) 及其上游 [dsh-theme-endfield](https://github.com/ymh0000123/dsh-theme-endfield)（MIT）。终末地 · 谷地黄里的官方纹理和字标不属于 MIT，详见 [NOTICE.md](NOTICE.md)。

桌宠的形象、气泡、台词和音效来自 [zcode-fox-widget](https://github.com/pigeon189/zcode-fox-widget) 及其上游 [DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（MIT），详见 [NOTICE.md](NOTICE.md)。

`yorha` 主题是 NieR:Automata 的非官方同人作品，与 SQUARE ENIX、PlatinumGames 无关。寄叶徽标的权利归 SQUARE ENIX 所有，不适用本项目的 MIT 许可，详见 [NOTICE.md](NOTICE.md)。

本项目与 ZCode 官方无关。修改 `app.asar` 的风险由使用者自行承担。

## 许可

[MIT](LICENSE)

<p align="center"><img src="docs/images/canvas-signature.svg" alt="Make it yours — ZCode Canvas" width="800"></p>
