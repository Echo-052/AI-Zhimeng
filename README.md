# AI织梦 · 苗绣文创设计智能体

**面向苗绣文创的 AI 设计工作室：文化探索 → AI 创作 → 自由创作 → 制作参考。**

AI织梦是一个全栈 Web 项目，把苗绣文化资料、基于 Dify Chatflow 的 AI 设计与多轮改版、可拖拽的自由创作画布，以及制作参考和成本估算放在同一个工作台中。AI 生成和知识检索由外部 Dify 应用承担；文化目录、自由创作、作品管理和制作参考均可本地运行。

![AI织梦 Dify Chatflow 工作流总览](docs/images/workflow.png)

## 功能特性

| 模块 | 说明 |
| --- | --- |
| **AI 创作** | 输入创意需求，由 Dify Chatflow 完成需求分析、苗绣知识检索、设计方案生成和文生图；支持基于历史版本继续修改，并保存每个版本的产品名、设计理念、文化元素、配色、材质等信息。 |
| **自由创作** | 提供帆布包、丝巾、书签三种产品模板、6 个可调色的原创 SVG 纹样与有来源记录的馆藏影像局部；支持拖放、移动、缩放、旋转、复制、删除、调整层级、撤销/重做和 PNG 导出。 |
| **苗绣文化目录** | 本地结构化文化条目，支持搜索及按类别、地区筛选，展示来源、文化背景、现代设计建议与例图。 |
| **制作参考** | 绑定具体 AI 版本或自由创作工程，填写尺寸、材料、工艺、数量和单价，自动计算已知成本；支持重新编辑，并可通过浏览器打印或保存为 PDF。 |
| **我的作品** | 管理 AI 作品、自由创作工程、历史版本与预览图；数据保存在本机 SQLite 与本地文件目录中。 |

更详细的解析规则、图片下载校验、画布坐标算法和成本公式见 [技术实现与可复现说明](docs/技术实现与可复现说明.md)。

## 技术架构

```text
浏览器（React + Vite）
   │ REST /api
   ▼
FastAPI 后端 ── Dify Chatflow（通义千问 LLM / 苗绣知识检索 / 万相文生图）
   │
   ├─ SQLite：作品、会话 ID、版本、图层工程、制作参考
   └─ storage/designs：生成图片、预览图和用户导入素材
```

| 层 | 技术 |
| --- | --- |
| 前端 | React 18、TypeScript、Vite 6、lucide-react、react-markdown |
| 后端 | Python 3.10+、FastAPI、Uvicorn、SQLAlchemy 2、Pydantic Settings、HTTPX |
| 存储 | SQLite、本地文件系统 |
| AI 编排 | Dify advanced-chat Chatflow、通义千问 `qwen3.6-plus`、`aliyun-wanx` 文生图工具、知识库检索与重排 |

## 快速开始

### 环境要求

- Node.js 18 或更高版本（含 npm）
- Python 3.10 或更高版本（推荐使用项目验证过的 Python 3.12）
- Windows PowerShell（使用一键脚本时）；也可以按下方步骤手动启动
- 如需 AI 创作：一个可访问的 Dify 服务及已发布的 Chatflow 应用 API Key

没有 Dify Key 时仍可使用网站、苗绣文化目录、自由创作、作品保存和制作参考；AI 创作区会提示“AI 尚未连接”。

### Windows 一键启动

在仓库根目录运行：

```powershell
.\start-dev.ps1
```

如果系统执行策略阻止脚本运行，可使用：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-dev.ps1
```

脚本会根据自身位置查找 `frontend` 和 `backend`，不依赖固定盘符。首次运行会在缺少依赖时创建 `backend/.venv`、安装 Python 包并执行 `npm install`（需要联网），随后分别启动后端和前端。

打开 <http://127.0.0.1:5173>；后端 API 文档位于 <http://127.0.0.1:8000/docs>。

### 手动启动（Windows / macOS / Linux）

**后端终端：**

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

macOS / Linux 可将创建和激活虚拟环境的命令替换为：

```bash
python3 -m venv .venv
source .venv/bin/activate
```

**前端终端：**

```bash
cd frontend
npm ci
npm run dev
```

需要精确复现 Python 依赖组合时，可用 `requirements-lock.txt` 代替 `requirements.txt`：

```powershell
python -m pip install -r requirements-lock.txt
```

## 配置 Dify

复制 `backend/.env.example` 为 `backend/.env`（一键脚本不会自动创建这个文件，请手动执行一次 `Copy-Item backend/.env.example backend/.env`；不创建也可以启动，但会使用默认配置），然后按需修改：

```env
DIFY_BASE_URL=http://localhost/v1
DIFY_API_KEY=你的Chatflow应用密钥
DIFY_FILE_HOSTS=
DIFY_TIMEOUT_SECONDS=180
```

| 变量 | 说明 |
| --- | --- |
| `DIFY_BASE_URL` | Dify API 根地址，通常以 `/v1` 结尾，必须是后端所在机器可访问的地址。 |
| `DIFY_API_KEY` | 已发布 Chatflow 应用的 API Key，只保存在后端 `.env`，不会发送到浏览器。 |
| `DIFY_FILE_HOSTS` | 可选。Dify 将生成文件存放在受信任 CDN/对象存储时，填写逗号分隔的主机名；留空时只信任 Dify 自身主机。 |
| `DIFY_TIMEOUT_SECONDS` | 可选。AI 请求超时秒数，默认 180。 |

数据存储与其他设置同样可在 `backend/.env` 中调整，默认值、示例格式见 [backend/.env.example](backend/.env.example)。修改后请重启后端。

> **安全提示：** 不要提交 `backend/.env`，不要把真实 API Key 写入 README、截图或前端代码。若密钥曾意外公开，请立即在 Dify 中撤销并重新生成。

## 导入与配置 Dify Chatflow

`dify/` 目录包含本项目的 Dify 导出文件：

- [AI-Zhimeng-chatflow.ifpkg](dify/AI-Zhimeng-chatflow.ifpkg)
- [AI-Zhimeng-chatflow.yml](dify/AI-Zhimeng-chatflow.yml)

在 Dify 中可任选一种格式尝试导入。导入后的必要步骤：

1. 按 Dify 提示安装工作流使用的插件依赖（通义千问 `langgenius/tongyi` 和万相文生图 `itgo067/aliyun-wanx-text2img`）。
2. 将 `knowledge_base/` 中的苗绣知识文档导入到**你自己的** Dify 知识库。建议确认合适的分段策略，并开启混合检索与重排。
3. 导出文件保留了原 Dify 环境的知识库 `dataset_id`。导入后，请把工作流中的 **苗绣文化知识检索**、**苗绣文化问答检索** 两个节点重新绑定到你的知识库。
4. 确认 `qwen3.6-plus` 模型、`qwen3-rerank` 重排模型和 `aliyun-wanx` 工具在你的 Dify 工作空间中可用（模型与插件具体配置以导出文件为准）。
5. 发布应用并创建 API Key，填入 `backend/.env` 的 `DIFY_API_KEY`，重启后端。

详细说明和插件版本见 [Dify 工作流说明](dify/README.md)。项目完整复现还需要相同的知识库内容、索引配置、模型和参数；AI 生成结果本身受远程模型影响。

## 项目结构

```text
.
├── backend/                  FastAPI 后端
│   ├── app/
│   │   ├── api/              接口路由
│   │   ├── core/             配置与数据库连接
│   │   ├── data/             苗绣文化条目数据
│   │   ├── models/           SQLAlchemy 模型
│   │   ├── schemas/          Pydantic 数据结构
│   │   └── services/         Dify 调用、文化数据、设计资产逻辑
│   ├── .env.example          环境变量示例（复制为 .env 后填写）
│   ├── requirements.txt      后端依赖范围
│   └── requirements-lock.txt 依赖版本锁定
├── dify/                     Dify Chatflow 导出文件与导入说明
├── docs/                     技术说明、开发历程、实训报告与工作流图
├── frontend/                 React + Vite 前端
│   ├── public/assets/        产品模板、纹样 SVG、馆藏参考与例图
│   ├── src/                  前端源码
│   ├── package.json
│   └── package-lock.json
├── knowledge_base/           苗绣知识库 Markdown 资料
├── 纹样图/                   原始纹样素材
├── storage/                  本地数据目录（仅保留 .gitkeep 占位）
├── .gitattributes
├── .gitignore
└── start-dev.ps1             Windows 一键启动脚本
```

## 数据与隐私

- 默认 SQLite 数据库：`storage/database/ai_zhimeng.db`，首次启动自动创建数据表。
- AI 生成图片与自由创作预览：`storage/designs/<作品 ID>/`。
- 本机配置：`backend/.env`。
- `.gitignore` 已排除密钥文件、本地数据库与作品数据、Python 虚拟环境、`node_modules`、前端构建产物、便携运行环境、日志和压缩包等，不应提交到仓库。
- 仓库中只保留空的 `storage/database/.gitkeep` 与 `storage/designs/.gitkeep`，不包含开发者的真实 API Key、会话历史或历史作品数据。

## 文档与素材

- [AI织梦 · 苗绣文创设计智能体实训报告](docs/AI织梦_实训报告.docx)：实训目标、实施过程、测试结果、成果与附录（Word，约 2.1 MB）。
- [技术实现与可复现说明](docs/技术实现与可复现说明.md)：关键算法、验证流程与复现步骤。
- [开发历程](docs/开发历程.md)：从前期准备、工作流搭建到迭代中遇到的问题。
- [工作流总览图](docs/images/workflow.png)。
- [馆藏参考照片来源与许可](frontend/public/assets/reference/SOURCES.md)：每张参考照片的作者、原始页面与页面标示许可。
- `frontend/public/assets/culture-examples/manifest.json` 记录了文化目录例图的裁切来源；`knowledge_base/` 文档保留资料出处与使用边界说明。

### 素材许可提醒

仓库目前**未附代码 LICENSE**；公开上传前请确认你拥有代码的发布权限并选择合适的许可证。

- 馆藏参考照片：作者、原始链接与许可状态见 [SOURCES.md](frontend/public/assets/reference/SOURCES.md)；三张无图案产品底图的生成提示也记录在该文件。
- 6 个可编辑 SVG 纹样（`frontend/public/assets/motifs/`）是原创现代演绎素材，并非馆藏实物复原。
- `纹样图/` 原始素材与 `frontend/public/assets/culture-examples/` 中的例图来自项目素材包；其来源与再利用授权**尚待核实**。如仓库将设为公开，请先确认图片的再分发许可，或暂以私有仓库保存。
- 苗绣知识库中的文字与链接用于文化研究与设计参考；具体引用和使用限制以知识库文件中的说明及原始来源为准。
