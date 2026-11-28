# 项目变更记录

本文件记录仓库功能与本机 Hermes 集成的已完成改动，供项目知识页增量更新读取。历史条目按发生日期保留，现行使用方式见 README 和 DEPLOY。文档中的验证日期代表当次验收。

## 2026-11-23 补齐自增长知识库的文档来源

核对发现 Solomon 已登记自身仓库，原同步来源为 README.md、DEPLOY.md 和 docs/architecture.md。近期原生工具与执行回执主要记录在 Hermes 的 infra/HANDOFF.md，来源列表没有覆盖完整历程。本次补充本文件，更新入口及集成说明，将本文件纳入 Solomon 的来源列表，并重新执行项目知识同步。

## 2026-11-22 多项目接入与长档案更新

- 为 monitor、easysoftware 登记现有知识页、本地仓库与多份 Markdown 来源。当前项目列表还包括 Solomon 和 new_sxupaper。本地来源读取工作目录中的说明文件，也会读取尚未推送的改动。
- Monitor 首次更新新增 11 条历程，更新架构和功能同步区。EasySoftware 首次更新经重试后新增 22 条历程。
- 两份原档案约 8 万字符，超过原 36000 字符上限。repo_digest.py 将完整旧页对照上限调整为 96000 字符，单次模型等待从 90 秒调整为 180 秒。差异仍按批次整理，原页参与完整对照。
- 通过去除自动同步区后与原文比较，以及逐条查询 kb_pages，确认原正文保留，新增历程和主页进入索引。重复更新返回版本一致。
- tests/test_repo_update.py 覆盖长档案完整对照，以及旧经历保留、索引失败续跑，共 2 项通过。

## 2026-11-18 工具执行回执

用户无法从自然语言回复判断是否真的执行了程序。复盘“看看有哪些缓存可以清”的会话，记录确认实际调用 solomon_clean，参数 execute=false，程序返回三项预览。

- 原生插件通过 post_tool_call 观察真实执行，通过 transform_llm_output 在模型生成完文字后附加回执。
- 回执包含工具名、状态、编号。预览、等待确认、后台启动、执行失败及完成分别标明。工具搜索与工具描述只负责发现能力。
- 回执按会话隔离，输出一次后消费。审计文件保留调用标识、时间、少量操作参数和结果哈希。
- 6 项回归测试通过，覆盖回执生成、会话隔离、跨轮不重复、后台状态、等待确认及失败。真实普通对话验收取得程序附加的 solomon_clean 预览回执。

## 2026-11-18 普通对话调用固定程序

在已有固定路由之上，生产部署通过 Hermes 原生插件注册 solomon_tools 工具集，覆盖 14 项能力。

| 工具 | 作用 |
|---|---|
| solomon_help | 查看帮助 |
| solomon_query | 联合检索正式库与临时区 |
| solomon_repo_register | 登记项目及多份来源文档 |
| solomon_repo_update | 列出项目或同步指定项目 |
| solomon_remember | 写入用户明确要求记住的事实 |
| solomon_ingest | 正式入库 |
| solomon_peek | 临时读取 |
| solomon_promote | 临时笔记转正 |
| solomon_delete | 删除预览及获批后的执行 |
| solomon_clean | 缓存清理预览及获批后的执行 |
| solomon_profile_call | 调用指定角色 |
| solomon_profile_default | 切换或取消默认角色 |
| solomon_code_task | Codex / Claude 后台代码任务 |
| solomon_task_status | 查询知识处理任务状态及输出 |

- 默认配置与现有 10 个 Profile 均启用插件，共用同一份工具实现。
- 主要复用固定路由的程序处理函数。知识任务异步返回 task_id，代码任务沿用 terminal 后台进程管理。
- 消息渠道通过已有进度脚本推送；本地无消息渠道的界面通过任务状态查询读取结果。删除及清理保留预览与用户审批。
- gateway/run_inbound.py 将 task-local 会话来源传给 Profile 子进程，包括 fresh 兜底。Profile 返回时重新读取默认角色状态，防止覆盖对话中发生的角色切换。
- 真实普通对话“帮我看一下现在登记了哪些仓库项目，只查看列表”实际触发 solomon_repo_update。写入分支、审批拒绝、任务持久化与角色切换使用隔离测试验证。
- 部署恢复需要安装 Hermes 数据目录内的 infra/plugins/solomon-tools、各 Profile 的插件启用配置及网关兼容改动。实现和本机交接入口记录在 infra/HANDOFF.md。

## 2026-11-16 知识库 GitHub 备份修复与关机补跑

- vault_git_sync.py 推送前检查远程分支与认证，提交新增和修改文件。已有未推送提交也会推送，完成后核对远端版本。
- 遇到已有暂存改动、分支冲突或访问失败返回可识别的错误状态。待审查的工作区删除由显式提交处理。
- 本机使用独立 SSH 部署密钥，密钥配置仅作用于备份 Git 命令。当次修复验收确认本地与远端提交一致，再次无变更运行正常退出。
- 每日 09:00 的 Hermes 任务继续兜底备份。周期任务支持错过时补跑一次，本机会话记录显示 09:00 的任务曾在 10:42 补跑。
- Windows 登录任务 SolomonVaultStartup 延迟约 30 秒启动 Ubuntu，允许电池供电。Ubuntu 的 coordinator 用户服务启用自启动及 linger。手动启动任务时已验证网关运行，整机重启验收当时尚未执行。

## 2026-11 项目登记与追加历程

- repo-register 将项目名、已有知识页、仓库位置及多份 Markdown 来源登记到知识库配置。
- repo-update 首次对照原知识页，随后按来源内容快照比较差异。实质进展写成独立历程页，主页的自动同步区承载当前事实和历程链接。
- 使用写入锁、待完成记录和可恢复的索引刷新处理失败重试。重复更新相同来源版本会直接返回版本一致。
- 网关提供 @登记仓库 和 @更新仓库 固定路由。登记成功与更新结果来自实际程序输出。


## 2026-11-25 抖音会话配置与完整标题删除修复

- 实际会话确认抖音 URL 7506112650645081404 在 yt-dlp 元数据阶段 HTTP 403，未开始下载。原下载器版本为 2026.06.09，隔离安装到 /tmp 的 2026.11.23 版直连同一 URL 仍报 403/Fresh cookies。该提示不能单独证明缺少登录。
- 检查已有 Linux Chromium 配置，含 8 条抖音 Cookie；新版 yt-dlp 使用 --cookies-from-browser chromium 时返回 CBC 解密格式错误。浏览器自动化工具此前确实报告缺少 Chromium 可执行文件。抖音端到端入库仍待取得可用 Cookie 后验证。
- ingest.py 增加 Douyin 专用参数接入，仅 douyin.com 及其子域使用直连，并可通过 DOUYIN_COOKIES_FILE 指向本地 Netscape Cookie 文件，或 DOUYIN_COOKIES_FROM_BROWSER 指定浏览器来源。元数据与视频下载共用该参数路径，其他平台维持原参数。配置值和 Cookie 内容应保留在本机。
- 确认用户先前已授权清理误入库的 Gank Interview 视频。发现网关会在标题完整匹配前按逗号拆分，导致分成两个不存在的标题。现优先匹配已有完整标题，再走批量分隔规则。
- 使用 kb_delete.py 精确删除该条目的知识页、raw、index/log及FTS记录；使用 clean_cache.py 精确清理其一个工作目录（约37.9MB）。工具审批在 -q 子进程仍可能返回 awaiting_confirmation，本次按核对到的既有明确授权完成清理。
- 已运行5项抖音参数配置及域名边界检查、2项带逗号标题与批量分隔检查，全部通过。


## 2026-11-25 侧边浏览器登录会话复测

- 用户确认侧边浏览器已登录抖音。重连后标签页 id=2，截图显示账号头像及 Transformer 视频页面，播放器仍在加载。
- DOM 读取连续超时，改用已有浏览器接口的截图和当前站点 CDP 会话读取。成功取得限定于 douyin.com 的 66 条 Cookie，转为 Netscape 格式存放在 ~/.cache/solomon-private/douyin.cookies.txt，Linux 执行器设为 0600。未输出或写入知识库任何 Cookie 值。
- 使用隔离安装的 yt-dlp 2026.11.23、直连、上述浏览器 Cookie 对同一 URL 7506112650645081404 重测，元数据请求仍 HTTP 403，未执行下载或生成知识笔记。不能继续将问题简单归因于未登录。当前抖音抓取适配仍未通过端到端验收。
- 重试通过已有网关的单次 no_agent 执行器运行，因为 Windows WSL 新进程入口超时。运行状态及错误在 infra/runtime/douyin-session-test-20261125/。单次任务 d0251125aa01 与测试入口脚本已移除。


## 2026-11-25 抖音详情接口拒绝原因确认（诊断完成，入库未修复）

- 同一已登录侧边浏览器可正常播放目标视频，DOM 显示时长约 491.61 秒、readyState=4。WSL 使用同一份 Cookie 对照：视频网页 HTTP 200；实际 MP4 的 1KB Range 请求直连/代理均 HTTP 206；详情 API 直连、代理及 Chrome TLS 模拟均 HTTP 403。媒体仅取样，未完整下载或生成入库笔记。
- 详情接口原始响应为 `Blocked by ArgusSecurityPlugin Uifid Not Found`。本地 Netscape 文件复核有61条有效Cookie记录（此前浏览器接口返回66条），含 UIFID/UIFID_TEMP 和 sessionid；不能将此错误解释为用户没有登录或Cookie中没有UIFID。当前 yt-dlp Douyin 提取器仅传 aweme_id，失败统一提示 Fresh cookies，缺少所需的接口请求上下文是本次明确故障点。后续参数补齐能否恢复仍需实际验证。
- 上游讨论 https://github.com/yt-dlp/yt-dlp/issues/9667 也报告相同原始拒绝与通用Cookie提示不符，提到请求参数与签名适配。属于社区诊断线索，未将其中方案直接部署。优先复用维护中的适配，或使用已授权真实浏览器请求结果作为回退；尚未完成端到端入库验收。
- 无需用户再次登录。未泄露Cookie值、签名媒体URL或修改全局审批设置。证据保存在 infra/runtime/douyin-cause-20261125/result.json 与 details.json。诊断使用的单次任务 d0251125aa02 和 douyin_cause_20261125.sh 已在完成后移除，未重启WSL。


## 2026-11-25 抖音入库修复及真实验收完成

- 复用 yt-dlp 上游 PR #17826 的已有会话请求构造方式，新增独立提取插件 src/solomon/pipeline/ytdlp_plugins/solomon/yt_dlp_plugins/extractor/solomon_douyin.py。读取授权Cookie中的UIFID，补齐查询参数和请求签名，复用原生视频格式解析，核对返回视频ID。未伪造登录Cookie或实现验证码处理。上游来源与范围见插件目录README。
- ingest.py 的共用 yt-dlp 包装器仅对真实 douyin.com 及子域加载插件，覆盖元数据、下载和字幕。Cookie优先显式文件，再显式浏览器，最后尝试XDG_CACHE_HOME（默认~/.cache）下 solomon-private/douyin.cookies.txt。当前私有会话文件自动生效，固定路由和原生工具均复用此新进程入口，无需重启网关。未升级或修改全局yt-dlp。部署方式已补充 DEPLOY.md 和 .env.example。
- 同一Cookie补齐参数的API实测HTTP200；生产yt-dlp 2026.06.09加载插件后取得正确ID7506112650645081404、标题及45个视频格式。
- 真实下载揭示另一旧缺陷：download_video把video.webp等封面作为视频候选，随后覆盖video.mp4。现只允许完整媒体文件后缀并优先video.mp4，排除图片与.part等未完成文件。已先用封面排序靠前的可复现测试确认旧逻辑失败，再修复。仅清除本轮已确认被覆盖成JPEG的错误测试文件后重新下载，未清理其他条目。
- 转写主路径原先未生成audio.wav即调用新引擎，导致缺文件后回退Whisper。现提前提取16kHz单声道音频，并确认文件存在且非空再调用新引擎；该顺序缺陷已先复现测试失败，修复后通过。本轮实际转写在修复该顺序之前已由旧Whisper兜底完成，新引擎顺序修复通过离线回归验证，未宣称已完成新引擎独立真实验收。
- 目标视频《一条视频带你搞懂Transformer》已正式入库。实测视频28109976字节，1080x1920 HEVC画面、AAC音轨，491.610998秒；生成261段字幕覆盖至491.4秒、传统笔记、raw原文和4551字符正式知识页。知识页 concepts/一条视频带你搞懂Transformer.md；原始来源保留视频ID7506112650645081404。
- postprocess完成FTS索引、index/log更新，新页面verify gate零报错；额外只读SQL核对页面记录和Transformer检索命中=1，原文来源、index链接和log条目均存在。没有将历史57项校验欠账混入本次结果。
- 新增tests/test_douyin_session.py 10项离线回归，覆盖会话请求、缺失UIFID、错误视频ID、临时UIFID、共用调用入口、域名边界、显式无效Cookie、私有缓存会话、封面覆盖和音频提取顺序。连同输入识别、转写导入及CLI检查共22项通过；生产文件语法检查通过。
- 证据位于infra/runtime/douyin-fix-20261125/，包含ingest-result.json、verification.json、media-probe.json、smoke-tests.log及修复前失败用例记录。敏感运行目录0700，Cookie不进仓库或知识库，含签名媒体地址的临时详情文件已移除。已完成后删除临时任务d0251125ff01/d0251125ff02及两个对应脚本。没有重启WSL。Cookie未来过期时仍需更新授权会话，本次仅验证此公开视频的纯文字入库。


## 2026-11-25 转写OOM导致Gateway连带重启：已修复及真实负载验证

- 用户QQ截图显示12:23、18:54、19:17附近多次Gateway shutting down。核查发现18:55:44和19:19:41内核global OOM分别杀死coordinator服务内的python3.14任务（约1486636/1559240KiB匿名RSS）；随后systemd日志明确记录该unit发生oom-kill并向网关发送SIGTERM，Restart=always拉起。不是只凭截图推断重启。
- 本机.wslconfig设置memory=4GB，诊断时Linux内存约3914MiB，1GiB交换空间已用满。coordinator有效OOMPolicy=stop、MemoryMax=infinity。主转写引擎原按300秒切片，且短音频放行阈值是chunk_sec*1.5，导致长输入模型工作集过大。上次修复音频提取后主引擎开始实际执行，暴露此潜在问题；此前验收使用旧Whisper兜底，主引擎真实负载未被验证，此次补齐。
- transcribe_cli.py改为默认30秒严格分块、默认2线程。时长未知时拒绝将整段音频直接载入模型；分块提取失败明确报错；每块解码后释放stream/输入数组。设置OMP/OPENBLAS线程缺省2，保留显式环境设置。继续使用已有ffmpeg切片机制，无新转写依赖。
- ingest.py新增_run_transcriber，主引擎与旧Whisper/长音频兜底共用Linux flock执行位（缓存根/solomon/transcription.lock），防止多份入库同时加载模型。等待期间每30秒写进度，等位上限min(单次timeout,1800秒)；退出/崩溃由内核释放锁。非POSIX维持原执行方式。
- 新增用户服务drop-in ~/.config/systemd/user/hermes-gateway-coordinator.service.d/30-worker-oom-policy.conf，设OOMPolicy=continue，daemon-reload后实测生效，防止子进程OOM触发systemd连带停止网关。保留网关主进程退出后的原自动恢复机制。未修改WSL的4GB配置，未重启网关、Windows或WSL。该策略不保证网关自身不会被内核OOM选中，资源隔离仍可后续加强。
- tests/test_transcribe_resources.py先复现分块过大、1.5倍放行、未知时长整段加载、切片失败静默跳过等4项失败，再修复。覆盖分块中断清理及真实flock竞争的串行执行，连同抖音适配/下载/音频顺序和转写导入，共17项通过。
- 使用同一份491.61秒真实音频，显式--engine sherpa重新转写，输出仅在私有诊断目录，不覆盖知识页或既有字幕。实际17块、116段、覆盖至491.88秒；模型加载2.4秒、转写28.9秒。/usr/bin/time测得最大RSS479152KiB（约468MiB），相较先前OOM任务约1.5GiB显著下降。前后网关MainPID均1302650，NRestarts均2，ActiveState=active且OOMPolicy=continue。未人为触发OOM进行压力破坏测试。
- 诊断/修复前失败用例/测试/真实负载证据保存在infra/runtime/gateway-oom-20261125/（0700），重要文件service.txt、journal.txt、dmesg.txt、tests-before.log、tests-after.log、live-result.json、asr-live.log、asr-resource.log，源码修改前快照同目录。完成后删除单次诊断任务d0251125ab01与gateway_oom_diag_20261125.sh。


## 2026-11-25 转写由固定串行升级为内存/CPU自适应调度

- 用户要求根据设备情况决定串行或并行。新增src/solomon/pipeline/asr_scheduler.py，替换ingest.py中固定单任务锁包装，主转写/Whisper兜底共用资源准入。默认最多2个并发，资源不足时排队，下载和远程LLM阶段不占此执行名额。此前固定串行记录保留为OOM修复历程，现行方式见DEPLOY.md末尾自适应调度节。
- 读取WSL/Linux实际MemAvailable、CPU亲和性及cgroup v2当前/祖先内存与CPU限额。任务默认预算700MiB，保留max(768MiB,有效总内存20%)，已放行但未加载的内存继续预留，实际RSS不重复扣除；CPU预算、负载和5秒启动缓冲共同决定能否增加任务。默认2路上限及预算可用SOLOMON_ASR_*环境变量调整，.env.example已补充。
- 使用flock、原子JSON和PID/启动时间/boot ID租约防止跨进程争抢。调度助手exec模型保留同PID，模型未退出则继续计费；死亡/崩溃/超时后的租约下次申请自动回收，损坏状态拒绝放行。尊重过渡期旧锁，排队原因每30秒写进度，最长等待1800秒。保留30秒分块与OOMPolicy=continue。没有改全局WSL额度或重启网关。
- tests/test_asr_scheduler.py先因缺失实现失败9项，再完成准入、进程竞争及exec集成。最终连同原转写分块、抖音、输入识别和CLI用例共45项通过，语法检查与git diff --check通过；一条第三方aifc弃用提示为既有环境提示。
- 两个真实491.61秒音频请求经_run_transcriber同时提交，探测到总3914.6MiB、可用1716.6MiB、12个CPU。第一个放行，第二个明确因内存预算不足等待；第一个30.8秒完成后第二个获准启动，第二个58.99秒返回（含等位），总59秒。两次均116段覆盖至491.88秒，最大RSS485052/487596KiB（约474/476MiB）。网关前后均active，MainPID=1302650、NRestarts=2不变。充足资源双并发与不突破上限由受控资源快照加五个真实进程竞争测试验证，未在本机人为降低模型预算强行并行。
- 当前实现仅面向Linux CPU转写的内存/CPU预算准入，不是硬内存隔离；尚无显存调度、自动学习峰值或其他阶段的统一调度。切换大模型需调整预算并重新实测，直接调用transcribe_cli.py绕过ingest调度包装。
- 运行证据与修改前快照保存在infra/runtime/asr-adaptive-20261125/（0700），关键文件regression-final.log、benchmark-result.json、progress.log、job-a.log/job-b.log。只生成测试转写产物，未覆盖正式知识页或已有字幕。此轮WSL新进程入口恢复，直接执行验证，没有新增任何临时cron任务。


## 2026-11-26 搜索代理、备用服务与临时读取输入校验

- 原因：Solomon/default/newsolomon私有.env含SOCKS代理及重复设置，运行环境缺少PySocks；DDGS有代理连接拒绝及Yahoo/grokipedia TLS EOF，备用Exa先因SOCKS依赖失败，修正传输后又暴露SSE解析不兼容。与此前转写OOM问题不同。
- 本机仅将已知本地代理端点的SOCKS配置改为实测可用的HTTP协议，清除重复键，并补齐coordinator的HTTPS_PROXY/ALL_PROXY。个人值未写进通用代码或公开补丁。其他主机保留自己的代理/无代理配置，不自动猜测端口或强制直连。
- Hermes DDGS连接/握手/超时故障最多重试一次（等待0.5秒，每次仍受原30秒边界约束）；中断、查询错误与无结果不作连接重试，之后复用现有备用链路。
- keyless_mcp.py用JSON raw_decode解析SSE中的JSON帧，兼容标准换行、无空格data字段及转义帧尾；event-stream显式UTF-8避免俄文乱码。备用服务切换扩展至连接失败、响应格式不兼容和HTTP500/502/503/504，保留原限流切换，不对HTTP400无效查询盲目切换。
- solomon_peek实际仅支持视频URL或视频名称，现更新工具schema，并在启动后台任务前拒绝普通网页/文档路径及伪造视频域名。尚未扩展为网页临时入库，拒绝时明确说明未创建任务，避免误报启动后才失败。
- 8项专项回归通过。三类查询第一次实测3/3成功；发现备用解析问题后再次实测3类查询、独立Exa及模拟主服务故障接替5/5成功。第二轮DDGS本身仍有TLS错误，由已修复备用链路成功接替，不能将成功笼统说成DDGS上游已稳定。未进行长时间持续性验收。原有Hermes pytest套件未运行：该venv未安装pytest；独立unittest回归可运行且已通过。
- 网关于15:45做了一次受控重启以加载环境和插件，随后weixin/feishu/email/qqbot四渠道connected，服务active，OOMPolicy=continue保留。未重启WSL/Windows，未新增cron任务。
- 公开复现补丁：patches/hermes-search-resilience-20261126.diff（在对应Hermes源码根检查/应用），patches/solomon-peek-validation-20261126.diff（在Hermes数据根检查/应用）；回归文件patches/tests/test_search_resilience.py，用已安装Hermes依赖的Python运行，工具插件路径可用SOLOMON_TOOLS_PLUGIN_PATH指定。补丁不包含.env、API密钥、个人路径或诊断日志。现有项目其他历史硬编码路径不属于本次全面迁移范围。
- 私有修改前备份、实测记录位于Hermes infra/runtime/search-repair-20261126/（0700），含.env备份，不可复制到公开仓库。


## 2026-11-26 YouTube EJS/JS运行时修复及临时读取闭环验证

- 原三个YouTube临时读取任务在元数据阶段n challenge失败，mweb重试仍仅有图片、无可用格式。此前preflight只检查yt-dlp命令存在，未检验YouTube所需JS/EJS。
- 本机单独创建用户数据目录下solomon/ytdlp隔离venv，安装yt-dlp[default]：版本2026.11.23及匹配yt-dlp-ejs0.8.0，自动启用已有Node22.22.1。未替换系统2026.06.09下载器，也未安装Deno或改变抖音调用。
- 新增pipeline/ytdlp_runtime.py，仅YouTube调用使用。解释器优先显式SOLOMON_YTDLP_PYTHON、用户数据目录隔离venv、当前具备yt-dlp+EJS的Python、PATH命令；JS优先显式SOLOMON_YTDLP_JS_RUNTIME，缺省检测Deno>=2.3/Node>=22。Windows支持Scripts/python.exe和node:C:/...路径。解释器/运行时显式配置无效时清晰报错；专用解释器执行前检查EJS导入。隔离下载子进程清空PYTHONPATH并禁用用户site，避免旧系统包抢先加载。
- yt-dlp元数据/下载/字幕共享参数，保留mweb兜底；预检显示运行时情况，缺失只提示影响YouTube，不阻断其他平台。pyproject改用yt-dlp[default]>=2026.11.23，DEPLOY.md及.env.example补充安装/配置说明，通用代码没有本机路径或代理端口。当前完整Python环境也可自动采用。
- 三个原失败ID H8_51prUdWM、38n88LpgyeM、Ke75fWPYSlI均实测元数据成功，时长193/3938/1088秒、格式16/28/49个。
- 最短视频实际完成纯文字临时读取：约22MB视频、主引擎转写、笔记生成及临时库FTS更新。页面concepts/Ozon运营教程·YouTube修复验证.md位于临时区，额外只读SQL确认kb_pages记录存在。未写正式知识库；其余两个视频只验证元数据，未宣称完整下载或入库。
- tests/test_ytdlp_runtime.py 8项，连同抖音/媒体选择/音频顺序及资源调度相关用例，共41项通过。临时任务证据与源码快照在infra/runtime/youtube-fix-20261126/（0700），metadata.json、peek-progress.log、peek-result.json记录实测范围。没有新增cron任务或重启网关/WSL。本轮解决的是JS挑战依赖，不保证需登录、区域限制或PO Token的其他视频均可下载。


## 2026-11-26 多语言转写架构修复（实现完成，俄语长视频验收进行中）

- 临时区Ozon俄语长视频3937.87秒，旧字幕129段全为句号，根因auto固定SenseVoice（不支持俄语），仅按文件存在/退出码判断成功，错误字幕又被断点复用。
- 新增language_detect.py（三个不超过20秒语音片段、Whisper语言置信度及一致性）、transcription_router.py（SenseVoice语言能力表，俄语/未知/混合转Whisper）、transcript_quality.py（有效文字、字段/时间戳、重复、稀疏及俄语脚本检查）、transcription_runner.py（引擎执行、CPU兜底、质量门槛及原子发布）。
- transcribe_cli.py复用旧分块/引擎实现并转交统一执行器。旧whisper_cli.py/whisper_chunked.py移除中文硬编码；ingest不再在统一执行器失败后调用老脚本，避免绕过语言和质量路由。未通过字幕验收不生成学习笔记。
- 缓存复用增加有效性检查、音频SHA256、状态/质量版本/模型及显式语言验证。无效字幕及工作目录派生产物移到transcription-invalid-*备份，视频/音频/关键帧保留。逐块checkpoint可恢复，失败候选另外保存；新内容验收通过前不覆盖已有有效字幕。
- 初次俄语重跑识别约942段，因分块padding时间戳越界被质量门槛拒绝，未发布。补齐按实际块长度限制时间戳、全局排序及非有限数值拒绝，再启动复测。首次被旧中文兜底接管时只停止了本轮明确识别的旧whisper_chunked进程，避免生成错误中文结果。
- 资源预算按Whisper模型提高：tiny700/base900/small1400/medium2600/其他4000MiB，用户预算只能提高下限。诊断cron执行器配额不能容纳small预算，已将本轮验证移至独立临时服务solomon-asr-ru-repair-20261126（MemoryMax2500M、RuntimeMaxSec7200、--collect），未改网关/WSL总体额度。
- 相关回归目前66项通过，覆盖质量、语言路由/检测、时间戳规范化、断点复用、失败不覆盖、已有YouTube/抖音/调度/CLI。新俄语任务已识别ru并生成有效俄语文字，最终结果待补记。
- 证据和修改前快照在infra/runtime/asr-language-20261126/。DEPLOY.md和.env.example已更新跨设备配置。此段是过程记录，最终验收状态以追加记录为准。


## 2026-11-26 多语言转写最终验收完成（替代前文进行中状态）

- 原俄语视频已完整重跑成功：自动识别ru，路由Whisper多语言small，共132个不超过30秒的分块，933段有效文本、48539个字母/数字字符，末尾至3937.6秒（音频3937.8735秒）。质量门槛通过，无错误/警告；已抽查开头为正常俄语介绍、末尾为告别语。此为机器转写质量门槛及内容抽查，不等于逐句人工校对。
- 原129段句号字幕和581字符错误笔记保留在工作目录transcription-invalid-bb0971b2b289，视频/音频/关键帧未重新下载或删除。新生成约8450字符中文笔记，分5个时间窗整理，替换临时区对应概念页并重建FTS。只读SQL确认该临时页body8430字符、OZON检索命中=1。没有写正式知识库。
- 证据在infra/runtime/asr-language-20261126/：repair-result.json success=true、repair-progress.log、tests-final.log；工作目录transcription.json记录valid、ru、whisper及音频指纹，transcription-attempt.json已completed，subtitles.json.chunks.json保存逐块断点。
- 最终67项相关回归通过，覆盖坏缓存阻断笔记/备份、低置信度/混合语言、俄语能力路由、质量、时间戳边界与断点、失败不覆盖有效输出，以及YouTube/抖音/资源调度/CLI回归。git diff --check通过；第三方aifc弃用提示为既有环境提示。
- 重跑期间网关始终active，MainPID322599未变，NRestarts=0。本轮没有重启网关/WSL/电脑。独立临时服务完成后inactive，设置--collect自动回收；用于稳定执行回归的临时cron任务d0261126ac01及asr_language_check_20261126.sh完成后移除。
- 当前统一入口失败后明确停止，不再调用旧中文兜底；独立旧脚本也将空/auto规范化为语言自动检测。模型资源预算和跨电脑配置入口均记录于DEPLOY.md与.env.example，配置不足时仍会明确排队，不绕过设备/cgroup上限。


## 2026-11-27 知识库回答来源标签已接入

- 新增query/query_sources.py，query_kb.py增加--json与结构化回答路径；模型只返回实际使用的来源ID，程序校验后填真实标题、相对路径和main/tmp范围。路径根约束、缺失文件、上下文截断、去重、无命中/失败无来源均有测试。旧CLI流式输出保留。答案/来源共同缓存，缓存键包含本次证据；命中后重新校验来源。
- 原生solomon_query返回output与sources，由既有回执插件按会话/轮次收集，最终在回执后追加“📚 知识库来源”。临时区标记〔临时区〕，前三篇逐行，其余紧凑合并；迟到轮次不收集、输出消费一次、下一轮无查询不沿用。新查询入口可由SOLOMON_QUERY_SCRIPT和PYTHON_BIN配置，缺省从已有入库入口推导，无新增个人绝对路径。
- 实测首次发现Hermes将空error字段也判为失败；已让成功query结果移除该字段，并通过真实agent.display失败探测器回归验证。没有修改Hermes核心。
- 真实临时库 Ozon 问答成功，返回临时区知识页标题，缓存来源一致；原生工具真实调用完成，最终回复底部显示知识页标题与临时区标记。下一轮未查询时不沿用旧来源。首次失败仅作问题复现，不计成功验收。
- 查询/输入识别/CLI相关19项测试、插件原回执及新来源12项unittest通过（共31项），覆盖缓存不重调模型、真实路径筛选、伪造ID剔除、无命中、轮次/会话隔离、失败无来源及多来源紧凑显示。git diff --check通过。
- 已通过systemctl --user reload调用coordinator既有SIGUSR1平滑重启机制加载钩子；未重启WSL/电脑。运行证据和修改前快照在infra/runtime/query-sources-20261127/，含live-answer.json。重载后核对服务active、MainPID1457841（23:19:08启动），邮件与飞书连接成功；微信启动通知遇30秒发送限流，因此未把该通知计作渠道端到端验收。部署方式、边界和跨设备配置已补充DEPLOY.md。


## 2026-11-28 学习路线即时保存检查与精简进度修复

- 复现：实际学习会话的系统提示含即时保存规则，但最近一周未见路线文件相关工具调用；用户要求保留进度后Agent仅称保留在会话中。旧路线最后修改10月4–8日。既有cron每日23点运行55次但wrapper与脚本重复拼接profiles/solomon，找不到DB仍退出0，形成假成功。
- 新增pipeline/learning_progress.py及原生solomon_learning_progress(list/read/save/history)。完整当前快照通常300–600字、硬上限1200字符；目标、讨论结论、明确验证掌握、薄弱点、待回答、下一步分别限长。超长不截断/不覆盖，历史事件独立SQLite保存，默认恢复不加载历史。旧roadmaps文件未删除/未覆盖，也未宣称全部历史迁移。
- pre_llm_call按当前会话绑定注入一条精简快照及短规则；新会话按需列名称/read。post_tool_call验证同轮次真实成功保存，漏保存在最终回复明确提示未确认落盘。只读恢复不要求重复保存。SOUL及两处MEMORY统一工具入口，移除旧terminal查询铁律。语义节点仍由Agent判断，程序提供保存/长度/回执验证及夜间兜底，不声称提示词本身能保证每轮掌握识别。
- 每日脚本规范profile路径，真实缺失DB/LLM或结果失败非零退出；只处理已登记学习会话，排除内部提炼/测试。消息ID水位线、最多30条/10000字符一批，只有处理成功才推进；NONE也推进，避免反复卡无关消息。已有完整精简状态参与合并，更新时间阻止补记覆盖并发即时保存。首次只读取最近窗口，较早历史仍留原库。内部tool-free Codex worker关闭学习钩子，防止递归或污染提炼JSON。
- 实际恢复当前跨境运营/Agent路线，绑定原学习会话。完成真实每日wrapper调用：30条消息→1条路线，水位13031；当前快照559字，断点为尺寸来源冲突/认证不明时如何阻止错误进入可发布SKU。verified保持空，无把讨论直接认定掌握。
- 真实 Agent 原生工具保存及同会话只读恢复验收成功，待回答问题恢复正确，无多余保存警告。使用独立测试资料，未混入真实学习路线。
- 21项学习/来源pytest+17项插件unittest共38项通过；覆盖长度拒绝、保留有效快照、历史隔离、事件幂等、路径规范、夜间失败不推进、批量输入预算、会话筛选、并发旧结果拒绝覆盖、轮次回执和漏保存提示。git diff --check与bash -n通过。
- 修改前快照、restore_current.py和verification.json见infra/runtime/learning-checkpoint-20261128/。DEPLOY.md与.env.example已补参数及边界。确认无活跃教学进程/有效租约后调用coordinator既有reload；未清空QQ上下文，未重启WSL/电脑。最终核对服务active、MainPID2083680（2026-11-28 00:08:44 CST启动），邮件/飞书已连接，最近日志未见solomon-tools加载错误；QQ渠道未额外发送测试消息。

## 2026-11-28 学习 Skill 的可执行流程支撑

- 在既有精简进度、查询与来源标签上新增持久学习模式；Skill负责教学选择，程序执行开启/恢复、知识依据准备、教学提交、暂停/退出和状态查看。
- prepare复用结构化查询及同点资料缓存，区分无依据与查询失败；commit先实际保存再放行提交正文，底部沿用真实来源。旧保存入口不能绕过学习模式检查，新增掌握结论须记录本轮真实回答及标准。
- 当前摘要增加知识点并保持1200字符上限，历史独立按需读取；夜间保留知识点与已验证结论，跳过即时保存已覆盖的旧消息，并保留并发版本保护。
- 新增可重复安装入口、插件清单/发现路径、模型无关配置片段和缓存维护入口。旧学习会话可仅刷新指令缓存，保留聊天记录与学习进度；不要求新建对话。
- 50项标准库/查询相关pytest、7项Hermes适配、3项缓存维护及17项既有插件回归，共77项通过。真实Agent完成开启、临时区依据、同点复用、暂停保存与恢复未答题；每日入口返回明确完成结果，缺失DB的实际wrapper反例非零退出。
- 设计边界与部署/验收见 docs/LEARNING-MODE.md。未发布仓库、未创建额外定时任务、未修改模型凭据；普通查询与原学习历史保留。


## 2026-11-28 回复辅助信息独立排版

工具回执、来源标题及保存提示统一放入末尾的分割线与引用区，正文保持原样。保留完整编号和来源，不引入额外消息或不受支持的折叠格式。24项插件与适配回归通过。

## 2026-11-28 检索领域词与技术迁移标注修复

- 修复长问题的中文词先占满预算、英文平台词被截掉，以及中文标点混入关键词的问题；保留多语言查询。增加上下文领域召回、领域优先及通用方法候选。
- 复用既有查询与来源标签，新增直接支撑/跨领域迁移分类，迁移用途与适用边界由程序独立显示。无说明的旧结果不自动当成直接依据；保留跨库与跨领域取材能力。
- 升级查询及学习依据缓存契约，旧未分类缓存失效；目标变化同步更新检索上下文，不删除历史与知识页。相关模块保持设备路径可配置。
- 95项相关检查通过，包含原始长问题复现、标点/多语言、领域优先与迁移候选、分类缓存、学习提交、来源区回执、既有FTS隔离和插件回归。真实查询与Agent验证了Ozon业务资料和论文方法迁移可以并用且分别标注。

## 2026-11-28：状态文档与源码归档

- 新增 PROJECT-STATUS.md，将当前能力、部署适配边界和验收范围与详细历史分开；README、部署与架构文档补齐入口。既有修复历程继续保留，公开记录去除部分本机会话和回执标识。
- 将 Codex 后端选择从查询模块的隐式默认值移到部署配置，独立 CLI 保留自己的 API 设置；新增导入回归测试，本机使用私有环境配置显式选择 Hermes Codex。
- 整理此前仓库增量更新、Git 备份、媒体处理、搜索容错、原生工具和可执行学习模式的源码、补丁及测试；配置示例使用通用路径，修正项目元数据链接。
- 最终源码测试 158 通过、2 跳过；在 Hermes 环境补验适配 8 项、提示刷新 3 项、已部署插件 17 项、搜索补丁 8 项，全部通过。两条既有依赖弃用提示仍保留，尚未验证空白服务器及原生 Windows 完整部署。
