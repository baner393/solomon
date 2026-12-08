# Solomon 系统部署手册

> 以 [Hermes Agent](https://github.com/NousResearch/hermes-agent) 为底层框架的个人知识库与学习系统。
> 一条 B 站链接进去，出来一份带识图配图的五层知识库笔记 + 可问答、可追溯、多路线自动沉淀的个人知识体系。

---

## 0. 环境准备（含 WSL 安装）

solomon 完整系统（含 hermes 网关与渠道）运行在 **Linux 环境**。Windows 用户需要先装 WSL2。

### 0.1 判断你的环境

- **Linux 用户**：跳过本节，直接进 §2。
- **Windows 用户**：打开 PowerShell（普通权限即可）执行 `wsl --status`：
  - 显示版本信息且默认版本为 2 → 已有 WSL，进 0.3；
  - 提示「未安装」/ 命令不存在 → 按 0.2 安装。

### 0.2 安装 WSL2（Windows 10 2004+ / Windows 11）

以**管理员身份**打开 PowerShell，执行：

```powershell
wsl --install -d Ubuntu-22.04      # 一键安装 WSL2 + Ubuntu 22.04
# wsl --list --online              # （可选）查看全部可安装发行版
```

安装完成后**重启电脑**，Ubuntu 首次启动会让你创建 Linux 用户名和密码（与 Windows 账户无关，记住密码即可，后面 sudo 要用）。

确认 WSL2 生效（版本列应为 2）：

```powershell
wsl -l -v
#   NAME            STATE           VERSION
# * Ubuntu-22.04    Running         2
```

> 若 VERSION 是 1：管理员 PowerShell 执行 `wsl --set-version Ubuntu-22.04 2`。

### 0.3 WSL 内基础工具

进入 WSL（开始菜单点 Ubuntu，或任意终端执行 `wsl`），安装基础工具：

```bash
sudo apt update && sudo apt install -y git curl ffmpeg pipx
pipx ensurepath && source ~/.bashrc
```

Python 3.14（管线生产验证版本；≥3.10 亦可跑）：

```bash
sudo add-apt-repository -y ppa:deadsnakes/ppa && sudo apt install -y python3.13 python3.13-venv
# 或用 uv：curl -LsSf https://astral.sh/uv/install.sh | sh && uv python install 3.13
```

> 💡 **PEP 668 提醒（Ubuntu 23.04+）**：直接 `pip install` 会报 `externally-managed-environment`。
> 一律用 venv（路线 A：`python3 -m venv .venv && source .venv/bin/activate`）或 pipx/uv——
> **不要**用 `--break-system-packages` 硬装进系统。

> 💡 **把项目放进 WSL 自己的文件系统**（如 `~/solomon`），不要放 `/mnt/c/...`——
> 跨文件系统 IO 慢 5-10 倍，且部分文件监听/权限行为不一致。

### 0.4 路线选择

| 路线 | 内容 | 适合 |
|---|---|---|
| **A. 核心 CLI** | `pip install -e .` + `.env` 配 LLM 端点 → `solomon ingest/ask`（见 [README 快速开始](README.md)） | 只要个人知识库 + 命令行问答 |
| **B. 核心 + 聊天网关** | 路线 A 之上加 hermes 网关：QQ/飞书/微信 @ 机器人、确定性路由、会话续接、图文回复、学习路线自动沉淀、vault 自动备份（本文档 §3 起） | 要在聊天软件里用机器人 |
| **知识湖网页展示（独立部署）** | 使用 `main` 分支的 `lake/` 单独预览或托管，见[知识湖部署说明](https://github.com/baner393/solomon/blob/main/lake/README.md) | 想在浏览器里展示示例资料或自己整理的资料 |

路线 A 和 B 都不会启动知识湖。知识湖默认使用示例资料，不会自动读取 Obsidian Vault。

路线 B 已含路线 A 的全部能力。**不要试图用裸装 hermes 拼装路线 B**——路由/续接/发图功能
在锁定版本 + 补丁里（§4.1），版本不对整条链路残缺。

---

## 1. 系统总览

```
消息渠道（QQ/飞书/微信/邮件）            ← 凭据自备
        │
        ▼
┌─ coordinator 网关（常驻）─────────────────────┐
│  确定性路由补丁（不经 LLM）：                 │
│  @help / 入库 / 删除 / 记住 / 清理缓存 /     │
│  临时读取 / 转正 / @@默认路由 / 问答路由      │
└──────────┬───────────────────────────────────┘
           │ hermes chat -Q --resume（会话续接）
   ┌───────┴────────┐        ┌──────────────────┐
   │ solomon 问答    │        │ newsolomon 入库   │
   │ query_kb.py    │        │ ingest.py 管线    │
   │ 学习路线记忆     │        │ 下载→转写→识图→   │
   └───────┬────────┘        │ 笔记→五层→入库    │
           │                 └────────┬─────────┘
           ▼                          ▼
   ┌─────────────────────────────────────┐
   │ Obsidian vault（知识库，git 管理）    │
   │ + FTS5 检索索引 + GitHub 私有备份     │
   └─────────────────────────────────────┘
```

**核心能力**：视频/网页/文档入库（图文结合五层笔记）· 知识问答（图文引用）· 学习路线多文件自动沉淀 · 个人档案自增长 · vault 自动备份 · 全渠道消息路由

**组成仓库**：
| 仓库 | 内容 | 是否必需 |
|---|---|---|
| [baner393/solomon](https://github.com/baner393/solomon) | 管线代码 + profiles 模板 + 网关补丁 + 本文档 | ✅ |
| [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) | 底层框架（锁定 `v2026.9.7` + 1 个补丁） | ✅ |
| Obsidian vault | 你的知识库数据（git 管理） | ✅（自建） |
| SenseNova 代理 | LLM 端点（或换任意 OpenAI 兼容端点） | ✅（或用其他） |

---

## 2. 前置要求

- **WSL2 (Ubuntu 22.04+) 或 Linux + systemd**
- **Python 3.13**（推荐，一套通吃：hermes 锁版 v2026.9.7 声明 `requires-python >=3.11,<3.14`——**3.14 装 hermes 会被 pip 硬拒**；solomon 管线兼容 >=3.11。Ubuntu 用 deadsnakes PPA 或 `uv python install 3.13`）
- `pipx`、`git`、`curl`、`ffmpeg`、`node`（≥18）
- LLM：SenseNova API Key（[申请](https://console.sensecore.cn)）或任意 OpenAI 兼容端点
- 可选：7890 HTTP 代理（视频下载/YouTube）、QQ 机器人/飞书应用凭据

## 3. 快速安装

```bash
git clone https://github.com/baner393/solomon.git ~/solomon
cd ~/solomon
bash install.sh          # 交互式；SKIP_INTERACTIVE=1 bash install.sh 全默认
```

脚本做 7 件事：环境检查 → 克隆 → hermes-agent 锁版本+打补丁 → Python 包 → profiles 骨架 → SenseNova 代理（可选）→ 验证。**装完必须回到「§5 配置」填凭据**。

## 4. 手动安装（分步）

### 4.1 hermes-agent + 路由补丁

```bash
git clone --filter=blob:none https://github.com/NousResearch/hermes-agent.git ~/.local/src/hermes-agent
cd ~/.local/src/hermes-agent
git fetch --tags origin main && git checkout tags/v2026.9.7
git apply ~/solomon/patches/gateway-route-patch.diff   # 979 行，3 文件，零冲突（对 v2026.9.7）
pipx install --python python3.13 -e ~/.local/src/hermes-agent   # hermes 必须 <3.14
```

> **为什么锁 v2026.9.7**：补丁基于该版本源码（上游更新极快，v0.21.5 起架构大改）。
> 补丁内容：确定性 @/@@ 路由、入库参数剥离、会话续接恢复（死锁清锁+重试）、
> QQ/飞书/微信渠道 MEDIA 图片投递、飞书 @mention 兼容。

### 4.2 solomon 包

```bash
git clone https://github.com/baner393/solomon.git ~/solomon
pip3.14 install -e ~/solomon        # 提供 solomon CLI
```

### 4.3 profiles（三个 agent 人格）

```bash
mkdir -p ~/.hermes/profiles/{coordinator,solomon,newsolomon}
cp ~/solomon/profiles/coordinator/{SOUL.md,config.yaml.example} ~/.hermes/profiles/coordinator/
mv ~/.hermes/profiles/coordinator/config.yaml.example ~/.hermes/profiles/coordinator/config.yaml
cp ~/solomon/profiles/solomon/SOUL.md ~/.hermes/profiles/solomon/SOUL.md
cp ~/solomon/profiles/solomon/config.yaml.example ~/.hermes/profiles/solomon/config.yaml
mv ~/.hermes/profiles/solomon/config.yaml.example ~/.hermes/profiles/solomon/config.yaml
cp ~/solomon/profiles/newsolomon/SOUL.md ~/.hermes/profiles/newsolomon/SOUL.md
cp ~/solomon/profiles/env.example ~/.hermes/profiles/{coordinator,solomon,newsolomon}/.env
```

### 4.4 LLM 代理（SenseNova 4Key 轮换）

```bash
cd ~/solomon/scripts/sensenova-proxy
# 编辑三个 .js 顶部 API_KEYS 数组，填入你的 Key
node sensenova-proxy.js &            # 3456 通用池
node sensenova-flashlite-proxy.js &  # 3458 flash-lite 池
curl http://127.0.0.1:3456/health    # 验证
```

建议配 systemd user service 常驻（见 `scripts/sensenova-proxy/README.md`）。
**不用 SenseNova？** 把 `config.yaml` 的 `providers` 段改成任意 OpenAI 兼容端点即可（`docs/llm-endpoint.md`）。

### 4.5 转写模型（视频入库需要）

```bash
mkdir -p ~/models && cd ~/models
# sherpa-onnx SenseVoice int8（~250MB，中文 SOTA，CPU 高效无 torch）
curl -L -o sv.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17.tar.bz2
tar xzf sv.tar.bz2 && mv sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17 sherpa-onnx-sense-voice
```

> **没有这个模型也能用**：B 站视频大多有 AI 字幕（直接抓取，不需要本地转写）。
> 只有「无 CC 且无 ASR 字幕」的视频才回落本地转写——届时装上模型即可，管线自动探测。

### 4.6 网关常驻（systemd user service）

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/hermes-gateway.service <<UNIT
[Unit]
Description=Solomon coordinator gateway
[Service]
ExecStart=%h/.local/bin/hermes --profile coordinator gateway run
Restart=always
[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload && systemctl --user enable --now hermes-gateway
journalctl --user -u hermes-gateway -f    # 看渠道连接日志
```

## 5. 配置详解

> 💻 **小白优先用图形向导**：`solomon config`（浏览器界面，纯 stdlib 零依赖）——
> 自动检测运行环境（Windows/WSL/云），LLM 端点、知识库存放位置（支持 Windows 盘符 /
> WSL 挂载 / 云服务器路径，自动做跨平台转换提示）、渠道凭据、代理，一键写入各 profile 的
> `.env`（幂等：保留既有键，空值删除）。云服务器：`solomon config --host 0.0.0.0 --port 9000`。
> 下面表格是向导背后的键名全集，供手动配置/排查用。

每个 profile 的 `.env`（键名全集见 `profiles/env.example`）：

| 键 | 说明 | 必填 |
|---|---|---|
| `SOLOMON_VAULT` | 知识库根目录（自动 git init） | ✅ |
| `WORK_ROOT` | 视频处理工作目录 | ✅ |
| `SOLOMON_LOCATE_ROOTS` | 文件自动定位搜索根 | 建议 |
| `QQ_APP_ID/CLIENT_SECRET` | QQ 机器人凭据 | 用 QQ 则必填 |
| `FEISHU_APP_ID/APP_SECRET` | 飞书应用凭据 | 用飞书则必填 |
| `HTTP_PROXY/HTTPS_PROXY` | 下载代理 | 建议 |

`config.yaml`：模型 provider 指向本地代理端口；渠道开关在 `gateway.platforms`。

**知识库初始化**：`SOLOMON_VAULT=<你的库路径> solomon init`

## 6. 渠道接入

凭据自行申请：QQ 机器人（q.qq.com 开放平台）、飞书自建应用（open.feishu.cn，需开机器人能力+事件订阅）。
填入 `.env` → `gateway.platforms.<渠道>.enabled: true` → 重启网关。接手者的渠道凭据与部署者无关，配自己的即可。

**QQ 机器人**（官方 API，WebSocket 接入，无需公网）：
1. [q.qq.com](https://q.qq.com) 注册开发者 → 创建机器人 → 拿 `AppID`/`AppSecret`（.env 的 `QQ_APP_ID`/`QQ_CLIENT_SECRET`）
2. **沙箱环境先测**：平台「沙箱配置」里把你的 QQ 号加为沙箱成员（正式上线需审核）
3. 消息权限：平台「机器人功能」里开通「C2C 单聊/群聊」消息能力
4. .env 填好 → `gateway.platforms.qqbot.enabled: true` → 重启网关 → 沙箱群里发 `@help`

**飞书**（WSS 长连接，无需公网服务器）：
1. [open.feishu.cn](https://open.feishu.cn) 创建企业自建应用 → 凭据页拿 `App ID`/`App Secret`
2. 权限：开「接收群聊@机器人消息」「读取用户发给机器人的单聊消息」；事件订阅选「**使用长连接接收事件**」（免公网回调）
3. .env 填 `FEISHU_APP_ID/APP_SECRET` → `gateway.platforms.feishu.enabled: true` → 重启 → 私聊或群里 @ 发 `@help`

## 7. 启动与验证

```bash
# 网关（常驻；建议 systemd user service）
hermes --profile coordinator gateway run

# 验证清单（逐项通过 = 部署成功）
solomon doctor                                      # ① 环境自检全绿
curl http://127.0.0.1:3456/health                   # ② LLM 代理健康
hermes --profile solomon chat -Q -q "你是谁"          # ③ 问答 agent 回应（带喵）
solomon ingest "https://www.bilibili.com/video/BVxxx"  # ④ 真实入库一个短视频（EXIT=0 + vault 出现五层页）
hermes --profile solomon chat -Q -q "刚入库的视频讲了什么"  # ⑤ 问答命中新内容
```

## 8. 日常使用（发给网关的命令）

```
@help                          # 全部命令清单（永远最新）
@newsolomon 入库 <URL|文件>      # 入库（--images 图文版 / --force 重跑 / 末尾「全部入库」「前3集」批量）
@solomon <问题>                # 知识库问答（自动引用资料截图）
@newsolomon 临时读取 <URL>       # 不入库先看（--fast 快速）
@newsolomon 转正 <标题>          # 临时区 → 正式入库
@newsolomon 删除 <标题>          # 预览→「确认删除」执行
@newsolomon 记住：xxx           # 个人档案
@newsolomon 清理缓存            # 中间产物清理
@@solomon                      # 本会话默认路由（免 @）
```

## 8.5 @help 帮助路由（重要，先读）

**每个部署都必须知道：`@help` 是系统的「使用入口」**——任何消息进网关先过
**确定性路由链**（`help → confirm → 默认路由 → delete → remember → clean → ingest → peek → promote`），
`@help` / `@newsolomon 帮助` / `@solomon 帮助` 排在**第一位**，不经过任何 LLM/agent，
直接返回全量命令手册（实时同步网关实现）。

- **用户不确定怎么用 → 先发 `@help`**：命令清单、可抄示例、两步确认格式、FAQ 全在里面
- **新增能力必须同步 help**：本手册由网关路由源码维护（`gateway/run_inbound.py` 的 `_HELP_TEXT`），
  改 help = 改源码 + 重生成补丁（`patches/gateway-route-patch.diff`，从基点 `2237be3` diff）+ 重启网关
- **它拦截在 LLM 之前**：帮助请求不会丢给 agent 自由发挥（LLM 路由不可靠，九·一〇教训），
  确定性返回才能保证「每次都是同一份准确手册」
- 当前支持命令（完整清单以 `@help` 返回为准）：入库（视频/文件/网页/**飞书文档**/文本/名称）、
  临时读取/转正/清理缓存、删除（两步确认）、记住（个人档案）、问答与 @@ 默认路由

## 9. 维护

### 内建定时任务（gateway cron，`hermes cron list`）
- vault 知识库每日同步 GitHub（需给 vault 加 origin remote）
- 学习路线每日自动沉淀（会话库 → `memories/roadmaps/`）

### 更新与补丁重放
hermes-agent 升级会**覆盖补丁**。流程：`git fetch && git checkout <新tag>` →
`git apply --check ~/solomon/patches/gateway-route-patch.diff`（冲突则手工重放）→ 应用 → 重启网关。
solomon 管线更新：`git -C ~/solomon pull`（补丁与管线解耦，互不影响）。

### 辅助方案：LLM 能对话但不能识图

**症状**：`solomon doctor` 全绿、问答正常，但 `--images` 入库时识图全部 `❌ 识图失败`。

**原因**：solomon 默认用端点原生视觉（图片 base64 → OpenAI `image_url` 格式）。部分端点
不接受 base64 data URL（只收公网图片 URL），或所选模型没有视觉能力。

**方案 A（推荐）**：换支持标准 OpenAI 视觉格式的端点/模型（如 SenseNova 视觉系列、
GPT-4o 系、Qwen-VL 系）。

**方案 B**：切换「图床上传 → 公网 URL」备选线路（仓库自带脚本，需 node ≥18 + curl）：

```bash
# .env 追加一行（指向仓库内脚本），solomon 识图自动改走该脚本：
FAST_VISION_JS=~/solomon/scripts/fast-vision.js
```

脚本行为：本地图片先上传到公共图床换取公网 URL，再以 `image_url` 传给端点。
kimi 系模型自动改走 base64 直传（官方仅支持 base64）；其他模型可加 `--direct` 强制 base64。
端点/密钥与主管线同源（读同一份 `.env` 的 `LLM_BASE_URL`/`LLM_API_KEY`）。
独立测试：`node ~/solomon/scripts/fast-vision.js -p "图里有什么" <图片路径>`。

**注意**：图床上传会把图片发到公共图床（uguu.se / temp.sh，短时效）——**敏感图片不要走方案 B**。

### 备份
vault 是 git 仓库：加 `origin remote` 后系统自动推送（事件驱动 + 每日兜底）。

## 10. 故障排查（高频坑速查）

| 症状 | 原因 | 解法 |
|---|---|---|
| `hermes -C` 看到 wrong 仓库提交 | 启动环境 `GIT_DIR=` 空串污染 | 脚本头部 `unset GIT_DIR GIT_WORK_TREE`，**禁用** `GIT_DIR= git ...` 前缀 |
| 查询 0 命中 | FTS 索引过期 | `solomon index build` |
| 问答超时 | LLM 上游挂流 | 代理 `/health` 看 key 状态；网关有 fresh 兜底，重发一次 |
| 「solomon 无输出」 | resume 撞死进程锁 | 网关已带清锁自愈；仍见则删 state.db 的 `session_turn_leases` 行 |
| 入库静默无推送 | 管线崩溃 | 查 `/tmp/ingest_stderr_*.log`（强制留痕设计） |
| 微信/QQ 收不到回复 | 渠道凭据/DNS | `resolv.conf` 固定公共 DNS + wsl.conf `generateResolvConf=false` |

完整事故史与运维红线：原部署者的 `infra/HANDOFF.md`（未开源，坑已泛化进本文档）。

## 11. 已知限制

- hermes-agent 锁定 v2026.9.7（上游更新快，跨大版本需重放补丁）
- 转写仅 sherpa-onnx 路线（GPU/torch 栈在 4GB WSL 会 OOM，设计如此）
- 飞书/邮件入库管线未接（需凭据），PPTX/网页/文档已支持

## 普通对话工具集成

生产部署使用 Hermes 数据根目录内的 infra/plugins/solomon-tools 插件，在各 Profile 的 plugins/solomon-tools 建立链接。各 Profile 的 config.yaml 在 plugins.enabled 中启用 solomon-tools，在 toolsets 中启用 solomon_tools。工具通过 Hermes PluginContext 注册，复用现有程序执行能力。

网关兼容改动位于 gateway/run_inbound.py。Profile 子进程接收 task-local 会话来源，返回时重新读取默认角色状态。恢复或升级该部署时，一并核对插件目录、Profile 配置及这两处兼容改动。

执行回执由 post_tool_call 和 transform_llm_output 钩子生成。部署后可用“看看有哪些缓存可以清，只预览”验收，核对真实工具事件及最终回执。知识处理任务通过 solomon_task_status 查询，代码任务通过 process 查询。完整能力及当次验证范围见 [项目变更记录](docs/CHANGELOG.md)。

Solomon 自身可以登记为项目。来源建议包含 README.md、DEPLOY.md、docs/architecture.md 和 docs/CHANGELOG.md。更新来源文档后执行 solomon repo-update Solomon，或发送 @更新仓库 Solomon。运行时登记、快照和索引存储于 vault/.kb，迁移时需要将这些运行配置一并迁移。

### 抖音抓取会话配置

元数据及下载阶段支持 DOUYIN_COOKIES_FILE，值为本机 Netscape 格式 Cookie 文件的绝对路径。也可用 DOUYIN_COOKIES_FROM_BROWSER 指定 yt-dlp 支持的浏览器来源。两者同时设置时优先读取文件。将配置放进实际执行进程的环境，渠道入口需加载相应 Profile 的环境配置。抖音使用直连，失败时应检查原始元数据错误。HTTP 403 或 Fresh cookies 提示需实际验证会话有效性，2026-11-25 的测试链接在新版下载器直连时仍失败，已有 Chromium 会话自动读取也未成功。


### 抖音下载会话与接口适配（2026-11-25）

抖音请求通过仓库内的 yt-dlp 插件补齐 UIFID 和请求签名，复用 yt-dlp 的视频格式解析。元数据、下载及字幕都从 ingest.py 的共用入口加载插件，固定路由和原生工具自动使用该入口，无需重启网关。插件仅用于抖音域名，不修改全局 yt-dlp。

Cookie 来源优先级：显式 DOUYIN_COOKIES_FILE、显式 DOUYIN_COOKIES_FROM_BROWSER、缓存目录下 solomon-private/douyin.cookies.txt。缓存根使用 XDG_CACHE_HOME，缺省为 ~/.cache。文件使用 Netscape 格式，保持仅本用户可读，勿放进知识库或 Git。Cookie 过期需要更新授权会话；仅复制 Cookie 不能修复缺少接口请求参数的问题。缺少 UIFID、接口未返回视频或返回 ID 不符时中止，避免误入库。

适配依据及来源见 src/solomon/pipeline/ytdlp_plugins/README.md。离线回归运行：python3 tests/test_douyin_session.py（该 Python 需可导入 yt_dlp）。真实验收必须另外检查目标 ID、媒体视频流、正式知识页和检索索引；离线测试不代表远程接口可用。


### 小内存WSL下的转写与网关共存（2026-11-25）

本机曾在4GB内存限制、交换空间耗尽时，因转写子进程OOM导致网关一起退出。当前默认将音频严格切成不超过30秒的片段、2个模型线程；时长未知或切片失败时明确失败。经ingest入口启动的主转写和Whisper兜底现使用下节的自适应资源调度器，按余量排队或并行。调度状态位于缓存根（XDG_CACHE_HOME或~/.cache）下solomon/asr-admission.json，短临界区锁为asr-admission.lock。运行中不要删除状态或锁文件来绕过队列。等位期间每30秒写进度，最长等待1800秒。直接执行transcribe_cli.py不经过ingest的调度包装。

本机coordinator用户服务另有drop-in：~/.config/systemd/user/hermes-gateway-coordinator.service.d/30-worker-oom-policy.conf，内容为[Service]下OOMPolicy=continue。写入后执行systemctl --user daemon-reload并用systemctl --user show hermes-gateway-coordinator.service -p OOMPolicy核对。这样子任务OOM不会因原stop策略连带关闭网关；网关主进程自身退出仍由既有Restart策略恢复。这不等同于给整个WSL增加内存，也不能完全防止内核直接选中网关，应结合分块和排队控制工作集。

验收：同一8分钟音频显式使用sherpa主引擎，17块/约29秒转写，最大RSS约468MiB，网关PID与重启次数保持不变。后续模型或分块长度变更，需重新做真实音频负载验收，不能只以转写模块可导入或Whisper兜底成功作为主引擎稳定的证明。


### 按设备余量自适应调度转写（2026-11-25，当前实现）

原先为处理OOM而设置的固定串行已被asr_scheduler.py替代。只在主转写和Whisper兜底启动前申请资源，下载、远程LLM和其他阶段不占转写名额。保留30秒分块、默认2线程和coordinator的OOMPolicy=continue。

调度读取Linux MemAvailable、MemTotal、CPU亲和性，并叠加cgroup v2当前层及祖先层的memory.max/current、cpu.max限额。内存保留量默认max(768MiB,有效内存限额的20%)，每个任务预算700MiB，默认最多2个任务；同时校验CPU配额（主转写按2线程，Whisper兜底按4线程计费）。CPU负载高时不再增加第二个任务。新模型获准后至少留出5秒启动缓冲，再决定是否增加任务。

已批准但尚未实际占用的内存继续计入预留：剩余预算=当前可用内存-系统保留量-sum(max(任务预算-当前任务进程树RSS,0))，避免多进程重复使用同一份余量；当前RSS已包含在MemAvailable扣除量中，不再重复扣除。任务运行中资源变紧只阻止新任务，不强行终止已有任务。

可通过环境变量调整：SOLOMON_ASR_MAX_PARALLEL（默认2）、SOLOMON_ASR_JOB_MEMORY_MB（默认700，单位MiB）、SOLOMON_ASR_RESERVE_MB（留空使用上述规则）、SOLOMON_ASR_START_INTERVAL（默认5秒）。设MAX_PARALLEL=1可保守运行；提高并发上限后仍受内存、CPU检查约束。修改配置后需让启动任务的进程获得新环境；本次新默认由每次入库子进程直接读取，无需重启网关。

跨进程使用标准flock保护短临界区，原子替换缓存下solomon/asr-admission.json。租约由PID、启动时间和系统boot ID标识。调度助手获准后exec模型，保留相同PID；即使调用方退出而模型尚在，名额仍被计算。完成、崩溃、超时或系统重启后的失效名额在下次申请时自动剔除。损坏状态或非法数值拒绝放行，不静默清空。过渡期间也会尊重旧transcription.lock上的活动任务。

调度日志写出放行/排队原因，并在排队期间每30秒更新进度文件。排队超时返回75且未启动模型。该机制属于资源预算准入，并非硬内存隔离，也没有实现显存调度或模型峰值自动学习；默认预算针对当前CPU转写模型，切换更大模型或显式GPU引擎应重新测量预算。直接调用transcribe_cli.py仍绕过ingest包装，应通过入库入口或显式asr_scheduler.py包装运行。

测试：tests/test_asr_scheduler.py覆盖充足资源双并发、低内存排队、启动预留、RSS不重复扣除、CPU配额、cgroup祖先限制、五进程竞争、PID复用/进程死亡、exec身份、超时、损坏状态及旧锁兼容。连同原转写、抖音、输入识别和CLI回归共45项通过。两份真实8分钟音频同时提交时，本机约1717MiB可用内存，调度自动选择串行，分别约31秒和59秒返回（后者包含排队），每份覆盖至491.88秒，总耗时59秒；峰值分别约474/476MiB，网关PID及重启次数未变。充足资源下双并发由受控资源快照及真实多进程竞争测试确认，未在本机人为增大额度强行运行两份模型。


### 搜索网络与跨设备部署（2026-11-26）

通用搜索代码沿用环境变量配置，不内置个人代理地址。无代理设备无需设置HTTP_PROXY/HTTPS_PROXY/ALL_PROXY；有代理时使用设备实际支持的协议、主机和端口，HTTP代理也可承载HTTPS目标。远程服务器/容器中的localhost表示该环境自身，不代表个人电脑。切换主机应重新配置，而不是照搬本机.env。代理含认证时属于密钥，勿提交Git。

避免在同一.env重复定义同一代理变量，并检查大小写变量及父进程继承环境是否冲突。SOCKS是可选配置，选择SOCKS时应在实际运行Hermes的Python环境安装requests[socks]（若其他客户端使用SOCKS，也安装其对应依赖），不得用代码擅自改写其他用户选择的代理协议或在故障时绕过代理。代理变化需要让启动网关/任务的进程重新获得环境。

本次修复作为两个补丁保存在patches：hermes-search-resilience-20261126.diff作用于Hermes源码，solomon-peek-validation-20261126.diff作用于Hermes数据目录。先在相应根目录使用git apply --check检查兼容，再应用；升级Hermes后重新检查，不能假定跨版本无冲突。不要复制诊断目录或本机私有.env。使用Hermes Python运行patches/tests/test_search_resilience.py验证重试、备用切换和输入校验；SOLOMON_TOOLS_PLUGIN_PATH可指定工具插件安装位置。

DDGS最多对连接错误进行一次重试，之后使用既有备用服务；备用服务支持连接/格式/服务端故障切换，查询错误不盲目重试。当前实测备用Exa可接替DDGS TLS错误，但免费上游可用性仍会变化，重要任务需查看真实工具状态。临时读取仍仅支持视频链接/名称，不支持将普通网页直接传入，输入不支持时不创建后台任务。


### YouTube运行时与EJS（2026-11-26）

安装依赖使用yt-dlp[default]，确保EJS脚本与下载器版本匹配。YouTube需要Deno>=2.3或Node>=22；代码自动探测PATH中的受支持运行时，Deno优先。可通过SOLOMON_YTDLP_JS_RUNTIME指定例如node或node:/path/to/node（Windows可用node:C:/Portable/node.exe），显式设置无效时清晰报错。不会在运行时自动安装软件或下载脚本。

可用SOLOMON_YTDLP_PYTHON指定安装了yt-dlp[default]的Python解释器。未指定时，优先检测用户数据目录（XDG_DATA_HOME，默认~/.local/share）下solomon/ytdlp中的隔离venv；Linux使用bin/python，Windows使用Scripts/python.exe。没有专用环境则优先使用当前同时具备yt-dlp和EJS的Python，否则使用PATH上的yt-dlp。建议在自己的数据目录创建venv，再用该解释器执行-m pip install -U "yt-dlp[default]"，然后配置解释器位置。不得照搬他人电脑路径。专用解释器缺少yt-dlp或EJS时，在联网提取前报出安装提示。

YouTube的元数据、下载和字幕共用新运行时参数；清空该下载子进程的PYTHONPATH并禁用用户site，避免Hermes/转写环境污染隔离下载器。不修改代理配置，不替换系统yt-dlp，抖音等其他平台保留原调用路径及插件。原mweb重试仍保留，失败不自动等同于需要登录。video preflight显示JS运行时状态，缺失时提示仅影响YouTube，不阻断其他平台。

本机隔离安装验证为yt-dlp 2026.11.23、yt-dlp-ejs 0.8.0，自动使用已有Node22。原H8_51prUdWM、38n88LpgyeM、Ke75fWPYSlI三个失败链接均已恢复元数据和可用格式；不代表所有YouTube视频（尤其需要登录、PO Token或区域许可的内容）都已验证。


### 多语言转写、字幕验收与缓存恢复（2026-11-26）

统一入口transcribe_cli.py现由transcription_runner.py编排。语言未指定时，先使用多语言Whisper对音频前部、中部、后部各不超过20秒的片段检测语言；只接受有文字且语言置信度>=0.65的样本，一致才确认语言，否则按混合/未知处理。用户可用SOLOMON_ASR_LANGUAGE或--lang明确指定ru等Whisper语言码，优先于自动检测。

transcription_router.py只为zh/en/ja/ko/yue选择SenseVoice并提供Whisper兜底；俄语和未知/混合语言走多语言Whisper。主引擎不再把auto理解为固定SenseVoice。Whisper模型缺省small，可用SOLOMON_WHISPER_MODEL选择；设备自动探测CUDA，失败尝试CPU int8，默认2线程。显式batched引擎仍为可选，显存调度尚未实现，不能在小显存机器上盲目并行。

模型进程仍经资源调度器申请名额。统一入口考虑了语言检测也需要加载Whisper，模型预算tiny=700、base=900、small=1400、medium=2600、其他=4000MiB；用户配置的SOLOMON_ASR_JOB_MEMORY_MB只能提高这些下限。预算不足排队，不绕过容器/cgroup限制；在2GB任务配额中small加系统保留量可能无法获准，应选更小模型或使用足够资源的独立工作服务。30秒分块继续保留。

transcript_quality.py检查字幕结构、有限/有序时间戳、有效文字、重复异常、长音频文字异常少及已知俄语的文字脚本；低文字密度记为警告，不机械要求全程有字幕。纯标点直接失败。Whisper分块输出按真实片段长度限制边界时间戳并排序，避免片段padding时间戳造成越界；非有限数值拒绝。未通过验收时停止笔记生成，不再回退到统一入口之外的旧中文脚本。独立旧Whisper资产也移除了language=zh硬编码。

新转写先发布到有效字幕的原子替换流程，状态记录在transcription.json（音频SHA256、语言、引擎、模型、质量版本及结果）；当前尝试进度和失败原因在transcription-attempt.json。逐块断点保存在subtitles.json.chunks.json，音频/语言/模型身份改变时不复用，已完成块可重试复用。失败候选另存rejected文件，便于复盘，失败不覆盖此前有效字幕。

入库缓存不再只看subtitles.json存在。无效字幕、旧无字幕标记及其工作目录中的raw/notes/对齐/音频信号会移到transcription-invalid-*备份，再重新处理；原视频、音频、关键帧保留。历史无状态字幕先做质量检查，新状态额外检查音频指纹、验收版本、模型和显式语言。临时页及索引在新笔记成功后刷新，不能把已存在旧临时页当作本轮成功证据。


### 俄语修复补充验收规则

Whisper分块的checkpoint按音频SHA256、语言及模型匹配复用；需要改变分块算法/质量规则时应同步升级验收版本并检查旧断点。当前是基于文本与时间戳的确定性质量门槛，不能替代逐句人工校对或证明术语、人名全部准确。静音比例尚未做独立VAD覆盖率验收：文字密度较低会提示，明显不足则拒绝生成学习笔记。

旧缓存迁移只隔离工作目录中受错误字幕影响的派生产物，保留旧版本在transcription-invalid-*；临时库旧页在新笔记完成后才替换。直接调用转写CLI会使用同一语言/质量逻辑，但绕过ingest中的资源准入，应显式通过asr_scheduler包装或经入库工具启动。


### 知识库回答底部来源标签（2026-11-27）

Solomon原生工具solomon_query使用query_kb.py --json取得结构化answer和sources，由工具回执钩子在最终回答底部追加“📚 知识库来源”和实际知识页标题。临时区标记〔临时区〕。默认前三篇分行，其余合并一行展示标题；不输出本机绝对路径或虚构跨渠道跳转链接。来源标题包含特殊Markdown字符时转义，换行压成空格。

查询时将实际可读、位于配置vault/临时区内的页面提供给回答模型，模型返回used_source_ids；程序只接受本次真正提供的页面ID，标题/路径/范围由检索证据填写，重复ID去重。截断后未提供、缺失或越出根目录的页面不能进入来源。检索命中不等同于已引用；无证据、无实际引用或工具失败不生成来源标签。

答案与来源一起缓存，缓存身份包括问题和本次页面正文/标题/范围；缓存命中后仍用当前证据重建来源元数据。旧流式CLI及其分级查询保留；新增JSON模式在没有可读证据时明确返回无直接相关内容，不把近似索引页冒充回答来源。图文输出继续只允许真实已引用页面的配图。

插件使用pre_llm_call建立session_id+turn_id归属，post_tool_call仅收集本轮成功solomon_query结果；transform_llm_output与原工具回执共用一次追加，输出后消费并关闭当前轮次。新轮次清空旧来源，迟到回调按turn_id拒绝，不跨会话串用。需要Hermes提供turn_id的生命周期钩子；旧版本缺少该字段时来源不显示，避免猜测归属。

成功的query结果不再保留空error字段，避免Hermes对JSON文本的失败探测把成功误判为失败。SOLOMON_QUERY_SCRIPT可显式指定查询入口；否则从已有入库脚本配置推导同包query路径，Python遵循PYTHON_BIN/可用python3.14/当前解释器。新查询与来源逻辑没有新增个人目录或盘符。既有Hermes整套部署的其他历史路径配置仍需按安装文档配置。

边界：该标签是整条知识库问答选择的参考页，程序验证来源身份与本次检索关系，不证明每个结论都被原文支持，也不等同逐句事实核验。首版覆盖solomon_query；仅凭历史对话记忆回答、终端自行读取文件或其他未结构化工具不自动追溯来源。不要把完整知识页、私有路径或诊断备份放进公开仓库。


### 精简学习进度与关键节点保存（2026-11-28）

- 新增原生工具 solomon_learning_progress：list/read/save/history。关键节点保存需要真实completed回执；当前快照通常300–600字，硬上限1200字符（不是token）。目标、已讨论（最多5条）、明确验证掌握（最多3条）、待巩固（最多3条）、待回答问题和下一步分别限长；超长报错、不截断、不覆盖原有效进度。
- 当前文件在 Solomon profile 的 memories/learning-current/<路线>.md；canonical快照、历史事件、会话绑定在 memories/learning-progress.db（SQLite）。每次save替换精简当前状态、追加历史；默认read仅返回快照，history按需返回最近3条变化。旧 memories/roadmaps/*.md 原样保留为历史资料，未宣称完成全部历史迁移。
- pre_llm_call按会话恢复当前路线，只注入一条不超过1200字的快照和简短规则，不注入历史或全部路线。未绑定的新会话列最多5个路线名，按需read并在下次save绑定。完成节点/暂停/保留进度等需要实际save；post_tool_call校验同会话同轮次成功回执，漏保存时输出未确认保存提示。该检查不是语义掌握证明，模型仍须正确判断学习节点；不会把“已讨论”自动标为“已掌握”。
- 每日23:00既有cron调用roadmap_sync.py，新增 memories/.learning_watermark 按消息ID增量处理，最多30条/10000字符输入；只处理被学习钩子或save登记的会话，排除内部提炼与测试会话。首次只读最近窗口，旧聊天完整保留，较早历史需显式补录。已经处理的无关消息也推进水位线；缺失DB、模型失败、非法结果非零退出且不推进。补记基于完整精简当前状态合并，并通过更新时间避免覆盖并发即时保存。
- SOLOMON_PROFILE_HOME可显式指定目标profile；缺省兼容HERMES_HOME为根目录或profiles/<角色>目录，不再重复拼profiles/solomon。插件可用SOLOMON_LEARNING_SCRIPT覆盖模块路径，缺省从现有ingest脚本位置推导。部署wrapper支持SOLOMON_ROADMAP_SCRIPT与PYTHON_BIN；当前实例沿用Hermes Codex推理适配，INGEST_LLM_BACKEND可覆盖。内部tool-free worker设置SOLOMON_LEARNING_HOOKS=0，避免提炼被误当教学和产生递归补记。无新增个人路径或端口写入通用Python模块。
- 排障：先查实际工具回执、当前快照更新时间及每日cron输出；不要只看“cron ok”。SQLite保存成功而MD导出异常会明确报错，重试同轮次不重复追加事件。用户说只读恢复时不要求重复保存。


### 学习模式执行流程（2026-11-28）

在现有学习进度上增加持久模式、依据准备和先保存再放行回复。Skill、插件清单与安装器已进入仓库；安装、配置、上下文预算与验收见 [可检查的学习模式](docs/LEARNING-MODE.md)。原QQ会话可用“继续学习”进入新流程，无需重建聊天。

## 当前新增能力的适用范围

学习插件、来源分类、媒体处理和项目同步的当前状态及尚未验收的环境见 [项目状态](docs/PROJECT-STATUS.md)。通用 CLI 使用自己的 API 配置；只有已配置 Hermes 的部署才显式选择 `INGEST_LLM_BACKEND=hermes-codex`。旧版基础安装脚本不代表已完成全部新增插件部署，请结合 [学习模式部署说明](docs/LEARNING-MODE.md) 核验。
