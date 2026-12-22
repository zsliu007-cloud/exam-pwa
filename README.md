# 英语试卷高频词分析 · iPad PWA

把电脑上的「英语卷面分析」工具搬到了网页：iPad 用 Safari 打开、添加到主屏幕，就能像 App 一样全屏使用；上传 docx / **pdf**、拍照或选图，调用**模型服务商（默认免费）**分析，输出核心词、短语、板块定位、音标、发音提示，可导出 Word / HTML / Markdown / CSV / JSON。

> 纯前端单页应用（方案 A）：没有后端、没有 Python 依赖，部署到任意静态托管即可。原 Python 版 `../exam_analyzer` 原样保留，未做任何修改。

## 模型服务商（默认免费）

| 服务商 | 免费? | 默认模型 | 备注 |
| --- | --- | --- | --- |
| 智谱 GLM | ✅ flash 系列免费 | `glm-4.7-flash` | **默认**；官方接口不给 CORS，需 Worker 中转（`tools/worker-zhipu.js`） |
| 魔搭 ModelScope | ✅ 2000 次/天 | `Qwen/Qwen2.5-VL-72B-Instruct` | 免代理、国内直连、需实名 |
| OpenRouter | ✅（`:free` 模型） | `nvidia/nemotron-3.5-super-vl:free` | 需能访问海外站点 |
| 硅基流动 SiliconFlow | 部分模型免费 | `Qwen/Qwen2.5-VL-7B-Instruct` | 注册送额度 |
| DeepSeek | ❌ 按量付费 | `deepseek-flash` | 原方案，稳定 |
| 自定义 | — | — | 任意 OpenAI 兼容 `/chat/completions` |

浏览器直连已验证（含 CORS 预检、401 错误映射）。**智谱是唯一必须中转的一家**：`OPTIONS` 返回 200 但没有 `Access-Control-Allow-Origin`，浏览器直接拦；`tools/worker-zhipu.js` 是 15 行 Cloudflare Worker（免费 10 万次/天），把它当「接口地址」用即可，Key 仍只存在浏览器里。`response_format=json_object` 只对支持的厂商下发（智谱/硅基/DeepSeek 支持，魔搭/OpenRouter 走提示词约束 + 宽松解析 + 重试）。

## 目录结构

```
exam-pwa/
├── index.html            # 构建产物（唯一入口，CSS/JS 已内联）
├── sw.js                 # Service Worker（分层缓存 + 自动更新 + vendor 懒加载缓存）
├── manifest.webmanifest  # PWA 清单（standalone、图标、主题色）
├── icons/                # 图标 192/512/180/maskable/favicon
├── vendor/               # pdf.js（320KB + 1.1MB worker，只在打开 PDF 时才下载）
├── src/                  # 源码（改这里，然后重新构建）
│   ├── 00-core.js        # 配置存储、DOM 小工具、ZIP 写入、压缩流
│   ├── 10-docx.js        # docx 解析、PDF 解析（文字层 / 逐页渲染）、图片压缩
│   ├── 20-text.js        # 核心引擎：清洗、板块切分、词形归并、短语挖掘
│   ├── 30-llm.js         # 多服务商预设、调用/重试、JSON 修复、词典/短语/板块/OCR 提示词
│   ├── 40-export.js      # 报告组装 + Word/HTML/Markdown/CSV 导出
│   ├── 50-ui.js          # 界面渲染、交互、PWA 注册
│   ├── style.css
│   ├── index.template.html
│   ├── sw.template.js
│   └── manifest.template.json
├── build.py              # 构建：内联 src → 单文件 index.html + 带版本哈希的 sw.js
├── tools/                # 自测与辅助脚本（不进部署包）
│   ├── test-core.js      # 离线自测：词形/板块/短语/导出
│   ├── test-api.js       # API 连通性与错误提示测试
│   ├── gen_icons.py      # 生成图标
│   ├── fixture.txt       # 自测用试卷文本
│   ├── make_dist.py      # 生成部署包 dist/
│   ├── worker-zhipu.js   # 智谱 CORS 中转（Cloudflare Worker，部署用）
│   ├── local_proxy.py    # 本地版中转（仅自测，模拟 Worker）
│   └── _pdftest.html、_apitest.html、_proxytest.html  # 浏览器内验证临时页
├── samples/              # 测试用试卷（docx / 文字版 pdf / 扫描版 pdf）
├── dist/                 # 部署包（上传这个目录到 Cloudflare Pages）
├── docs/                 # 截图
├── 使用说明.md            # iPad 上怎么用
└── 更新说明.md            # 以后怎么改、怎么重新部署
```

## 本地预览

```powershell
python -m http.server 8765 --bind 127.0.0.1
# http://127.0.0.1:8765/index.html                 正常
# http://127.0.0.1:8765/index.html?demo=1          演示数据，不花额度
```

## 构建

```powershell
python build.py
# 输出 index.html（内联 CSS/JS）、sw.js、manifest.webmanifest
# 构建号 = 版本号 + 源码哈希前 8 位，页面右上角可见
```

## 自测

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& 'D:\deepseek\DeepSeek Harness.exe' tools\test-core.js    # 19 项词形 + 板块 + 短语 + 导出
& 'D:\deepseek\DeepSeek Harness.exe' tools\test-api.js     # JSON 解析 + 错误提示映射
```

浏览器内验证（需要 Edge 与本地 http 服务）：

```powershell
# 启动 http 服务后，用 headless Edge 打开下面两个页面，结果通过 /__res 信标回到服务器日志
http://127.0.0.1:8765/tools/_pdftest.html    # 文字版 PDF 抽字 + 扫描版 PDF 渲染成图
http://127.0.0.1:8765/tools/_apitest.html    # 各服务商请求体 + 真实 401 映射
```

## PDF 支持说明

- **文字版 PDF**：用 pdf.js 逐页取文字层，按坐标归并成行，直接进入分析流程（不花模型额度）。
- **扫描版 PDF**：文字层几乎为空时判定为扫描件，逐页渲染成 JPEG（长边 ≤1600px，约 300KB/页）交给视觉模型转写；默认最多 16 页，可在设置里改。
- pdf.js 采用**懒加载**：只有第一次打开 PDF 才下载 `vendor/pdf.min.js` + worker（约 1.4MB），之后被 Service Worker 缓存，离线也能用。

## 部署（Cloudflare Pages，免费）

1. 运行 `python tools/make_dist.py` 生成 `dist/`（index.html、sw.js、manifest.webmanifest、icons/、vendor/）。
2. 打开 https://dash.cloudflare.com/ → Workers & Pages → Create → Pages → **Upload assets**。
3. 项目名填 `exam-pwa`，把 `dist/` 里的**全部文件**（保持 `icons/`、`vendor/` 子目录）拖进上传框，点 Deploy。
4. 得到 `https://exam-pwa.pages.dev` 一类网址；以后改完代码重新构建、重新上传即可覆盖（网址不变）。

有 API Token 时可以不走网页：`python tools/deploy_pages.py --token <Token> --project exam-pwa`。

急着用但不想注册账号时，本机跑 `tools\start_all.ps1` 会同时起本地服务和 Cloudflare 免账号隧道，把当前网址写进 `当前网址.txt`（地址每次重启会变）。

## 说明与边界

- API Key 只保存在 iPad Safari 的 localStorage，不上传任何服务器；请求由浏览器直发往你选定的服务商。
- 各服务商的 CORS、免费额度可能变；失效时在「设置 → 服务商」里切换即可，不用改代码。
- 免费模型（Qwen2.5-VL / Nemotron VL）的中文释义质量略弱于 DeepSeek，偶尔会有释义偏差。
- 「核心词频度」依据官方《英语四级核心词》《英语六级核心词》两本词表（3239 词，已离线内嵌）+ Google 10000 通用词前 6000 名兜底，分「四级核心 / 六级核心 / 基础词 / 超纲」四档；**它是考纲分级，不是 2021–2025 真题逐篇统计的次数**，本工具没有真题语料。
- `.doc`（老格式）不支持，请另存为 `.docx`；扫描件转写质量取决于照片清晰度。
