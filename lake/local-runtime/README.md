# 知识湖本机运行版（只读）

这个入口读取已配置主题目录的 Solomon Vault，仅在本机运行。它与上一级的 GitHub Pages 示例演示分开。仓库不带真实资料、目录快照、图片缓存、运行凭据或设备配置。

## 启动

先准备一个包含 `solomon.topics.scan`、`solomon.hierarchy` 的兼容 Solomon 工作区。当前仓库公开静态演示无需这些依赖，本机运行版也不修改核心工作区或替你配置网关。推荐 Python 3.10+ 和支持 WebGL 的浏览器，从仓库根目录执行：

```sh
python3 -m pip install -r lake/local-runtime/tools/requirements.txt
python3 lake/local-runtime/tools/serve_runtime.py \
  --source /path/to/solomon/src \
  --vault /path/to/your/vault \
  --persist-directory
```

打开 <http://127.0.0.1:60717/>。如果未设置主题目录，请先用兼容核心配置。默认只在 `127.0.0.1` 上提供服务，不应通过反代或端口映射暴露到公网。可省略 `--persist-directory` 关闭跨进程目录缓存；启用时缓存仅存本机私有目录元数据，不存正文或图片。程序不向 Vault 写入；若需要系统级强制限制，可自行以只读方式挂载 Vault。

## 阅读和入湖

目录和正文能先打开，不需要等水面。点读时先取选中的版本正文，图片随后补上；其他版本按需请求。星图提前读取当前目录的显式引用，不推断不存在的连线。进入湖面时，等水纹和水下题签准备好再淡出进度条，不靠固定延时。

## 测试

```sh
SOLOMON_TEST_SOURCE=/path/to/solomon/src python3 -B lake/local-runtime/tests/test_runtime_binding.py -v
```

测试使用临时 Vault 和合成文字；可另设置 `SOLOMON_RUNTIME_BROWSER_NODE` 启用 Chromium 回归。公开演示仍从上一级目录运行，部署工作流只打包公开示例所需目录。[第三方素材与许可](../notices/README.md)
