# Dify 工作流说明

本目录保存 AI织梦的 Dify 应用导出文件。工作流是一个 advanced-chat 模式的 Chatflow，包含需求分析、苗绣知识检索、设计方案生成、图像提示词提取、文生图、修改版生成与摘要格式化等节点。

## 文件

| 文件 | 说明 |
| --- | --- |
| [`AI-Zhimeng-chatflow.ifpkg`](AI-Zhimeng-chatflow.ifpkg) | Dify 应用打包格式，包含 `manifest.yaml` 和 `app.yaml`。 |
| [`AI-Zhimeng-chatflow.yml`](AI-Zhimeng-chatflow.yml) | Dify Chatflow DSL 导出（`kind: app`、`version: 0.7.0`）。 |

两份文件是同一项目的导出。不同 Dify 版本对导入格式的支持可能不同，可任选一种尝试导入；如果工作流节点、模型或提示词的显示有差异，请以你使用的 Dify 版本为准。工作流总览图见 [docs/images/workflow.png](../docs/images/workflow.png)。

## 依赖

导出文件中记录的插件依赖：

| 插件 | 版本 | 用途 |
| --- | --- | --- |
| `langgenius/tongyi` | `0.2.22` | 提供通义千问 LLM 节点与 `qwen3-rerank` 重排模型。 |
| `itgo067/aliyun-wanx-text2img` | `0.0.1` | 提供 `aliyun-wanx` 文生图工具。 |

工作流中的 LLM 节点使用 `qwen3.6-plus`，知识检索节点使用 `qwen3-rerank` 进行重排，文生图节点调用 `aliyun-wanx` 工具。请先在 Dify 工作空间安装对应插件，并确认这些模型在你的环境中可用；如果名称或版本不可用，请在界面中改选你自己的可用模型。

## 导入步骤

1. 在 Dify 中导入本目录下的 `.ifpkg` 或 `.yml` 文件。
2. 按提示安装上表所列的插件依赖；如果插件需要单独的模型供应商凭证，请在 Dify 中完成配置。
3. 将 [`knowledge_base/苗绣知识库_v1.md`](../knowledge_base/苗绣知识库_v1.md) 与 [`knowledge_base/苗绣知识库_首批30条.md`](../knowledge_base/苗绣知识库_首批30条.md) 导入到你自己的 Dify 知识库。两份资料的内容组织不同，可按需选用或合并；使用前请阅读文件内的来源和使用边界说明。
4. 导出文件保留了原 Dify 实例的知识库 ID（`dataset_id`），该 ID 在你的工作空间中不存在。请编辑工作流中的 **苗绣文化知识检索** 与 **苗绣文化问答检索** 两个知识检索节点，把数据集改为你刚创建的知识库。
5. 两个检索节点在导出文件中配置了多路召回、`qwen3-rerank` 重排和 `top_k: 4`。导入后请确认知识库已有索引，并按你的语料调整分段、召回数量、重排模型和阈值。
6. 试运行并发布 Chatflow 应用，然后创建应用 API Key，把它填入后端 `backend/.env` 的 `DIFY_API_KEY`；`DIFY_BASE_URL` 填当前 Dify 的 API 根地址（通常以 `/v1` 结尾）。重启后端后即可在网站的 AI 创作中使用。

> 如果 Dify 把生成图片存放在外部对象存储或 CDN，需要在 `backend/.env` 的 `DIFY_FILE_HOSTS` 中填写可信主机名；否则后端只会直接从 Dify 原始主机下载图片。

## 说明

- 工作流中的提示词、模型选择与参数来自导出时的 Dify 环境；实际生成效果取决于你的 Dify 版本、供应商、模型、知识库索引和参数。
- 本目录不包含任何 API Key。请勿把 `.env`、Dify API Key 或工作空间凭证提交到 Git。
- 导出的应用内容未附带独立许可证；公开仓库前请确认你拥有分享这些提示词与工作流的权限。
