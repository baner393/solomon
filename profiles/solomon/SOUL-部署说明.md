# Solomon profile 部署入口

复制 SOUL.md 模板，并用 scripts/install-learning-support.py 安装学习 Skill 与插件。保持已有可用模型配置，合并 config.learning.yaml.example 中的插件/工具集设置；详细步骤见 docs/LEARNING-MODE.md。

普通查询使用 solomon_query；学习模式加载 socratic-grill Skill，由 solomon_learning_mode 执行 prepare→commit。恢复只读精简当前状态，历史按需读取。
