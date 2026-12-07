# Solomon 知识湖

公开展览的正文在 [content/knowledge.json](content/knowledge.json)。领域对应鱼群，专题对应鱼，一份资料对应一颗亮点。给资料补充笔记或原稿时，沿用同一个资料 ID。资料之间用 related 指向正文中提及的资料。

在仓库根目录运行以下命令即可编译并预览。

```sh
python3 lake/tools/compile_catalog.py
python3 -m http.server 8000 --directory lake
```

浏览器打开 http://localhost:8000/ 。向 main 提交 lake/ 的改动后，[发布工作流](../.github/workflows/knowledge-lake.yml) 会重新生成演示资料并部署。更新首页的功能介绍时，请核对相应功能所在的公开分支。

[第三方素材与许可](notices/README.md)
