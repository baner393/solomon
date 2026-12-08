# Solomon 知识湖

公开展览的正文在 [content/knowledge.json](content/knowledge.json)。领域对应鱼群，专题对应鱼，一份资料对应一颗亮点。给资料补充笔记或原稿时，沿用同一个资料 ID。资料之间用 related 指向正文中提及的资料。

## 本地预览示例

知识湖是独立的静态网页，代码在 `main` 分支的 `lake/`。不需要安装 Solomon 核心或启动聊天网关。在 `main` 分支的仓库根目录运行：

```sh
python3 lake/tools/compile_catalog.py
python3 -m http.server 8000 --directory lake
```

用支持 WebGL 的浏览器打开 <http://localhost:8000/>。这里看到的是仓库自带的示例资料。

## 展示自己的资料

选出要展示的资料，参照 [示例数据结构](content/knowledge.json) 修改 `lake/content/knowledge.json`，然后重新运行上面的编译命令并刷新网页。知识湖不会自动读取或同步你的 Obsidian Vault。如果要把网页部署到公网，只放可以公开的资料和图片。

## 本机只读查阅

如果想直接查阅自己的 Solomon Vault，而不是挑选要公开展示的资料，请看[本机运行说明](local-runtime/README.md)。需要兼容的 Solomon 核心和已配置的主题目录；默认仅在本机提供服务，不会把 Vault 上传到演示站。

向 `main` 提交 `lake/` 的改动后，[发布工作流](../.github/workflows/knowledge-lake.yml) 会重新生成演示资料并部署。更新首页的功能介绍时，请核对相应功能所在的公开分支。

[第三方素材与许可](notices/README.md)
