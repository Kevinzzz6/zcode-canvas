import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { themeSchemaProblems } from "./schema.ts";
import { importWallpaper } from "./wallpaper.ts";
import { buildCss } from "../shared/css.ts";
import { isPaletteColor, PALETTE_VARIANTS, type PaletteVariant } from "../shared/palette.ts";
import { parsePetPatch, PET_SCALE, PET_SOUNDS } from "../shared/pet.ts";
import {
  canvasHome,
  checkManifest,
  listThemes,
  loadLook,
  MATERIALS,
  MODES,
  paths,
  readConfig,
  STARTUP_ANIMATIONS,
  WALLPAPER_FITS,
  writeConfigAtomic,
  type CanvasConfig,
  type ThemeEntry,
} from "../shared/look.ts";
import { flattenLook, writeTheme } from "../shared/save-theme.ts";
import {
  applyPatch,
  adHocResign,
  deployRuntime,
  hasPendingSwap,
  isZCodeRunning,
  locateZCode,
  packageVersion,
  readState,
  removePatch,
  restoreOwnership,
  runPendingSwap,
  type Installation,
  type ReplaceOutcome,
} from "../installer/zcode.ts";
import {
  keepSignature,
  macSignature,
  putBackInterrupted,
  restoreSignature,
  settlePutBack,
  signatureBackupDir,
  signatureBackupState,
  type MacSignature,
  type RestoredSignature,
} from "../installer/signature.ts";

const cliPath = fileURLToPath(import.meta.url);
const packageRoot = dirname(dirname(cliPath));
const home = canvasHome();
const packagedThemes = join(packageRoot, "themes");

function helpText(): string {
  return `ZCode Canvas ${packageVersion(packageRoot)} — 官方 ZCode 的主题 / 壁纸 / 毛玻璃 / 启动画面

用法: zcode-canvas <命令> [参数]

  status                 查看 ZCode 安装、补丁和当前主题状态
  apply                  安装运行时并给 ZCode 打补丁（ZCode 更新后重新执行一次）
  restore [--purge]      还原官方 app.asar；--purge 同时删除 ~/.zcode-canvas
  themes                 列出可用主题
  use <主题|none>         切换主题（ZCode 运行中实时生效）
  set <键> <值>           修改单项设置，如: set wallpaper.image ~/pic.jpg
  unset <键>              删除设置（可以是整组，如 wallpaper），回到主题默认值
  new <id>               以当前设置新建一个主题（会复制用到的图片）
  wallpaper import <目录> [--preview]
                         导入本地 Wallpaper Engine 静态图片（预览必须显式选择）
  css                    打印当前生成的 CSS
  open                   打开 Canvas 外观中心（ZCode 运行中）或配置目录
  pet <on|off>           开关桌宠：窗口角落的狐娘，随 AI 思考、干活、等你回应、完成、出错变化

通用参数:
  --zcode <目录>          ZCode 安装目录（默认自动查找；macOS 也可传 ZCode.app 所在目录）

可设置的键:
  enabled                     true | false
  theme                       主题 id
  accent                      强调色，如 #7c5cff（也可 accent.dark / accent.light）
  colors.dark.<token>         暗色 token，如 colors.dark.sidebar "#101418"
  colors.light.<token>        亮色 token
  radius                      圆角倍数，1 = 官方，0 = 全直角
  palette.seed                智能配色的种子色 #rrggbb，由它生成整套颜色 token
  palette.variant             ${PALETTE_VARIANTS.join(" | ")}（默认 natural）
  palette.backdrop            壁纸平均色 #rrggbb，用于检查透明表面上的文字对比度
  vars.<--属性>               其他 CSS 自定义属性（也可 vars.dark.<--属性> / vars.light.<--属性>）
  wallpaper.image             图片路径 (png/jpg/webp/avif/gif/svg)
  wallpaper.fit               ${WALLPAPER_FITS.join(" | ")}
  wallpaper.position          CSS background-position，如 "right bottom"（也是缩放锚点）
  wallpaper.blur              壁纸模糊 px
  wallpaper.dim               遮罩强度 0~1
  wallpaper.overlay           遮罩颜色（默认暗色黑 / 亮色白）
  wallpaper.scale             缩放倍数 0.1~4（1 = 原样），以 position 为锚点
  wallpaper.saturate          饱和度 0~4，1 = 不调整
  wallpaper.brightness        亮度 0~2，1 = 不调整
  wallpaper.contrast          对比度 0~2，1 = 不调整
  wallpaper.grayscale         灰度 0~1，0 = 彩色
  wallpaper.dark.<项>         只对暗色生效的壁纸设置，如 wallpaper.dark.image；亮色同理
  glass.material              ${MATERIALS.join(" | ")}（Windows 窗口材质；macOS 映射为原生
                             毛玻璃，none 关闭；Linux 忽略此项，透明度由窗口本身决定）
  glass.opacity               界面表面不透明度 0~1，1 = 官方外观
  glass.blur                  主内容区背景模糊 px
  glass.regions.<区域>.opacity 单个区域的不透明度 0~1，区域: frame（窗口与侧栏）| main | card | input
  glass.regions.<区域>.blur    单个区域的背景模糊 px（frame 不支持）；没设置的区域跟随 glass.opacity / glass.blur
  startup.background          启动画面背景（颜色或渐变）
  startup.logo                启动 logo 图片路径
  startup.logoSize            启动 logo 尺寸 px
  startup.animation           ${STARTUP_ANIMATIONS.join(" | ")}（rail = 左缘进度条，充满后横扫整屏）
  darkTier                    暗色档位的名称，如 "微暖工业灰"；主题用 darkTiers 声明了几档就是其中之一
  decor.texture               off | light | full，主内容区的工业底纹
  decor.texture.sidebar       true | false，侧栏也铺底纹
  decor.watermark             on | off，主内容区的字标水印
  decor.watermark.style       solid | hatch，字标样式
  decor.watermark.emblem      徽标版本的名称，如 "中文"
  decor.mark                  on | off，新任务页标题上方的品牌标
  decor.buttons.texture       on | off，主按钮上的材质
  decor.buttons.motion        true | false，按钮动效
  decor.cardLine              on | off，文件卡片底边的彩条
  decor.corners               on | off，输入框的小倒角
  pet.enabled                 true | false（默认 false）
  pet.scale                   桌宠大小 ${PET_SCALE.min}~${PET_SCALE.max}（默认 ${PET_SCALE.fallback}）
  pet.volume                  音量 0~1，0 = 静音
  pet.sound                   ${PET_SOUNDS.join(" | ")}（小黄鸭 / 音效 1）
  pet.bubble                  true | false，是否说话（点击和需要你关注时的气泡）
  pet.tps                     true | false（默认 true），AI 写东西时气泡里显示输出速度 tok/s
  pet.desktop                 true | false（默认 false），桌面模式：全局一只，ZCode 最小化时也在；支持 Windows 和 macOS
`;
}

interface Args {
  command: string | undefined;
  positional: string[];
  flags: Record<string, string | true>;
}

function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (name === "zcode" && next !== undefined) {
        flags[name] = next;
        i++;
      } else flags[name] = true;
    } else positional.push(arg);
  }
  return { command: positional.shift(), positional, flags };
}

function writeConfig(config: CanvasConfig) {
  writeConfigAtomic(home, config);
  // Under `sudo zcode-canvas apply` this runs as root; hand the file back to the invoking user.
  restoreOwnership(home);
}

const FILE_KEYS = new Set(["wallpaper.image", "wallpaper.dark.image", "wallpaper.light.image", "startup.logo"]);
const DECOR_KEY = /^(darkTier|decor(\.(texture(\.sidebar)?|watermark(\.(style|emblem))?|mark|buttons(\.(texture|motion))?|cardLine|corners))?)$/;
const ALLOWED_KEY = /^(enabled|theme|accent|accent\.(dark|light)|colors\.(dark|light)\.(--color-)?[a-z0-9][a-z0-9-]*|radius|palette\.(seed|variant|backdrop)|vars\.((dark|light)\.)?--[\w-]+|wallpaper\.((dark|light)\.)?(image|fit|position|blur|dim|overlay|scale|saturate|brightness|contrast|grayscale)|glass\.(material|opacity|blur)|glass\.regions\.(frame\.opacity|(main|card|input)\.(opacity|blur))|startup\.(background|logo|logoSize|animation)|pet\.(enabled|scale|volume|sound|bubble|tps|desktop))$/;
const UNSETTABLE_GROUP = /^(colors|colors\.(dark|light)|palette|vars|vars\.(dark|light)|wallpaper|wallpaper\.(dark|light)|glass|glass\.regions|glass\.regions\.(frame|main|card|input)|startup|pet)$/;

function parseValue(key: string, raw: string): unknown {
  if (key.startsWith("pet.")) {
    const value = raw === "true" || raw === "false" ? raw === "true" : /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
    // The same checks as the appearance panel: reject what the runtime would silently replace.
    try {
      parsePetPatch({ [key.slice(4)]: value });
    } catch {
      throw new Error(`${key} 的值 "${raw}" 无效，运行 \`zcode-canvas help\` 查看可用范围。`);
    }
    return value;
  }
  // Colors and custom property values are CSS text; "0" must stay a string rather than become a number.
  if (/^(colors|vars|accent|palette)\./.test(key) || key === "accent") {
    if (/^palette\.(seed|backdrop)$/.test(key) && !isPaletteColor(raw)) throw new Error(`${key} 需要 #rrggbb 形式的颜色，如 #5eead4`);
    if (key === "palette.variant" && !PALETTE_VARIANTS.includes(raw as PaletteVariant)) throw new Error(`palette.variant 只能是 ${PALETTE_VARIANTS.join(" | ")}`);
    return raw;
  }
  if (FILE_KEYS.has(key)) {
    const file = isAbsolute(raw) ? raw : resolve(process.cwd(), raw);
    if (!existsSync(file)) throw new Error(`文件不存在: ${file}`);
    return file;
  }
  if (raw === "true" || raw === "false" || raw === "null") return JSON.parse(raw);
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

function setPath(target: Record<string, unknown>, key: string, value: unknown) {
  const parts = key.split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) {
    if (typeof node[part] !== "object" || node[part] === null) node[part] = {};
    node = node[part] as Record<string, unknown>;
  }
  const last = parts.at(-1)!;
  if (value === undefined) delete node[last];
  else node[last] = value;
}

function describeOutcome(outcome: ReplaceOutcome, action: string) {
  if (outcome === "replaced") console.log(`✓ 已${action}。重新启动 ZCode 后生效。`);
  else
    console.log(
      `✓ 已准备好${action}，但 ZCode 正在运行，app.asar 被占用。\n` +
        "  请从托盘彻底退出 ZCode（关闭窗口只会缩到托盘），后台助手会在退出后自动替换，然后再启动 ZCode 即可。",
    );
}

function permissionTip(): string {
  if (process.platform === "win32") return "  ZCode 装在受保护目录（如 Program Files）时，请用管理员身份运行终端。";
  if (process.platform === "linux")
    return "  Linux 下 ZCode 通常装在 /opt/ZCode（属于 root），请用 sudo 重试，例如: sudo zcode-canvas apply\n  （运行时和配置仍会装到你的用户目录，不会放到 /root 下）";
  return "  ZCode 所在位置不可写，请用 sudo 重试，例如: sudo zcode-canvas apply";
}

function revealInFileManager(path: string) {
  const tool = process.platform === "win32" ? "explorer" : process.platform === "darwin" ? "open" : "xdg-open";
  spawn(tool, [path], { detached: true, stdio: "ignore" }).unref();
}

/** Everything wrong with a theme's manifest: the shallow checks plus the full schema. */
function themeProblems(entry: ThemeEntry): string[] {
  return [...checkManifest(entry.id, entry.manifest), ...themeSchemaProblems(packageRoot, entry.manifest)];
}

const SIGNATURE_LABEL: Record<MacSignature, string> = {
  "developer-id": "官方 Developer ID",
  adhoc: "ad-hoc（Canvas 重签的，不是官方签名）",
  unknown: "无法读取",
};

/** null where bundles are not signed at all (Windows, Linux). */
const signatureOf = (install: Installation) => (process.platform === "darwin" ? macSignature(install.dir) : null);

/**
 * ZCode's Computer Use serves only officially signed ZCode processes (docs/design.md, section 3),
 * so on macOS it is gone while Canvas is applied: the bundle is re-signed ad-hoc. `restore` brings
 * it back whenever Canvas holds the official signature, which it keeps since it learned to.
 */
function computerUseHint(install: Installation, signature: MacSignature | null): void {
  if (signature !== "adhoc") return;
  const kept = signatureBackupState(home, install.dir) === "ready";
  console.log(
    "! 这份 ZCode.app 是 ad-hoc 签名，而 Computer Use（macOS 上的电脑操作）只服务官方签名的 ZCode，所以现在用不了。\n" +
      (kept
        ? "  运行 `zcode-canvas restore` 并重启 ZCode，签名和 app.asar 一起回到官方原样，Computer Use 就能用了；之后随时可以重新 `apply`。"
        : "  Canvas 手里没有这份安装的官方签名，回不去了：重新安装一次官方 ZCode，再运行 `zcode-canvas apply`，之后的 restore 就能连签名一起还原。"),
  );
}

/** darwin: a run that stopped while putting the official signature back leaves a bundle that no
 *  single signature describes. It is re-signed ad-hoc before anything else. */
function settleInterruptedPutBack(install: Installation): void {
  if (process.platform !== "darwin") return;
  const problem = settlePutBack(home, install.dir, () => adHocResign(install));
  if (problem !== null)
    throw new Error(
      `上一次放回 ZCode 的官方签名时没有做完，回到 ad-hoc 签名也没成功: ${problem}\n` +
        `  ZCode 可能打不开，请手动执行: codesign --force --deep --sign - "${install.dir}"`,
    );
}

function describeRestoredSignature(result: RestoredSignature, install: Installation): void {
  if (result.result === "restored") console.log("✓ 已放回 ZCode 的官方签名。重新启动 ZCode 后 Computer Use 照常可用。");
  else if (result.result === "interrupted")
    console.log(
      `! 上一次放回 ZCode 的官方签名时没有做完，这次回到 ad-hoc 签名也没成功: ${result.detail ?? "未知原因"}\n` +
        `  ZCode 可能打不开，请手动执行: codesign --force --deep --sign - "${install.dir}"`,
    );
  else if (result.result === "failed") console.log(`! 官方签名没能放回去: ${result.detail ?? "未知原因"}`);
}

function status(explicit?: string) {
  const install = locateZCode(explicit);
  const state = readState(install);
  const signature = signatureOf(install);
  const config = readConfig(home);
  const runtimeVersionFile = join(paths.runtime(home), "version.json");
  const runtimeVersion = existsSync(runtimeVersionFile)
    ? (JSON.parse(readFileSync(runtimeVersionFile, "utf8")) as { version: string }).version
    : null;
  const { warnings } = loadLook(home, [packagedThemes]);
  console.log(`ZCode 安装目录   ${install.dir}`);
  console.log(`ZCode 版本       ${state.zcodeVersion}`);
  console.log(`补丁             ${state.patched ? `已安装 (Canvas ${state.restore?.canvasVersion})` : "未安装"}${hasPendingSwap(install) ? "（有待 ZCode 退出后替换的文件）" : ""}`);
  console.log(`运行时           ${runtimeVersion ? `${runtimeVersion} @ ${paths.runtime(home)}` : "未安装"}`);
  console.log(`ZCode 运行中     ${isZCodeRunning(install) ? "是" : "否"}`);
  if (signature) console.log(`签名             ${SIGNATURE_LABEL[signature]}`);
  console.log(`Canvas           ${config.enabled === false ? "已关闭" : "开启"}`);
  console.log(`当前主题         ${config.theme ?? "（无）"}`);
  const active = config.theme ? listThemes(home, [packagedThemes]).find((t) => t.id === config.theme) : undefined;
  for (const warning of [...warnings, ...(active ? themeProblems(active) : [])]) console.log(`! ${warning}`);
  if (signature) computerUseHint(install, signature);
  if (signature && putBackInterrupted(home, install.dir))
    console.log("! 上一次放回 ZCode 的官方签名时没有做完，ZCode 可能打不开。运行 `zcode-canvas restore` 或 `zcode-canvas apply` 把它收尾。");
  if (!state.patched) console.log("\n运行 `zcode-canvas apply` 安装。若 ZCode 刚更新过，也需要重新 apply。");
}

function apply(explicit?: string) {
  const install = locateZCode(explicit);
  const version = packageVersion(packageRoot);
  const outcome = applyPatch(install, version, cliPath, {
    setup({ zcodeVersion }) {
      settleInterruptedPutBack(install);
      deployRuntime(packageRoot, home);
      if (!existsSync(paths.config(home))) writeConfig({ enabled: true, theme: null });
      console.log(`✓ 运行时已安装到 ${paths.runtime(home)}`);
      console.log(`  ZCode ${zcodeVersion} @ ${install.dir}`);
    },
    beforeRewrite(current) {
      if (process.platform !== "darwin") return;
      // Keep the official files before the re-sign overwrites them.
      const kept = keepSignature(home, current.dir, version);
      // Under sudo this runs as root; hand the backup to the invoking user.
      restoreOwnership(home);
      if (kept.result === "saved")
        console.log(`  已保留 ZCode 的官方签名（${Math.round(kept.bytes / 1e6)} MB，在 ${signatureBackupDir(home, current.dir)}），restore 时放回。`);
    },
  });
  if (outcome === "unchanged") console.log("✓ 补丁已是最新。运行时的更新在下次启动 ZCode 时生效。");
  else describeOutcome(outcome, "给 ZCode 打补丁");
  computerUseHint(install, signatureOf(install));
}

function restore(explicit: string | undefined, purge: boolean) {
  const install = locateZCode(explicit);
  settleInterruptedPutBack(install);
  const outcome = removePatch(install, cliPath);
  if (outcome === "not-patched") console.log("app.asar 没有 Canvas 补丁，无需还原。");
  else describeOutcome(outcome, "还原官方 app.asar");
  if (process.platform === "darwin") {
    const signature = restoreSignature(home, install.dir, () => adHocResign(install));
    describeRestoredSignature(signature, install);
    if (signature.result !== "official" && signature.result !== "restored") computerUseHint(install, signatureOf(install));
  }
  if (purge) {
    rmSync(home, { recursive: true, force: true });
    console.log(`✓ 已删除 ${home}`);
  }
}

function themes() {
  const config = readConfig(home);
  const all = listThemes(home, [packagedThemes]);
  if (all.length === 0) console.log("没有找到主题。先运行 `zcode-canvas apply`。");
  for (const theme of all) {
    const mark = theme.id === config.theme ? "*" : " ";
    const tag = theme.builtin ? "" : " [自定义]";
    const modes = theme.manifest.modes ?? MODES;
    const fit = modes.length === 1 ? (modes[0] === "dark" ? " [暗色]" : " [亮色]") : "";
    console.log(`${mark} ${theme.id.padEnd(18)} ${theme.manifest.name}${fit}${tag}${theme.manifest.description ? ` — ${theme.manifest.description}` : ""}`);
    for (const problem of themeProblems(theme)) console.log(`    ! ${problem}`);
  }
  console.log(`\n自定义主题目录: ${paths.userThemes(home)}`);
}

function use(id: string | undefined) {
  if (!id) throw new Error("用法: zcode-canvas use <主题|none>");
  const config = readConfig(home);
  if (id === "none") config.theme = null;
  else {
    const entry = listThemes(home, [packagedThemes]).find((t) => t.id === id);
    if (!entry) throw new Error(`没有主题 "${id}"，运行 \`zcode-canvas themes\` 查看。`);
    const problems = themeProblems(entry);
    if (problems.length) throw new Error(`主题 "${id}" 的 theme.json 未通过校验:\n  - ${problems.join("\n  - ")}`);
    config.theme = id;
  }
  writeConfig(config);
  console.log(`✓ 主题: ${config.theme ?? "（无）"}`);
}

/**
 * `set` / `unset` of the decor controls and of darkTier. They write one field of config.decor, so
 * the rest of the theme's decor stays; `unset` takes the override away, section by section.
 */
function setDecor(key: string, raw: string | undefined, remove: boolean) {
  const config = readConfig(home) as Record<string, unknown>;
  const fail = (message: string): never => { throw new Error(`${key} ${message}`); };
  const name = () => (raw!.trim() && [...raw!].length <= 24 && !/[\u0000-\u001f\u007f]/.test(raw!) ? raw! : fail("需要一个不超过 24 个字符的名称"));
  const onOff = <T>(on: T, off: T): T => (raw === "on" ? on : raw === "off" ? off : fail("只能是 on | off"));
  const bool = () => (raw === "true" ? true : raw === "false" ? false : fail("只能是 true | false"));
  const oneOf = <T extends string>(allowed: readonly T[]): T => (allowed.includes(raw as T) ? (raw as T) : fail(`只能是 ${allowed.join(" | ")}`));
  let written: string;
  if (remove) {
    written = `✓ 已删除 ${key}`;
    if (key === "darkTier" || key === "decor") delete config[key];
    else {
      const [section, field] = key.split(".").slice(1) as [string, string | undefined];
      const decor: Record<string, unknown> = { ...((config.decor as Record<string, unknown> | null | undefined) ?? {}) };
      if (field === undefined) delete decor[section];
      else if (decor[section] && typeof decor[section] === "object") {
        const own = { ...(decor[section] as Record<string, unknown>) };
        delete own[field];
        if (Object.keys(own).length) decor[section] = own;
        else delete decor[section];
      }
      if (Object.keys(decor).length) config.decor = decor;
      else delete config.decor;
    }
  } else if (key === "darkTier") {
    config.darkTier = name();
    written = `✓ ${key} = ${JSON.stringify(config.darkTier)}`;
  } else {
    const patch: Record<string, unknown> = (() => {
      switch (key) {
        case "decor.texture": return { texture: raw === "off" ? null : { level: oneOf(["light", "full"]) } };
        case "decor.texture.sidebar": return { texture: { sidebar: bool() } };
        case "decor.watermark": return { watermark: onOff({ enabled: true }, { enabled: false }) };
        case "decor.watermark.style": return { watermark: { style: oneOf(["solid", "hatch"]) } };
        case "decor.watermark.emblem": return { watermark: { emblem: name() } };
        // "on" is the theme's own again, i.e. no override left.
        case "decor.mark": return { mark: onOff(undefined, null) };
        case "decor.buttons.texture": return { buttons: { texture: onOff(undefined, null) } };
        case "decor.buttons.motion": return { buttons: { motion: bool() } };
        // "on" is the theme's own again, i.e. no override left.
        case "decor.cardLine": return { cardLine: onOff(undefined, null) };
        case "decor.corners": return { corners: onOff(undefined, null) };
        default: throw new Error(`未知的键 "${key}"，运行 \`zcode-canvas help\` 查看可设置的键。`);
      }
    })();
    const decor: Record<string, unknown> = { ...((config.decor as Record<string, unknown> | null | undefined) ?? {}) };
    for (const [section, value] of Object.entries(patch)) {
      // A section patch merges into what is already overridden; `on` (undefined) drops the override.
      if (value === undefined) delete decor[section];
      else if (value !== null && typeof value === "object") {
        const current = decor[section];
        const own = current && typeof current === "object" ? { ...(current as Record<string, unknown>) } : {};
        for (const [field, override] of Object.entries(value)) {
          if (override === undefined) delete own[field];
          else own[field] = override;
        }
        if (Object.keys(own).length) decor[section] = own;
        else delete decor[section];
      } else decor[section] = value;
    }
    if (Object.keys(decor).length) config.decor = decor;
    else delete config.decor;
    written = `✓ ${key} = ${JSON.stringify(raw)}`;
  }
  writeConfig(config as CanvasConfig);
  console.log(written);
}

function set(key: string | undefined, raw: string | undefined, remove = false) {
  if (!key || (!remove && raw === undefined)) throw new Error(remove ? "用法: zcode-canvas unset <键>" : "用法: zcode-canvas set <键> <值>");
  if (DECOR_KEY.test(key)) return setDecor(key, raw, remove);
  if (!ALLOWED_KEY.test(key) && !(remove && UNSETTABLE_GROUP.test(key))) throw new Error(`未知的键 "${key}"，运行 \`zcode-canvas help\` 查看可设置的键。`);
  const config = readConfig(home) as Record<string, unknown>;
  const value = remove ? undefined : parseValue(key, raw!);
  setPath(config, key, value);
  writeConfig(config as CanvasConfig);
  console.log(remove ? `✓ 已删除 ${key}` : `✓ ${key} = ${JSON.stringify(value)}`);
}

function newTheme(id: string | undefined) {
  if (!id || !/^[\w-]+$/.test(id)) throw new Error("用法: zcode-canvas new <id>（只能包含字母、数字、- 和 _）");
  const config = readConfig(home);
  const current = config.theme ? listThemes(home, [packagedThemes]).find((t) => t.id === config.theme) ?? null : null;
  writeTheme(home, id, { name: id }, flattenLook(config, current, home), false);
  console.log(`✓ 已创建主题 ${join(paths.userThemes(home), id)}`);
  console.log(`  编辑 theme.json 后运行 \`zcode-canvas use ${id}\`。`);
}

function importWallpaperCommand(projectDir: string | undefined, preview: boolean) {
  if (!projectDir) throw new Error("用法: zcode-canvas wallpaper import <项目目录> [--preview]");
  const result = importWallpaper(projectDir, home, preview);
  // importWallpaper already persisted the config atomically; under sudo, hand the files back.
  restoreOwnership(home);
  console.log(`✓ 已导入静态图片: ${result.destination}`);
  console.log(`  来源: ${result.source}`);
  console.log("  已更新 wallpaper.image；其它配置保持不变。预览图不会被当作原图。 ");
}

function openCanvasHome() {
  mkdirSync(home, { recursive: true });
  let running = false;
  try {
    running = isZCodeRunning(locateZCode());
  } catch {
    // If ZCode cannot be located, fall back to opening the Canvas directory.
  }
  if (running) {
    writeFileSync(paths.openRequest(home), `${Date.now()}\n`);
    console.log("✓ 已请求运行中的 ZCode 打开 Canvas 外观中心。");
    return;
  }
  revealInFileManager(home);
}

function printCss() {
  const { look, warnings } = loadLook(home, [packagedThemes]);
  for (const warning of warnings) console.error(`! ${warning}`);
  if (!look) return console.error("Canvas 已关闭 (enabled=false)。");
  const result = buildCss(look);
  for (const warning of result.warnings) console.error(`! ${warning}`);
  process.stdout.write(result.css || "/* 当前设置不产生任何 CSS */\n");
  console.error(`窗口材质: ${look.glass.material}`);
}

function pet(state: string | undefined) {
  if (state !== "on" && state !== "off") throw new Error("用法: zcode-canvas pet <on|off>");
  const config = readConfig(home);
  config.pet = { ...(config.pet ?? {}), enabled: state === "on" };
  writeConfig(config);
  if (state === "off") return console.log("✓ 桌宠已关闭。");
  console.log("✓ 桌宠已开启，ZCode 运行中会实时出现。");
  if (config.enabled === false) console.log("! Canvas 当前已关闭（enabled=false），桌宠要等 Canvas 开启后才显示。");
  if (!existsSync(join(paths.runtime(home), "pets"))) console.log("! 运行时还没有桌宠素材：先运行 `zcode-canvas apply`，然后重启 ZCode。");
}

async function main() {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));
  const zcode = typeof flags.zcode === "string" ? flags.zcode : undefined;
  switch (command) {
    case "status":
      return status(zcode);
    case "apply":
      return apply(zcode);
    case "restore":
      return restore(zcode, flags.purge === true);
    case "themes":
      return themes();
    case "use":
      return use(positional[0]);
    case "set":
      return set(positional[0], positional.slice(1).join(" ") || undefined);
    case "unset":
      return set(positional[0], undefined, true);
    case "new":
      return newTheme(positional[0]);
    case "wallpaper":
      if (positional[0] !== "import") throw new Error("用法: zcode-canvas wallpaper import <项目目录> [--preview]");
      return importWallpaperCommand(positional[1], flags.preview === true);
    case "css":
      return printCss();
    case "open":
      return openCanvasHome();
    case "pet":
      return pet(positional[0]);
    case "__swap":
      return runPendingSwap(positional[0]!, positional[1]!);
    case undefined:
    case "help":
    case "-h":
      return console.log(helpText());
    default:
      console.error(`未知命令 "${command}"\n`);
      console.log(helpText());
      process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const e = error as NodeJS.ErrnoException;
  if (e.code === "EPERM" || e.code === "EACCES" || e.code === "EROFS") {
    console.error(`✗ 没有写入权限: ${e.path ?? ""}\n${permissionTip()}`);
  } else console.error(`✗ ${e.message ?? String(error)}`);
  process.exitCode = 1;
});

