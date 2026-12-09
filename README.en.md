# Solomon Knowledge Lake

[简体中文](README.md) · English


[![Particle fish beneath the surface, grouped by knowledge domain. Open Solomon Knowledge Lake.](docs/media/lake-overview.webp)](https://baner393.github.io/solomon/)

**[Explore the Knowledge Lake (sample data)](https://baner393.github.io/solomon/)** · **[Install Solomon Core](#quick-start)**

Each school of fish is a domain; each fish is a topic. Select a fish and it swims closer. The glowing points on its body are materials, and the lines show references between them. Select a point to read the material, or compare a synthesis and the original side by side. Best viewed in a desktop browser.

![A topic fish and its material relationships](docs/media/topic-fish.png)

![Reading a synthesized video note with a flowchart](docs/media/reading.png)

The Knowledge Lake is a separately deployable visual front end. The public demo uses sample data. Installing Solomon Core does not start the Lake or sync an Obsidian vault to the web. The local reader requires a compatible core checkout; see the [Knowledge Lake deployment guide](lake/README.md).

## What Solomon does

Solomon turns videos, web pages, and documents into a Markdown vault that opens in Obsidian. After ingesting a lecture, for example, you can read notes with keyframes and a five-level synthesis, ask a question, and follow the citations back to the relevant pages.

| Goal | How it works |
|---|---|
| Collect materials | Accepts Bilibili and YouTube videos, Feishu documents, web pages, local documents, and pasted text. Video workflows prefer subtitles, then transcribe or extract keyframes as needed. |
| Organize and trace knowledge | Saves originals, notes, and syntheses; maintains links, indexes, and ingest logs. Video work can resume from existing outputs. |
| Ask the vault a question | Uses SQLite FTS5 to find pages; a language model organizes the answer and cites sources. Retrieval-only use is also available. |
| Decide what to keep | Read and ask questions in a temporary learning area before committing the material to the permanent vault. |
| Work from chat | Ask, collect, and manage materials in QQ, Feishu, or WeChat through the Hermes gateway. Deletion and cleanup require a preview and confirmation. |

## Recent updates

These capabilities are on the public `master` branch used in the CLI instructions below.

- **Track a project's history.** Use `repo-register` to register the project and Markdown files against an existing knowledge page. `repo-update` compares changes, updates the current explanation, and records substantive milestones separately. [Project documentation workflow (Chinese)](https://github.com/baner393/solomon/blob/master/README.md#从项目仓库更新知识库)
- **Get receipts for chat operations.** With the native tools installed, replies to project updates and cleanup previews include the tool name, status, and ID. Use the ID to check asynchronous progress. [Changelog](https://github.com/baner393/solomon/blob/master/docs/CHANGELOG.md)
- **Distinguish discussion from mastery.** Learning mode tracks what was discussed, what needs practice, and what was verified. Answers distinguish direct evidence from cross-domain transfer. [Learning mode](https://github.com/baner393/solomon/blob/master/docs/LEARNING-MODE.md)

## Quick start

The core CLI is recommended on Linux, macOS, or Ubuntu in Windows WSL2. It needs Git, Python 3.11+, and access to an OpenAI-compatible model endpoint. Video processing also needs FFmpeg.

```bash
git clone --branch master https://github.com/baner393/solomon.git
cd solomon
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
cp .env.example .env
```

Set `LLM_BASE_URL` and `LLM_API_KEY` in `.env`, or run `solomon config` to open the setup wizard. Then try ingesting the bundled architecture guide:

```bash
solomon init
solomon doctor
solomon ingest docs/architecture.md
solomon ask "How does Solomon turn videos into knowledge pages?"
```

Use `solomon verify` to check page links and `solomon index update` to refresh search. Native Windows CLI support is experimental. For QQ, Feishu, and WeChat, use Linux or WSL2 and follow the Hermes instructions in the [full deployment guide](https://github.com/baner393/solomon/blob/master/DEPLOY.md) or the [agent-assisted deployment guide](https://github.com/baner393/solomon/blob/master/docs/DEPLOY-WITH-AGENT.md).

## Further reading

[Architecture](https://github.com/baner393/solomon/blob/master/docs/architecture.md) · [Models and vision endpoints](https://github.com/baner393/solomon/blob/master/docs/llm-endpoint.md) · [Troubleshooting](https://github.com/baner393/solomon/blob/master/docs/troubleshooting.md) · [Project status and verification scope](https://github.com/baner393/solomon/blob/master/docs/PROJECT-STATUS.md)

Solomon Core is MIT licensed.
