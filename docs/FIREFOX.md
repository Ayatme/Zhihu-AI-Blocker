# Firefox 安装与验证（v0.2.4+）

同一份代码同时支持 **Chrome 121+** 与 **Firefox 桌面版 140+**，共用一个 Release 压缩包。Firefox 侧与 Chrome 的差异只在 manifest / 打包 / 分发，检测规则、弹窗、设置页完全相同。

## 为什么 Firefox 能直接复用

| 项目 | Chrome | Firefox |
| --- | --- | --- |
| 后台脚本 | `background.service_worker`（Service Worker） | `background.scripts`（事件页）；**Firefox 不支持 MV3 `service_worker`** |
| 代码写法 | 回调风格 `chrome.*` | Firefox 的 `chrome` 命名空间同样支持回调，代码不用改写 |
| 设置同步 `storage.sync` | 使用 Google 账号即可 | **必须声明固定的 add-on id**（`browser_specific_settings.gecko.id`） |
| 权限 | `storage` | 同为 `storage`；站点访问来自 `content_scripts.matches`（`www.zhihu.com` / `zhuanlan.zhihu.com`） |
| 数据收集声明 | 无 | AMO 新提交要求 `gecko.data_collection_permissions.required: ["none"]`（本扩展确实不采集、不上传任何数据）；该键从 Firefox 140 起支持，所以最低版本定为 140 |

`manifest.json` 同时写了 `service_worker` 和 `scripts`：Chrome 121+ 只读前者并忽略 `scripts`；Firefox 读 `scripts` 并忽略 `service_worker`。`minimum_chrome_version` 因此提高到 **121**（低于 121 的 Chrome 会拒绝带 `background.scripts` 的 MV3 扩展）。`scripts/pack.js` 打包前会校验这些字段与引用文件，缺一项就报错。

API 层只做了一处防御性适配：`src/background.js` 里的角标调用做存在性检查并吸收同步异常 / Promise 拒绝（例如浏览器没有 `action.setBadgeTextColor` 或标签页已关闭），避免后台报错影响屏蔽本身。弹窗打开设置页也做了同样的兜底。

## 安装方式 A：临时载入（开发 / 验证，最常用）

适合自己先试、改代码后快速回归。**重启 Firefox 后会消失，需要重新载入。**

1. 确认 Firefox 版本 ≥ 140：菜单 → 帮助 → 关于 Firefox。
2. 地址栏打开 `about:debugging#/runtime/this-firefox`。
3. 点 **「临时载入附加组件…」**。
4. 选择 `manifest.json`（仓库根目录的，或解压后的 Release zip 里的那一层，不要选外层压缩包）。
5. 左侧「临时扩展」里出现 **知乎 AI 回答屏蔽**，表示载入成功。工具栏上会出现扩展图标。

> Windows 下也可以在 Firefox 里打开 `about:config`，把 `xpinstall.signatures.required` 设为 `false` 后从 `about:addons` 安装 zip；但该开关只在 Firefox 开发者版 / Nightly / ESR 生效，正式版请走临时载入或方式 B。

## 安装方式 B：长期使用（需要签名）

Firefox 正式版要求扩展经过 Mozilla 签名才能持久安装，二选一：

- **上架 AMO（推荐，免费）**：用户从 addons.mozilla.org 点「添加到 Firefox」安装并自动更新。步骤见下文「发布到 AMO」。
- **不公开上架（unlisted）**：用 `web-ext sign` 让 AMO 只签名、不公开列出，得到 `.xpi` 发给用户手动安装（后续更新需用户手动装新 xpi）。

## about:debugging 验证步骤

按顺序做一遍，每步都写了成功标准：

1. **载入扩展**：`about:debugging#/runtime/this-firefox` → 「临时载入附加组件…」→ 选 `manifest.json`。
   - ✅ 成功：列表出现「知乎 AI 回答屏蔽」，没有红色报错；扩展图标出现在工具栏（若没显示，去工具栏「扩展」拼图菜单里固定）。
   - ❌ 失败：提示读取 manifest 失败 → 检查是否选了仓库根目录、`manifest.json` 是否为合法 JSON。
2. **确认权限与后台脚本**：`about:addons` → 扩展 → 知乎 AI 回答屏蔽。
   - ✅ 成功：显示「访问 www.zhihu.com 和 zhuanlan.zhihu.com 的数据」与「存储」类权限；没有额外权限（如「读取所有网站数据」）。
   - 点 `about:debugging` 里该扩展旁边的 **「检查」**，调试器里能看到 `src/background.js`（Firefox 把它作为事件页加载），控制台无报错。
3. **打开知乎验证屏蔽**：新标签打开任意知乎页面（首页、问题页或回答详情页）。
   - ✅ 成功：有内容被隐藏时，工具栏图标出现红色数字角标；点图标，弹窗显示「本页已隐藏 N」「本页已检测 M」，下方列表列出被隐藏的条目。
   - ⚠️ 若角标一直是 0：先确认页面是 `https://www.zhihu.com/...` 或 `https://zhuanlan.zhihu.com/...`（本地 demo 页面不会被内容脚本注入），再看 `about:debugging` 里内容脚本控制台有无报错。
4. **设置页与同步**：右键扩展图标 → 管理扩展 → 选项（或在弹窗点「设置」）。
   - ✅ 成功：设置页在新标签打开，显示当前阈值 78% / 最小长度 100；把阈值改成 85%，提示「已保存」；回到知乎刷新页面，弹窗底部的判定按 85% 生效。
   - 说明：Firefox 把 `storage.sync` 存在本地；只有登录 Mozilla 账号并在同步里勾选「扩展及主题」才会跨设备同步，不登录也能正常保存。
5. **恢复显示（误判兜底）**：在弹窗列表里点某条被规则隐藏的「恢复显示」。
   - ✅ 成功：该卡片在页面上重新出现，角标数字减 1，列表条目变为已恢复或移出。
   - 说明：恢复是会话级的，刷新页面后按当前设置重新判定。
6. **提交漏报面板**：点弹窗底部「提交漏报」。
   - ✅ 成功：面板展开，回答链接已自动填入当前页面地址（能定位到本页那条回答时还会显示「已定位《…》· 当前得分 x%」与正文片段预览）；点「打开 GitHub 提交」会在新标签打开本仓库的 GitHub Issue 表单并预填。
   - 只验证到打开 GitHub 页面即可；不要在未确认内容前真的提交（提交后内容公开可见）。
7. **后台角标清理**：从有角标的知乎标签页点进另一个页面或刷新。
   - ✅ 成功：导航开始时旧角标先清空，扫描完成后按新页面重新显示数字，不残留上一页的数字。
8. **调试器无错误**：`about:debugging` → 扩展「检查」→ 控制台。
   - ✅ 成功：没有未被捕获的红色错误；角标操作即使失败也不会抛错（已做兜底）。

## 可选：打包与静态检查

```bash
node scripts/pack.js          # 生成 dist/zhihu-ai-blocker-v0.2.4.zip（Chrome / Firefox 通用）
# 针对打包产物做 Mozilla 官方校验（不要把 dist/、tests/、demo/ 一起扫进去）
mkdir -p /tmp/zab-lint && unzip -q dist/zhihu-ai-blocker-v0.2.4.zip -d /tmp/zab-lint
npx --yes web-ext lint --source-dir /tmp/zab-lint
```

当前打包产物实测 `0 errors / 2 warnings`，两条 warning 都是预期、不影响加载：

- `BACKGROUND_SERVICE_WORKER_IGNORED`：Firefox 忽略 `background.service_worker`，改用同一 manifest 里的 `background.scripts`；
- `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION`：`data_collection_permissions` 在 Firefox for Android 上要 142+，而本扩展只面向桌面版（未声明 `gecko_android`）。

若出现其它 error / warning 需先处理；没有安装 `web-ext` 也可以跳过，`node scripts/pack.js` 自带跨浏览器 manifest 校验。

## 发布到 AMO

1. 登录 <https://addons.mozilla.org/developers/> → **Submit a New Add-on**。
2. 分发方式选 **On this site**（公开上架，推荐）或 **On your own site**（unlisted 自签名）。
3. 上传 `node scripts/pack.js` 生成的 zip。
4. 本项目无构建、无压缩、无混淆，源码与仓库一致；审核如需源码说明，填 GitHub 仓库地址即可。
5. 提交后等待校验与审核（通常几分钟到几天）；通过后把 AMO 页面链接写进 README 的安装章节。
6. 后续发版：同步提升 `manifest.json` 与 `package.json` 的 `version` → 打 tag `vX.Y.Z` 推送生成 Release zip → 到 AMO 后台新版本上传同一 zip。
7. 若不公开上架，可用 `npx web-ext sign --api-key ... --api-secret ... --source-dir .` 获取签名 xpi（需要 AMO API 密钥）。

## 已知限制

- 仅支持 **Firefox 桌面版 140+**；Firefox Android 的扩展支持范围不同，未适配、未测试。
- 临时载入的扩展在 Firefox 重启后消失，这是 Firefox 的行为，不是扩展报错。
- 实机验证范围（Firefox 162 / Windows / 无头模式，Selenium 临时附加组件 + web-ext）：
  - 已实测：扩展安装加载、后台事件页注册、mock 页面 8 张卡片隐藏 5 张（4 条规则命中 + 1 条平台标注直屏蔽）、设置页读取默认值并把阈值改为 95% 后写入 `storage.sync`、内容脚本读到新阈值后按 95% 重新判定（8 张隐藏 4 张）、弹窗页面正常渲染、`web-ext lint` 0 error；
  - 未实测：真实知乎登录态页面的选择器与平台标注位置（与 Chrome 共用同一套逻辑）、`about:debugging` 手工界面步骤、Firefox 移动版。
- 扩展仍不发起任何网络请求、不做遥测；Firefox 安装时显示的站点访问权限来自 `content_scripts.matches`，只覆盖知乎两个域名。
