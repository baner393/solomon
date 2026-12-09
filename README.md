# Solomon 知识湖

简体中文 · [English](README.en.md)


[![水面下的粒子鱼群，每群鱼代表一个知识领域。点击打开 Solomon 知识湖。](docs/media/lake-overview.webp)](https://baner393.github.io/solomon/)

**[在线体验知识湖（示例资料）](https://baner393.github.io/solomon/)** · **[安装 Solomon 核心](#快速开始)**

这座湖装着 Solomon 自己的故事。每群鱼是一个领域，每条鱼是一个专题。点一条鱼，它会游到你面前。鱼身上的亮点各是一份资料，细线连着相互引用的资料。点亮点就能读正文。有多个版本时，可以把提炼和原文并排看。推荐在电脑浏览器中体验。

![专题鱼与资料关系图](docs/media/topic-fish.png)

一条鱼是一个专题，鱼身上的亮点是彼此关联的资料。

![从一条视频开始，资料提炼版与流程图](docs/media/reading.png)

点开一份资料，阅读提炼版，也可以展开版本对照。

知识湖是 Solomon 可独立部署的可视化前端。在线版使用示例资料；安装 Solomon 核心不会自动启动知识湖，也不会把你的 Obsidian 库同步到网页。想在本地预览或用自己的资料做展示，见[知识湖部署说明](lake/README.md)。

## Solomon 能做什么

Solomon 把视频、网页和文档整理成一个可以用 Obsidian 打开的 Markdown 知识库。比如，收录一段讲座之后，你可以打开带关键帧的笔记，读五层提炼，再问一个问题，从答案里的来源链接回到知识页。

| 想做的事 | Solomon 怎么做 |
| --- | --- |
| 收藏一份材料 | 支持 B 站与 YouTube 视频、飞书文档、网页、本地文档和直接输入的文字。视频优先读取字幕，按需转写、选取关键帧并配图。 |
| 整理和追溯知识 | 保存原文、笔记和提炼，维护页面链接、索引与入库日志。视频处理可从已有产物续跑。 |
| 向自己的库提问 | 用 SQLite FTS5 检索相关页面，交给语言模型组织答案并标注来源。也可以只看检索结果。 |
| 决定材料是否入库 | 临时学习区可先读、先问，需要长期保存时再转入正式库。 |
| 在聊天中使用 | 通过 Hermes 网关在 QQ、飞书或微信提问、收录和管理材料。删除与清理分预览和确认两步执行。 |

## 近期更新

以下能力已进入公开的 `master` 分支，下方安装命令使用同一分支。

- **项目也有自己的知识史。** 用 `repo-register` 给已有知识页登记一个项目和要跟踪的 Markdown 文件。之后运行 `repo-update`，Solomon 会对照变化，更新当前说明，并为有实质进展的里程碑留下独立记录。[项目文档更新用法](https://github.com/baner393/solomon/blob/master/README.md#从项目仓库更新知识库)
- **聊天操作有执行回执。** 部署原生工具插件后，在对话里要求更新项目资料或预览可清理的缓存，回复会附上工具名、状态和编号。异步操作可以凭任务编号查询进度。[版本变更记录](https://github.com/baner393/solomon/blob/master/docs/CHANGELOG.md)
- **学习进度区分讨论与掌握。** 学习模式分别记录已经讨论、需要巩固和已经验证掌握的内容。回答会标明哪些结论有直接依据，哪些来自跨领域迁移。[可检查的学习模式](https://github.com/baner393/solomon/blob/master/docs/LEARNING-MODE.md)

## 快速开始

核心 CLI 推荐在 Linux、macOS 或 Windows 的 WSL2 Ubuntu 中使用。以下步骤需要 Git、Python 3.11 或更高版本，以及一个可直连的 OpenAI 兼容模型端点。安装会同时下载视频相关的 Python 依赖。处理视频还需要系统中有 FFmpeg。

```bash
git clone --branch master https://github.com/baner393/solomon.git
cd solomon
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
cp .env.example .env
```

在 `.env` 填入服务商提供的 `LLM_BASE_URL` 和 `LLM_API_KEY`，也可以运行 `solomon config` 打开配置向导。接着把仓库自带的架构文档作为第一份资料。

```bash
solomon init
solomon doctor
solomon ingest docs/architecture.md
solomon ask "Solomon 怎样把视频整理成知识页？"
```

日常维护可以用 `solomon verify` 检查页面链接，用 `solomon index update` 更新搜索索引。Windows 原生 CLI 目前只实验性支持部分操作。QQ、飞书和微信网关请按完整部署手册在 Linux 或 WSL2 中安装指定版本的 Hermes 和路由补丁。[完整部署手册](https://github.com/baner393/solomon/blob/master/DEPLOY.md) · [交给编程助手的部署步骤](https://github.com/baner393/solomon/blob/master/docs/DEPLOY-WITH-AGENT.md)

## 深入了解

[系统架构](https://github.com/baner393/solomon/blob/master/docs/architecture.md) · [模型端点与识图配置](https://github.com/baner393/solomon/blob/master/docs/llm-endpoint.md) · [故障排查](https://github.com/baner393/solomon/blob/master/docs/troubleshooting.md) · [项目状态与验证范围](https://github.com/baner393/solomon/blob/master/docs/PROJECT-STATUS.md)

Solomon 核心项目采用 MIT 许可。
