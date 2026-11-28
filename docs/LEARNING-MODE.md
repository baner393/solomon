# 可检查的学习模式

Skill决定讲解、追问与难度；程序检查模式状态、当前知识点的资料准备与实际落盘。复用Solomon查询、来源标签与精简进度，不新增另一套知识库。

## 使用与流程

开始说“学习模式：我想学某主题”；接续说“继续学习”，换会话时可指定已有路线。暂停/退出先保存，成功回执才表示完成；查看状态只读，不改进度。原聊天无需清空。旧路线没有明确知识点时，首次恢复需要Agent根据原断点补充。

进入/恢复 → 读取当前摘要 → prepare准备知识依据 → Skill组织教学 → commit先保存再放行正文。

| 原生solomon_learning_mode操作 | 程序约束 |
|---|---|
| start/resume | 持久化active状态，恢复路线、目标、当前知识点与断点 |
| prepare | 指定point、activity及scope；通过现有query handler调用solomon_query结构化链路 |
| commit | 校验当前点与掌握证据，保存checkpoint后接受response；最终输出使用提交正文 |
| pause/stop | 携带最新checkpoint先保存，再切换paused/closed |
| status | 只读状态和当前摘要，不能夹带未提交的教学正文 |

缺少prepare不能提交；没有提交成功的自由生成正文不放行。新资料请求撤销旧准备状态，查询失败不按无命中处理。过期请求/轮次不能覆盖新状态；本轮提交后不可重新准备另一知识点或改变正文，重试不重复追加事件。

程序验证流程与来源，不是逐句事实证明。教学Agent仍须判断资料是否支持结论、回答是否符合标准。新增verified须记录本轮真实回答片段、此前问题、判定标准与passed结果；讨论过不会自动变成掌握。

## 资料与上下文预算

- 模式内按会话、路线、知识点、范围缓存已读查询结果，默认30分钟。同一知识点沿用相同point；refresh=true强制重新查询。SOLOMON_LEARNING_EVIDENCE_TTL可配置秒数，0关闭、最大86400；缓存不是实时费率等事实的有效性保证。
- 有依据时沿用“📚 知识库来源”和临时区标记。查询成功但没有可用来源时允许教学，程序标为“通用知识补充”。额外领域补充通过supplement单独提交、单独标注。连接失败不解锁教学。
- 当前摘要硬上限1200字符，建议300–600字：goal、point、discussed、verified、gaps、pending、next。超长报错，不截断覆盖原有效进度。
- MD只保存当前状态，历史事件与教学提交存在profile的memories/learning-progress.db。恢复只注入一条摘要和短流程规则；prepare依据最多4000字符，不自动读全部路线或历史。
- solomon_learning_progress history默认返回最近3条变化；detail=true才按需读取最近3份进度快照。原聊天和旧roadmaps文件保留，未宣称全部迁移。
- 模式内统一用commit/pause/stop保存，旧learning_progress save不能绕过模式检查。

## 每日沉淀兜底

沿用既有23:00任务，不新增重复任务。wrapper只规范化一次profile路径；DB不存在、模型失败或非法结果均非零退出并输出明确状态。消息ID水位线成功才推进，无关消息也可成功推进。

每批最多30条/10000字符，只读登记学习会话，排除内部推理与隔离验收。即时保存记录每会话覆盖时间，夜间跳过已覆盖旧消息，版本检查拒绝覆盖并发新进度。保留当前知识点，不能单凭夜间摘要新增verified。

首次只处理最近窗口，更早历史留原库、按需补录；不承诺一次补齐所有旧聊天。概括和路线归属仍由模型判断，输出经过结构和长度检查。

## 安装与跨设备部署

先确认现有Hermes查询工具、结构化查询脚本和模型配置正常，再运行：

    python3 scripts/install-learning-support.py --hermes-root /path/to/hermes --source /path/to/solomon --dry-run
    python3 scripts/install-learning-support.py --hermes-root /path/to/hermes --source /path/to/solomon

安装器备份并更新此插件、清单、Skill及既有wrapper，不改凭据/模型、不创建cron、不自动重启。它覆盖根目录、Solomon和coordinator的插件发现目录；已有规范链接复用，新机器无须符号链接权限。合并profiles/solomon/config.learning.yaml.example，保留原有插件与工具集；不要用历史模型示例覆盖当前可用模型。

运行网关应在空闲时使用既有平滑重载，不清空会话。Hermes须支持pre_llm_call、post_tool_call、transform_llm_output，且传递真实会话/轮次ID；缺失标识明确失败，不猜测完成状态。

| 配置 | 用途 |
|---|---|
| SOLOMON_HERMES_ROOT | Hermes根目录，默认从HERMES_HOME规范化 |
| SOLOMON_PROFILE_HOME | 学习状态目标profile，兼容根目录或profiles下角色目录 |
| SOLOMON_LEARNING_SCRIPT | 进度模块路径，同目录需有learning_mode.py；默认从ingest脚本推导 |
| SOLOMON_LEARNING_EVIDENCE_TTL | 已读依据复用时长 |
| SOLOMON_ROADMAP_SCRIPT / PYTHON_BIN | 每日wrapper的脚本与解释器覆盖 |
| HERMES_PYTHON | Codex适配器的Hermes Python，支持非pipx环境 |
| SOLOMON_LLM_PROFILE_HOME | 模型配置profile，可与验收进度目录不同 |
| INGEST_LLM_BACKEND | 复用推理后端；本机为hermes-codex，其他端点按原配置部署 |

状态与进度逻辑仅依赖Python标准库，无固定用户名/端口。Windows可直接调用Python入口和外部调度器；Bash wrapper面向Linux/WSL，其他旧路由继承原有平台限制。本方案按个人profile设计，多用户共享profile不是租户隔离方案。

## 验收

    python3 -m pytest tests/test_learning_mode.py tests/test_learning_progress.py tests/test_learning_install.py tests/test_learning_runtime_paths.py tests/test_query_sources.py -q
    # 使用安装了Hermes的Python运行适配测试：
    python -m unittest discover -s tests -p test_learning_adapter.py

覆盖缺依据/失败查询不放行、无命中通用补充、同点复用/换点查询、保存失败、实际MD写入、暂停退出恢复、会话隔离、过期请求、提交幂等、掌握证据、摘要预算、按需历史、夜间失败/水位线/旧消息保护及部署备份。

真实Agent使用独立进度目录验收：开启→临时区查询→保存与教学→同点反馈复用→暂停保存→恢复未答问题。回执与证据记录在本机交接文档，个人知识数据不打包进仓库。

## 既有会话的旧指令缓存

Hermes会持久保存完整系统提示词，重载网关本身不保证刷新旧会话中的SOUL/插件规则。部署后若既有学习会话还缓存旧终端查询规则，可用Hermes Python执行：

    python scripts/refresh-learning-prompts.py --profile-home /path/to/hermes/profiles/solomon --dry-run
    python scripts/refresh-learning-prompts.py --profile-home /path/to/hermes/profiles/solomon

默认只选已有学习绑定的会话；可用重复的 --session 指定。脚本在空闲时通过Hermes公开SessionDB API清除旧提示词和工具顺序缓存，备份原值，不清空提问回答或学习进度；已有新学习规则的缓存跳过。下轮会正常重建一次提示词并出现一次缓存未命中。活动租约存在时拒绝刷新。新部署没有旧会话时无需此步骤。

维护入口测试（使用Hermes Python）：

    python -m unittest discover -s tests -p test_learning_refresh.py


## 回复排版

教学正文保持独立；工具回执、知识库来源与保存提示集中在末尾辅助区，使用水平分割线和块引用隔离。保留完整编号/来源，适配器继续按已有Markdown能力发送。QQ支持依据：[官方Markdown格式](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/type/markdown.html)。

## 领域检索与跨领域借鉴（2026-11-28）

跨库取材和跨领域迁移保持开放；存放位置main/tmp与来源用途分别标注。查询增加可选context，学习模式自动传入路线、目标和当前知识点。英文平台/产品/技术词在关键词预算前保留，标点打断合并，非ASCII语言词保留；领域词增加独立召回并优先排序，同时保留有限的通用方法候选。明确请求迁移时保留跨领域候选，候选不等于必须引用。

结构化查询的每个引用ID附带source_usage：
- relation=direct：直接支撑当前主题，显示“本领域依据”；不等于官方或实时规则，limitations仍显示。
- relation=transfer：跨领域方法借鉴，必须提供reason（原场景与迁移用途）及limitations（不能据此推导的业务事实或规则），显示“跨领域借鉴”。
- 只有泛词相同、缺少支撑或迁移关系的页面不引用。无可用来源时使用通用知识补充。
- 旧版或缺少必要说明的来源标为unclassified，不自动升格为直接依据，也不缓存为可复用资料。

当前学习目标中的领域标识与页面不匹配时，即使模型标direct，程序也保守降为方法迁移；这只是字面适用性保护，不能替代语义判断。模型仍需说明资料与结论的真实关系，程序不承诺逐句事实证明。

查询与学习依据缓存均升级版本；学习目标和范围参与缓存键。旧未分类条目不再命中，聊天、进度和原知识页不删除。跨域引用继续放在末尾引用区，包含用途与边界；同点复用会保留这些分类说明。部署时更新查询脚本与插件，显式SOLOMON_QUERY_SCRIPT需指向支持--context的新版入口。
