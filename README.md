# 国崩音乐 Web 前端

> **AI 屑作警告！讨厌 AI 的立即退出（？）**
>
> **Warning: AI slop.** If you hate AI, please leave now (?)
>
> **本项目完全由 AI 开发，仅供作者自己自用。**
>
> **This project was developed entirely by AI and is maintained for the author's personal use.**

给 [Guobeng Music Server](https://github.com/ManaNeko-nya/guobeng-music-backend)（**2.11.0**）写的 Python Web 前端。后端一行没改，所有数据都通过后端 [`docs/API.md`](https://github.com/ManaNeko-nya/guobeng-music-backend/blob/main/docs/API.md) 的 JSON 契约读写。

- **技术栈**：Python 3.10+ · **Flask**（唯一的第三方依赖）· 原生 ES Modules / CSS，无打包步骤
- **形态**：BFF（Backend for Frontend）。浏览器只访问本服务，访问令牌不落到浏览器存储
- **默认地址**：前端 `0.0.0.0:8080`，后端 `http://127.0.0.1:8000`
- **配置文件**：根目录 `config.json`，后端地址、监听地址、端口都可改

> 上一版（Starlette + uvicorn + httpx）整体归档在 `legacy/`，仅作对照参考，新开发不再维护；该目录不随仓库发布。

---

## 为什么重写

上一版的问题不是不好看，而是**结构不对**：

| 上一版 | 这一版 |
|---|---|
| 同一个样式在多个 CSS/JS 里各写一遍 | 样式只出自 `tokens.css` + `components.css`，变量与组件类各定义一次 |
| 同一个功能在多个模块里各实现一遍 | 播放、收藏、评论、搜索、弹窗等各只有一份实现（见「消除重复」一节） |
| 大量业务逻辑写在界面里 | 业务逻辑在 `app/services/`，界面只负责渲染 |
| 后端已实现的搜索，前端又写了一套打分 | 直接用后端 `/search` 的匹配率分层，前端不再造轮子 |
| 依赖 starlette / uvicorn / httpx | 只依赖 Flask，后端调用走标准库 `urllib` |

---

## 快速开始

### 1. 启动后端

在 `guobeng-music-backend` 目录：

```bash
cargo build --release
./target/release/guobeng-music-server
```

确认 `http://127.0.0.1:8000/health` 返回 JSON。完整部署说明见[后端仓库](https://github.com/ManaNeko-nya/guobeng-music-backend)。

### 2. 安装前端依赖

```bash
python -m venv .venv

# Windows
.venv\Scripts\activate

# macOS / Linux
source .venv/bin/activate

python -m pip install -r requirements.txt
```

### 3. 启动前端

```bash
python run.py
```

打开 `http://127.0.0.1:8080`。临时改后端地址：

```bash
python run.py --backend http://127.0.0.1:9000
python run.py --port 9000
```

### 没有后端也想先看界面

仓库里带了一个标准库实现的模拟后端：

```bash
python dev/mock_backend.py --port 8000     # 账号 admin / 密码 test
python run.py --backend http://127.0.0.1:8000
```

---

## 配置

`config.json` 不入库（见 `.gitignore`），首次运行按默认值自动生成（后端指向本机 `http://127.0.0.1:8000`）；缺键自动补写，已有值不会被覆盖。
要连接自己的后端，改 `backend_url`（以及需要时的 `backend_ca_file` 等）即可。

| 键 | 默认值 | 说明 |
|---|---|---|
| `backend_url` | `http://127.0.0.1:8000` | 后端地址。误带 `/api/v1` 会自动去掉 |
| `host` | `0.0.0.0` | 前端监听地址 |
| `port` | `8080` | 前端监听端口 |
| `session_ttl_hours` | `12` | 本前端会话的绝对有效期 |
| `request_timeout_sec` | `30` | 普通 JSON 请求超时 |
| `login_timeout_sec` | `120` | 登录/注册专用超时。验密码哈希可能很慢，别用普通请求的 30 秒去卡它 |
| `media_timeout_sec` | `600` | 音频/封面转发超时 |
| `max_upload_mb` | `1024` | 上传大小上限（后端硬限制 1GB） |
| `cookie_secure` | `false` | 通过 HTTPS 反代访问时设为 `true` |
| `trusted_proxies` | `[]` | 只有列出的代理 IP/CIDR 才采信 `X-Forwarded-For` |
| `open_browser` | `false` | 启动后自动打开浏览器 |
| `backend_ca_file` | `""` | 自签 CA 证书路径（PEM/DER 均可）；留空则用系统信任库 |
| `backend_verify_ssl` | `true` | 校验后端证书。仅自有内网后端可设 `false` |

命令行覆盖优先于配置文件：`--backend`、`--host`、`--port`、`--open-browser`、`--config`。
环境变量：`MW_BACKEND_URL`、`MW_HOST`、`MW_PORT`、`MW_SESSION_TTL_HOURS`、`MW_LOGIN_TIMEOUT_SEC`、`MW_MAX_UPLOAD_MB` 优先级更低。

> 自签 CA 场景：Python 3.13+ 的 `ssl.create_default_context()` 默认开启 `VERIFY_X509_STRICT`，
> 要求叶证书带 Authority Key Identifier；Termux / nginx 一类的证书常缺该扩展，整条链会被判死。
> 本项目的 `build_ssl_context()` 只清掉这一个标志，签名链与主机名校验照旧。

---

## 目录结构

```
music_web/
├── run.py                  启动入口
├── config.json             首次运行自动生成（不入库；后端地址与监听配置）
├── LICENSE                 MIT 许可
├── requirements.txt        Flask（唯一的第三方依赖）
├── app/
│   ├── __init__.py         应用装配：路由、错误处理、请求钩子
│   ├── config.py           配置加载（文件 > 环境变量 > 命令行）
│   ├── errors.py           统一错误信封
│   ├── security.py         Cookie 签名、CSRF、客户端地址判定
│   ├── sessions.py         内存会话与令牌刷新锁
│   ├── client.py           后端客户端（标准库 urllib / http.client）
│   ├── services/           业务逻辑层
│   │   ├── base.py         请求上下文：令牌、刷新、401 重试只实现一次
│   │   ├── accounts.py     登录、注册、资料、密码
│   │   ├── library.py      艺人 / 专辑 / 歌曲 / 歌词
│   │   ├── search.py       统一搜索
│   │   ├── community.py    评论 / 收藏 / 播放历史
│   │   ├── uploads.py      封面、头像、专辑新曲、换源
│   │   └── media.py        媒体转发与签名链接
│   ├── api/                蓝图层：只做参数搬运与响应封装
│   │   ├── accounts.py  library.py  community.py
│   │   └── uploads.py    media.py    system.py
│   └── static/
│       ├── index.html
│       ├── css/
│       │   ├── tokens.css       设计令牌（全局唯一样式来源）
│       │   ├── base.css         重置与排版
│       │   ├── components.css   通用组件（全局唯一样式来源）
│       │   └── layout.css       外壳布局与页面骨架
│       └── js/
│           ├── api.js         唯一 HTTP 入口
│           ├── store.js       全局状态与事件总线
│           ├── dom.js         默认转义的模板与 DOM 工具
│           ├── icons.js       图标集
│           ├── format.js      时间 / 日期 / 大小等格式化
│           ├── components.js  通用展示组件（卡片、曲目行、空状态…）
│           ├── ui.js          弹窗 / 提示 / 菜单 / 错误处理
│           ├── dialogs.js     业务弹窗（选艺人、编辑专辑、上传…）
│           ├── player.js      播放核心
│           ├── lyrics.js      LRC 解析与高亮
│           ├── tracklist.js   曲目列表交互
│           ├── session.js     登录态刷新
│           ├── theme.js       暗色 / 亮色 / 自动主题初始化（head 内同步脚本）
│           ├── fullscreen.js  全局播放卡片与无缝动画
│           ├── app.js         路由与应用外壳
│           └── views/         各页面
├── dev/                     本地自测工具（不属于运行时）
│   ├── mock_backend.py      模拟后端
│   ├── smoke_test.py        接口冒烟测试
│   └── check_frontend.py    前端语法与 import/export 检查
└── legacy/                  上一版实现（归档，不随仓库发布）
```

---

## 消除重复：每件事只有一份实现

| 能力 | 唯一实现位置 | 谁在用 |
|---|---|---|
| 样式变量、按钮、卡片、面板、表单、弹窗… | `css/tokens.css` + `css/components.css` | 所有页面 |
| 所有 HTTP 请求 | `js/api.js` | 所有视图 |
| 专辑卡、艺人卡、曲目行、空状态、骨架屏 | `js/components.js` | 所有视图 |
| 播放、队列、进度上报、播放条 | `js/player.js` | 首页、专辑页、收藏页、历史页… |
| 曲目行的播放 / 收藏 / 更多菜单 | `js/tracklist.js` | 所有含曲目的视图，含主页「继续聆听」 |
| 选艺人、选专辑、编辑专辑/歌曲/艺人、上传、换源、歌词编辑 | `js/dialogs.js` | 专辑页、艺人页、作品管理页 |
| 主题初始化与切换 | `js/theme.js` | 顶栏外观菜单（暗色 / 亮色 / 自动） |
| 全局播放卡片、展开收起动画、歌词 | `js/fullscreen.js` | 播放条专辑封面 |
| 令牌刷新、401 重试 | `services/base.py` 的 `ctx.call()` | 所有后端调用 |
| 字段归一化（`artists`、`tags`、分页结构…） | `services/library.py` | 所有返回曲库数据的接口 |

---

## 适配后端 2.11.0 的改动

这一版按最新的 [后端 `docs/API.md`](https://github.com/ManaNeko-nya/guobeng-music-backend/blob/main/docs/API.md) 重写了后端对接部分：

1. **统一搜索** —— 后端新增 `GET /api/v1/search`，自带匹配率分层（标题率 ≥60% / 次要率 ≥50% / ≥10% 低匹配）
   与「歌曲标签 ∪ 所属专辑标签」的标签继承。前端删掉了旧版自研的 `app/search.py` 打分逻辑，
   改为直接透传后端结果，`/api/search?scope=track|album|artist`。

2. **媒体签名链接** —— 后端支持 `allow_guest=false`，此时媒体需要 Bearer 令牌或 `exp`/`sig` 短期签名。
   BFF 的 `/api/media/*` 一律带上会话令牌转发，并新增 `POST /api/media/link` 与
   `POST /api/tracks/{id}/audio-link` 两个取签名链接的接口。

3. **健康检查** —— `/health` 公开时只返回 `status`，带管理员令牌才有 `version` 与 `stats`。
   启动信息里区分「正常 / 已开启登录门禁 / 不可达」三种状态，取不到版本时显示「需管理员令牌」。

4. **root 登录放开** —— 2.11.0 起 root 与普通账户一样可从任意地址登录，
   旧版界面里「root 仅允许本机登录」的提示与说明已全部移除。

5. **专辑协作艺人** —— `POST/PATCH /albums` 支持 `artist_ids`（整体替换语义），界面按此实现。

6. **其它契约细节** —— `/albums/{id}?count_view=false`、`/tracks` 默认 `created_at` 倒序、
   `/albums` 默认 `updated_at`、评论 1–1000 字、歌词 200000 字 / 10000 行、
   `/favorites/check-batch` 批量检查、`/history/album/{id}/last` 续播接口。

---

## 配色与主题

视觉基准是 **Material Design 2**（配色与三级阴影参考 `D:\projects\myhome`）。目标是**个人音乐流媒体平台**而非离线音乐库：
**默认暗色**（`#121212` 画布 / `#1E1E1E` 表面 / `#E8EAED` 文字 / `#8AB4F8` 主色），
可选亮色（`#F1F3F4` / `#FFFFFF` / `#202124` / `#1A73E8`）或自动跟随系统。
**除图片外内容区一律方角**：圆角只用于封面图（`--r-img: 4px`）与圆形图标按钮（`--r-full`）；
侧边栏选中态是贴边填充的实心方角块，没有卡片圆角与外边距。
主色 `--accent` 只出现在主按钮、选中项、标签页指示条与焦点上。
字体优先 Roboto / Noto Sans SC，字重按 MD2：标题 700、小标题与按钮 500、正文 400。

- 顶栏外观按钮提供「暗色 / 亮色 / 自动」三选一，偏好存在 `localStorage.mw_theme`。
- `static/js/theme.js` 是 **head 内同步加载的经典脚本**：CSP 为 `script-src 'self'`，不允许内联脚本，
  且必须在首帧前写好 `<html data-theme>`，否则暗色页面会先闪一下亮色。
- 首页从客户端横幅「横过来」：左侧封面、右侧标题与专辑信息、中间渐变过渡；下方依次是最近听过、随机推荐、最新歌曲，均为横向轨道。

## 功能

- **浏览**：首页（精选横幅 / 最近听过 / 随机推荐 / 最新歌曲）、曲库（专辑 / 艺人 / 歌曲二级页签）
- **搜索**：统一搜索，可切换歌曲 / 专辑 / 艺人范围
- **播放**：播放条、队列、上一首/下一首、随机、列表循环、单曲循环、进度拖动、音量、播放历史上报
- **正在播放**：全局播放卡片（常驻 DOM），点击播放条专辑封面从底部滑入，下拉或左上角箭头收起；封面正方形与歌词等高、模糊封面背景、LRC 歌词逐行高亮（支持同时间戳的原文/译文双语 LRC）、队列与播放模式。旧链接 `#/nowplaying` 会兼容打开卡片
- **专辑页**：封面、评分、发行日期、标签、简介、曲目、播放全部 / 随机播放
- **艺人页**：简介、可见专辑（含合作专辑）、参与歌曲（含合作曲）
- **收藏**：多个自建列表、列表增删改、列表内歌曲排序、红心
- **历史**：进度条、继续播放、删除单条、清空全部
- **评论**：发表、回复、删除自己的评论
- **作品管理**：新建/编辑/删除专辑与艺人，上传音频、添加外部音源、编辑歌曲与歌词、调整专辑内顺序
- **账号**：资料、头像、修改密码、公开资料页、退出全部设备
- **控制台**（管理员）：后端状态、曲库规模、全库专辑

---

## 安全设计

- **令牌不进浏览器**：access / refresh token 只存在 Python 进程内存里；浏览器只有
  `HttpOnly` + `SameSite=Lax` 的会话 cookie（随机 sid + HMAC 签名）。
- **CSRF**：所有非 GET 的 `/api/*` 请求必须带 `X-Requested-With: XMLHttpRequest`；
  已登录时还要带会话内的 `X-CSRF-Token`，并校验 `Origin` 与 `Host` 同源。
- **XSS**：前端用默认转义的模板（`dom.js` 的 `html`）拼装 DOM，后端文本不会被当成标记解析；
  CSP 禁止内联脚本，只允许 `script-src 'self'`。
- **路径**：`/api/media/*` 只接受 `/media/` 下的相对路径，拒绝 `..`、反斜杠与 CRLF。
- **代理头**：始终把真实直连地址写入 `X-Forwarded-For`，不采信浏览器自带的头；
  只有 `trusted_proxies` 里列出的代理才读 XFF 最右一跳。
- **会话**：进程重启后内存会话失效，需要重新登录（有意取舍）。
- **仓库**：不含真实后端地址、CA 证书、签名文件或本机路径；`config.json` 被 `.gitignore` 排除，首次运行自动生成默认值。

---

## 自测

```bash
# 接口冒烟测试（需要先启动前端服务）
python dev/smoke_test.py --base http://127.0.0.1:8080

# 前端语法与 import/export 对应检查
python dev/check_frontend.py

# 后端语法与未使用导入检查
python dev/check_backend.py
```

`check_frontend.py` 会用 Node 做语法校验，并逐个核对 `import { x } from './y.js'`
里的 `x` 在目标文件中确实被导出——这类低级错误在浏览器里表现为整页白屏，值得自动拦一道。

`dev/normalize_inline_styles.py` 是一次性迁移脚本：把散在 JS 里的内联 `style`
换成 `css/base.css` 里的工具类。新代码请直接使用工具类，不要再写内联样式。

---

## 已知边界

- 后端没有用户列表 / 改角色 / 禁用账户接口，前端不做绕过 API 的数据库操作。
- 未在真实后端上做过浏览器功能测试，交付前的验证是接口冒烟 + 前端静态检查。

---

## 相关仓库

- 后端：[https://github.com/ManaNeko-nya/guobeng-music-backend](https://github.com/ManaNeko-nya/guobeng-music-backend)
- 移动端：[https://github.com/ManaNeko-nya/jianyin-music](https://github.com/ManaNeko-nya/jianyin-music)

## License

以 **MIT** 协议发布，全文见 [LICENSE](LICENSE)。任何人都可以自由使用、修改、分发、商用，
无需申请授权；唯一要求是保留版权声明与许可声明，作者不承担任何担保责任。
