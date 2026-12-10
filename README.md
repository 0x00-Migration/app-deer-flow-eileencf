# DeerFlow for Dopame OS

[Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) 参赛作品（SH-184，A 档）：把字节跳动开源的超级智能体 [DeerFlow](https://github.com/bytedance/deer-flow) 迁移到 Dopame OS。DeerFlow 让一个智能体带着沙箱、记忆、技能和子智能体去完成要花几分钟到几小时的任务：联网研究并写出带来源的报告、写代码并在沙箱里跑、读你上传的文件做分析、生成图表和文档。

这个仓库**没有改 DeerFlow 的代码**：DeerFlow 原样从它的 v2.2.0 发布版构建，本仓库只管怎么在 Dopame OS 上把它启动起来（后端入口、配置、打包），以及 Dopame 的窗口和浏览器不一样的几处（在后端转发网页时兜住）。

## 评审速查

**验收时怎么填模型**（DeerFlow 要一个支持工具调用的、OpenAI 兼容的对话接口；包里不带模型）：装好后，在终端运行下面一行，换成你的接口地址（写到 `/v1` 为止）和模型名，接口要密钥就在最后加第三个参数。打开 DeerFlow 之前或之后运行都可以；DeerFlow 正开着的话，运行完关掉它的窗口再打开。

```sh
curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-deer-flow-eileencf/main/scripts/set-model.sh | sh -s -- http://192.168.1.20:8000/v1 qwen3-32b
```

它改的是 `~/.local/share/acde/apps/deer-flow/config.yaml` 里 `models:` 下 `name: default` 那段的 `base_url`、`model`、`api_key` 三行（还没打开过时先按包里的模板写出这个文件），别的不动；也可以照「配置模型」一节直接改这三行。搜索用默认的 DuckDuckGo，不用配。

**还没填模型时能验什么**：不靠模型的部分照常能用——注册登录；新建对话（问题会存进左侧列表，关掉再开还在）；回形针上传、「用 DeerFlow 打开」、拖文件夹进窗口（文件附到输入框上）；窗口的「文件」菜单；导出 Markdown / JSON / Word；各页的无障碍树；总管的 `list_conversations`、`read_conversation`、`open_conversation`、`export_word`。要模型的是回答本身：提问后约 9 秒，对话里出现一行 DeerFlow 原版的英文提示「The configured LLM provider is temporarily unavailable after multiple retries…」（不弹窗、不卡住），总管的 `ask`、`analyze_files`、`follow_up` 返回 `ok: false`。（12-09 在 CES 版镜像上用模板里的占位地址实测。）

装好、填好模型（「怎么装」「配置模型」两节，约 5 分钟）后，按下表逐条看；每条的详细步骤和实测记录在后面对应的节里。准备：在「文档」里放一个 `sales.csv`（三个城市 10 月的销售额）和一个 PDF。

| 项 | 做什么 | 应该看到 |
|---|---|---|
| 核心 1 注册登录 | 第一次打开，填邮箱和 8 位以上密码建管理员；设置 › 账号里退出，再登录 | 进到工作区；退出后是登录页，登录回来 |
| 核心 2 联网研究 | 问「调研 SQLite 最新稳定版：版本号、发布日期、三个主要变化，附来源链接」 | 几十秒到几分钟后出报告，带来源链接 |
| 核心 3 写代码运行 | 问「写一个 Python 脚本算 1 到 1000 的素数个数和它们的和，运行它，把结果存成 CSV」，点 CSV 的「下载」 | 168 个、和 76127；CSV 存进「下载」，右下角有提示 |
| 核心 4 上传分析 | 回形针 › 上传文件，选 PDF 和 `sales.csv`，问「总结这份文档，再按 CSV 算各城市占比，画一张饼图」 | 总结对得上，数算对，图在右侧文件面板 |
| 核心 5 关掉再开 | 关窗口，从启动器再开，点开刚才的对话追问 | 仍登录，对话都在，追问用到之前的数据 |
| 新功能 1 用 DeerFlow 打开文件 | 文件管理器里对 `sales.csv` 选「打开方式 › DeerFlow」 | 新对话的输入框上附着 `sales.csv` |
| 新功能 2 导出 Word | 对话页右上角「导出 › 导出为 Word（存到「文档」）」 | 右下角提示存好，文件管理器里有「文档/DeerFlow/<标题>.docx」；拷到装了 Word / WPS / Pages 的电脑上打开，问答、表格、图都在（这个系统里还没有能打开 .docx 的程序，见「已知问题」） |
| 新功能 3 交给整个文件夹 | 把一个带子文件夹的文件夹从文件管理器拖进窗口（或「文件 › 打开文件夹…」） | 输入框上附着 `<文件夹>.zip`，问它里面的表，回答用到各个文件 |
| 新功能 4 窗口菜单 | DeerFlow 在前台时看屏幕顶上的菜单栏 | 「文件」菜单：新对话、打开文件…、打开文件夹…、导出为 Word、做完自动存到「文档」、设置… |
| 新功能 5 做完自动存 | 勾上「文件 › 做完自动存到「文档」」，再做一次核心 3 | 做完后右下角提示，CSV 已在「文档/DeerFlow/<标题>」 |
| 总管能操作 | 看 DeerFlow 各页的无障碍树（新对话、对话、设置） | 看得见的按钮、链接、菜单项都有名字，总管能按名字点 |
| 总管能调用 | `acdev action deer-flow ask '{"question":"…"}' --session vm`（共 8 个操作） | 返回回答、生成的文件和对话编号，左侧多了这个对话 |

打开 DeerFlow 后约 10 秒，窗口底部会出现系统的「DeerFlow 没有响应 [强制关闭]」，约半分钟后自己消失，这期间页面照常能用，**不要点「强制关闭」**。评审用的镜像（`dopameos-20261208-1`）上每次打开都会出现，较早的镜像上只在开机后第一次打开时出现，CES 通道 12-09 发布的 `dopameos-20261209-1` 上没有出现；原因在系统窗口引擎加载页面那几秒，详见「已知问题」。

不用桌面的自动测试：`bun e2e/desktop.ts`（几秒，新功能 3–5）和 `scripts/test-package.sh .acde`（打包后，核心功能和总管的 8 个操作），CI 每次推送都跑，见「自动测试」。

## 怎么装

在 Dopame OS（x86_64）的终端里运行：

```sh
curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-deer-flow-eileencf/main/install.sh | sh
```

装完从应用启动器打开 **DeerFlow**，第一次打开是「Create admin account」页，填邮箱和密码就是这台机器上 DeerFlow 的管理员。然后按下一节填好要用的模型。不用装 Python、Node 或别的依赖：Python 3.12 和 DeerFlow 的全部依赖都在包里。

- 脚本做了什么：下载本仓库 CI 构建并测过的最新安装包（GitHub Release 里的 `deer-flow-linux-x64.tar.gz`，约 385 MB，装好后约 1.2 GB；中途断线会接着下，不用重来），校验 SHA-256，再整个放进 `~/.local/share/acde/packages/deer-flow`，这是 Dopame 查找应用的目录。
- **如果脚本提示「请注销再重新登录」**：说明这台机器上 `~/.local/share/acde/packages` 是刚建的。Dopame 会话只监视登录时就存在的这个目录，所以要注销再登录一次，启动器里才会出现 DeerFlow。以后更新不用再注销。
- 指定版本：`DEERFLOW_VERSION=build-<编号> sh install.sh`，编号见 Releases 页面。
- 更新：先关掉 DeerFlow 的窗口，再运行一遍同一条命令。账号、对话、文件和填好的模型都在另一个目录（见「数据在哪」），不受影响。
- 卸载：`rm -rf ~/.local/share/acde/packages/deer-flow`。要连数据一起删，再删数据目录（见「数据在哪」）。
- 装自己从源码打的包：`sh install.sh .acde`（不下载，直接装本地打好的包），完整步骤见「从源码打包」。

**在哪个系统上测的**：**评审用的环境**——CES 版 acdev `1.2.3-ces.7`（主办方给本仓库的适配合并请求指定的版本）和它的 `acdev vm fetch` 取的镜像 `dopameos-20261208-1`（acdes 0.2.1-ces.12）；12-10 在这个环境的全新虚拟机上，从 GitHub Release 照本 README 原样装好、走完核心五条、总管调用和几项新功能，见「核心功能怎么验」的 12-10 一节。之前还测过 Dopame OS 公开下载通道的三个镜像，每条实测记录都写明了用的哪个：`dopameos-20261205T020004Z`（12-05，acdes 0.2.1_ces.7，引擎 `acde/1.1.1-ces.2`）、`dopameos-20261203T125313Z`（12-03，acdes 0.2.1）和 12-07 晚换上的 `dopameos-20261205T104051Z-reexported`（基于 NixOS）。12-10 还在 CES 通道 12-09 发布的 `dopameos-20261209-1` 上做了冒烟测试（同一节）。同一个安装包这些镜像都能用；不同的地方见「为 Dopame OS 做的适配」和「已知问题」。

### 数据在哪

| 镜像 | 数据目录 |
|---|---|
| 12-05 的镜像、基于 NixOS 的镜像 | `~/.local/share/acde/apps/deer-flow` |
| 12-03 的镜像 | `~/.local/share/acde/storage/app-deer-flow/backend-data`（这个镜像上应用的 `apps/` 目录在内存里，关掉就没了，DeerFlow 自己换到这里，日志里会写一行 `data in …: … is not on disk`） |

里面是 `config.yaml`（DeerFlow 的配置，含模型）、`extensions_config.json`（「能力中心」里技能和 MCP 服务的开关，第一次打开时写出，见「与原项目不同」里画图那一条）、`.deer-flow/`（SQLite 数据库：账号、对话、运行记录；每个对话的上传文件和输出文件）、`deer-flow.log`（DeerFlow 的日志）。

数据目录之外，DeerFlow 只写你的「下载」文件夹（点「下载」、导出 Markdown / JSON 存的文件）、「文档/DeerFlow」（导出的 Word）和总管的 `save_file` / `export_word` 指定的文件夹（「文档」「下载」或「桌面」下的 `DeerFlow` 文件夹）；交给它的文件夹只读、不改；「用 DeerFlow 打开」时 DeerFlow 正在启动的那几秒，文件暂存在系统给应用的私有文件夹（`~/.local/share/acde/files/deer-flow/opened/`），附上后删掉。

## 配置模型

DeerFlow 需要一个**支持工具调用**（function calling）的、OpenAI 兼容的对话接口：vLLM、llama.cpp 的 `llama-server`、Ollama 的 `/v1`、LM Studio，或者在线服务都可以。包里不带模型；没填模型就打开的话，`config.yaml` 里是占位的地址，对话会报连不上。

在终端里运行（换成你的地址、模型名和密钥，没有密钥就省掉第三个参数；打开 DeerFlow 之前或之后运行都可以）：

```sh
curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-deer-flow-eileencf/main/scripts/set-model.sh | sh -s -- http://192.168.1.20:8000/v1 qwen3-32b
```

脚本找到 `config.yaml`，只改里面 `default` 这个模型的三行（`base_url`、`model`、`api_key`），原文件留一份 `config.yaml.bak`，再试着访问一次这个地址的 `/models`，告诉你通不通、模型名在不在列表里。还没打开过 DeerFlow 时，脚本先按安装包里的模板写出 `config.yaml`（就是第一次打开时会写的那份），放在「数据在哪」表里的两个目录（DeerFlow 用哪个看镜像，另一个用不到），再改这三行。**DeerFlow 正开着的话，改完关掉它的窗口再打开**，新模型才生效。

也可以直接用文本编辑器改「数据在哪」里那个 `config.yaml`（先打开 DeerFlow 一次让它写出来），`models:` 下面第一段就是：

```yaml
  - name: default
    display_name: Default model
    use: langchain_openai:ChatOpenAI
    base_url: http://127.0.0.1:8000/v1  # 接口地址，写到 /v1 为止
    model: your-model-name              # 这个地址上的模型名
    api_key: no-key                     # 密钥（接口不要密钥时随便写）
```

- 地址要从 DeerFlow 的沙箱里能访问到。模型跑在别的机器上就写那台机器的局域网地址；跑在同一台机器上时，用本机的局域网地址比 `127.0.0.1` 稳妥（应用在自己的沙箱里运行，`127.0.0.1` 是否指向本机没有实测）。
- 实测用的模型：局域网里一台 DGX Spark 上 llama.cpp 的 `llama-server` 提供的 `Qwen3.8-27B-Uncensored`（27B，支持工具调用）。小模型能聊天，但多步研究、写代码这类任务里工具调用容易出错。
- 「先填模型、再第一次打开」12-09 在 CES 版镜像（ces.7）上实测过：DeerFlow 的配置还没写出时运行上面那行，脚本按模板写出 `config.yaml` 并填好模型、`/models` 能通；再从启动器打开，DeerFlow 用这份配置启动（7.1 秒就绪，数据在 `apps/deer-flow`），`acdev action deer-flow ask` 问一句，26 秒拿到模型的回答。
- 要加更多模型、换搜索服务（默认是 DuckDuckGo，不要密钥；网页正文抓取默认走 Jina AI Reader），按 `config.yaml` 里 DeerFlow 自己的注释改，改完同样关掉再开。

## 怎么用

界面和原版一样：工作区在中文系统上显示中文，注册和登录页是英文（原版如此）。

1. **注册 / 登录**：第一次打开填邮箱、密码（至少 8 位）建管理员；勾着「保持登录」，下次打开直接进工作区。「设置和更多 › 设置 › 账号」里退出登录，之后打开是登录页。
2. **联网研究**：在输入框里直接问，比如「调研 Python 最新稳定版：版本号、发布日期、三个主要新特性，附来源链接」。DeerFlow 会搜索、打开网页、写成报告，回答末尾列出来源，「使用了 N 个来源」可以展开看。长报告会写成文件放在右侧的文件面板里，点「下载」存进「下载」文件夹。
3. **写代码并在沙箱里跑**：比如「写一个 Python 脚本算 1 到 1000 的素数个数和它们的和，运行它，把结果存成 CSV」。DeerFlow 会写脚本、在沙箱里运行、把输出文件给你。
4. **上传文件分析**：点输入框下面的回形针，在弹出的面板里选「上传文件」，选 PDF、CSV、Excel、Word 等文件（可以一次选多个），再问问题，比如「总结这份备忘录，再用 CSV 算各城市的季度增长率，画一张折线图」。评审用的镜像（`dopameos-20261208-1`）上弹出的是系统的文件选择框（标题「…: 打开」，左边点 Documents，选文件后点 Open；也可以按 Ctrl+L 输入路径）。12-05 的 NixOS 镜像（`dopameos-20261205T104051Z-reexported`）上系统的文件选择框出不来，这一步弹出的是 DeerFlow 自带的文件列表：上面切换「桌面 / 文档 / 下载」，点文件选中（可多选），再点「添加」，之后和原版一样（见「为 Dopame OS 做的适配」里文件选择框那一行）。
5. **关掉再打开**：左侧「对话」里是所有历史对话，点开可以接着问，之前上传和生成的文件都在。
6. **用 DeerFlow 打开文件，交给它整个文件夹**：在文件管理器里对 PDF、CSV、Excel、Word 等文件选「打开方式 › DeerFlow」，文件直接附在一个新对话的输入框里，输入问题发送即可；整个文件夹从文件管理器拖进 DeerFlow 窗口，或用窗口菜单「文件 › 打开文件夹…」（见「新功能」）。
7. **导出成 Word**：对话页右上角「导出 › 导出为 Word（存到「文档」）」，对话连同表格和图存成 .docx，放在「文档/DeerFlow」里（见「新功能」）。勾上窗口菜单「文件 › 做完自动存到「文档」」后，每次做完，这次新生成的文件自动存进「文档/DeerFlow/<对话标题>」。
8. **让总管来用**：对系统的总管说「用 DeerFlow 调研……」「让 DeerFlow 分析文档里的 sales.csv」，总管调用 DeerFlow 的操作完成，结果和生成的文件也能让它存进「文档」（见「总管」）。总管自己要有模型：在系统「设置 › 总管和 Agent › 模型服务」里添加一个 OpenAI 兼容的服务，再在「总管用的模型」里选它（全新系统上默认的「pi 默认」没有密钥，对总管说话会回 `No API key found`）。

下载的文件、导出的 Markdown / JSON 都存进「下载」文件夹，导出的 Word 存进「文档/DeerFlow」，右下角会提示存成了什么名字。

更多玩法（技能、子智能体、记忆、定时任务、项目）见原项目的文档；本包里哪些没带，见「与原项目不同」。

## 从源码打包

需要一台 x86_64 Linux（构建要下载约 1 GB，连同下载缓存和打好的包占用约 7 GB 磁盘，几分钟到十几分钟，看网速），装好 `git`、`curl`、`bun` 和 CES 版 acdev **1.2.3-ces.7**（Star Hunter 评审用的版本，本仓库的 `.acde-sdk` 和 CI 也用它）：

```sh
curl -fsSL https://dl.0x00.community/ces/acdev/ces-7/install.sh | sh   # 装 acdev；之后新开一个终端，或按它的提示 export PATH
git clone --recurse-submodules https://github.com/0x00-Migration/app-deer-flow-eileencf.git
cd app-deer-flow-eileencf
bun install
scripts/build-deerflow.sh          # DeerFlow 本身：deerflow/linux-x64/
acdev check --platform linux
acdev build                        # 安装包：.acde/
scripts/test-package.sh .acde      # 可选：用替身模型测一遍核心功能和数据保留
sh install.sh .acde                # 在 Dopame OS 上装这个包
```

`scripts/build-deerflow.sh` 从子模块 `upstream/`（DeerFlow v2.2.0）的已提交内容构建，不会带进任何本地改动：

- Python 部分：[python-build-standalone](https://github.com/astral-sh/python-build-standalone) 的 CPython 3.12.16（自带标准库、可整个搬动的 Python），用 uv 按 DeerFlow 的 `backend/uv.lock` 原样装全部依赖，再装 DeerFlow 自己的两个包（`deerflow-harness`、`deerflow-extension-api`）。网关的代码 `backend/app` 和自带的技能 `skills/public` 照原样复制。
- 网页部分：Node 22 + pnpm 10.26.2（和 DeerFlow 自己的 Dockerfile 一样），按 `pnpm-lock.yaml` 安装，Next.js 以 `standalone` 方式构建（只带运行要用的 `node_modules`）。
- 下载的 CPython、uv、Node 都校验 SHA-256。Node、pnpm、uv 只放在 `.dev/` 里，不装到系统。
- 环境变量：`NPM_REGISTRY`、`UV_INDEX_URL` 换国内镜像源；`SKIP_WEB=1` / `SKIP_PYTHON=1` 只构建一半。

CI（`.github/workflows/check.yml`）每次推送都按上面的步骤（同一版 acdev 1.2.3-ces.7）从头构建、检查、打包并运行 `scripts/test-package.sh`；推到 `main` 时把测过的包发成 Release（`build-<编号>`），`install.sh` 下载的就是它。

## 原项目

- 仓库：[bytedance/deer-flow](https://github.com/bytedance/deer-flow)，版本 **v2.2.0**（提交 `58fc5bd`），以 git 子模块的方式放在 `upstream/`。
- 许可证：MIT（`upstream/LICENSE`）。本仓库自己的代码也用 MIT，见 `LICENSE`；第三方代码和许可证的说明见 `NOTICE`。

## 改了什么

DeerFlow 的代码一行没改。本仓库的文件：

| 文件 | 作用 |
|---|---|
| `acde.config.jsonc` | Dopame 的应用清单：id `deer-flow`、窗口 1000×640、入口 `/`、后端 `src/server.ts` |
| `src/server.ts` | 后端入口（在 Bun 上运行）：启动 DeerFlow 的 Python 网关和 Next.js 网页服务，在同一个地址上按 DeerFlow 自带的 nginx 配置分流；处理 Dopame 窗口和浏览器不一样的几处；关窗口不打断正在写的回答（见下一节）；第一次启动时在数据目录写出 `config.yaml` 和 `extensions_config.json`（见「与原项目不同」） |
| `scripts/build-deerflow.sh` | 从 `upstream/` 构建 Python 网关（带 CPython 3.12）和网页（见「从源码打包」） |
| `src/window/actions.js` | 总管和别的智能体能调用的操作（清单里的 `actions`）的处理函数，由 `src/server.ts` 注入页面（见「总管」） |
| `src/window/desktop.js` | 下载存进「下载」文件夹、「用 DeerFlow 打开」的文件和文件夹放进新对话、「导出为 Word」菜单项、窗口菜单、给没有名字的按钮补名字，由 `src/server.ts` 注入页面（见下一节和「新功能」「总管」） |
| `src/window/word.js` | 把一个对话写成 Word 文档（.docx，不用任何库），给「导出为 Word」和操作 `export_word` 用；里面的 zip 写法也用来把文件夹打包，由 `src/server.ts` 注入页面（见「新功能」） |
| `src/window/file-list.js` | 没有系统文件选择框的镜像上（基于 NixOS 的那个）代替它的文件列表（也用来选文件夹），由 `src/server.ts` 注入页面（见下一节） |
| `scripts/readabilipy-js/` | readabilipy（DeerFlow 抓网页正文用的库）的 Node 依赖：版本和锁文件，构建时装进包里（见下面「与原项目不同」） |
| `scripts/make-config.py` | 生成首次启动写进数据目录的 `config.yaml`：DeerFlow 自己的 `config.example.yaml` 改三处（见下面「与原项目不同」），并检查改后的结果 |
| `scripts/set-model.sh` | 给用户改模型的脚本（见「配置模型」） |
| `install.sh` | 一行安装（见「怎么装」） |
| `scripts/test-package.sh`、`e2e/` | 打包测试：用替身模型按 Dopame 的方式启动安装包，测核心功能、总管能调用的操作和数据保留（见「核心功能怎么验」） |
| `icon.svg` | 图标：DeerFlow 自己的鹿（`frontend/public/images/deer.svg`）放在一块底板上 |

### 为 Dopame OS 做的适配

原版靠 Docker Compose 起 nginx、网关、网页三个容器（或本机 `make dev`）。Dopame 的应用是一个窗口加一个后端进程，所以由 `src/server.ts` 把这三件事做了。下面是 Dopame 和普通 Linux / 浏览器不一样、需要处理的地方，每条都是在虚拟机里实际遇到的：

| 遇到的情况 | 原版会怎样 | 怎么处理的 |
|---|---|---|
| 应用的后端只有一个入口，窗口只连它 | 原版要 nginx 把 `/api/langgraph/*`、`/api/*` 分给网关，其余给网页 | `src/server.ts` 启动网关（`uvicorn app.gateway.app:app`，用包里的 Python）和网页（Next.js `server.js`，用系统的 Bun），各占沙箱里一个本地端口；自己按 DeerFlow 的 `docker/nginx` 配置做同样的分流，包括流式回答（SSE）不缓冲 |
| 刷新页面或窗口重载时，Dopame 会重启应用的后端进程 | 正在写的回答会被打断 | 后端分成两层：Dopame 启动的「前端进程」只把连接原样转给常驻的「引擎进程」（网关 + 网页 + 分流），引擎在自己的进程组里，不随前端重启；没有窗口 30 秒后引擎自己干净地退出。关掉窗口时 Dopame 结束整个沙箱，引擎也随之结束，下次打开重新启动（约 6–10 秒，启动中窗口显示「DeerFlow 正在启动…」并自动刷新） |
| 12-03 的镜像上，应用的数据目录（`ACDE_APP_DATA`）在内存里 | 关掉应用后账号和对话全没了 | 数据目录在内存盘上时，改用应用的存储目录（在磁盘上）；已经有数据的目录优先，所以系统升级后不会换到空目录（见「数据在哪」） |
| 基于 NixOS 的镜像上，沙箱里没有 `/lib64/ld-linux-x86-64.so.2`（系统的动态加载器在 nix-ld 的目录里） | 包里的 Python 启动不了（`ENOENT`） | 引擎启动前检查：加载器不在而系统的在，就在沙箱自己的根目录里放一个指向它的链接，并把系统库目录加进子进程的库路径（这个办法来自 Teable 迁移的实测）。别的镜像上加载器本来就在，这段不执行 |
| Dopame 的窗口收到 HTTP 重定向（307）后，页面换了，但 `location` 还是旧地址 | 打开后显示注册页，地址却还是 `/`；之后 Next.js 按错的地址做跳转，登录后回到原地 | 整页加载（`Sec-Fetch-Dest: document` 或要 HTML）收到的 3xx 一律换成一个 200 的小页面，用 `location.replace(…)` 跳过去，`Set-Cookie` 照样带上；页面里的接口请求不受影响 |
| 窗口做点击命中时，`backdrop-filter` 造出的层叠上下文不参与计算 | 注册、登录页的鹿形背景动画层盖住表单，鼠标点不中输入框 | 在转发的 HTML 里注入一条样式，让这个背景层 `pointer-events: none`（它本来就不该接收点击） |
| 脚本插入的 `<link rel="preload" as="style">` 永远不触发 `load` / `error` | React 19 跳到需要新样式表的页面时一直等这个事件：注册、登录后停在表单上，没有任何报错 | 注入一小段脚本：看到这类 link 就自己 `fetch` 一次，完成后补发 `load` / `error` |
| `display: table` 里的内容增量排版不重做 | 左侧「最近的对话」列表（Radix ScrollArea）高度为 0，看不见 | 注入样式，把 ScrollArea 里那层 `display: table` 改成 `block` |
| 没有 `document.adoptedStyleSheets` | 可拖动的分栏（react-resizable-panels）报 `Cannot read properties of undefined (reading 'push')`，对话页打不开 | 注入脚本，没有这个属性时补一个空数组实现 |
| Web Animations 的 `Animation.startTime` 只能读，不能赋值（浏览器里可读可写） | 页面里的动画库（motion）给它赋值时抛出未处理的 `TypeError: Cannot set property startTime of #<Animation> which has only a getter`，控制台里有报错 | 注入脚本，补一个和浏览器一样效果的赋值：把动画的 `currentTime` 设成时间线从那一刻起走过的时间（乘以播放速度）；引擎有自己的实现时不改 |
| Next.js 的路由向 `/` 要 RSC 数据时，`/` 是重定向 | 退出登录后（`router.push("/")`）窗口停在空白的工作区 | `/` 收到 RSC 请求时回一个纯文本响应，Next.js 认出不是 RSC 数据，就改用整页加载，`/` 再按上面的办法跳到 `/workspace`，未登录时到登录页 |
| 基于 NixOS 的镜像上，应用要系统的文件选择框时什么也不出现（系统日志 `file chooser: fs.pick: no FileChooser portal`：系统的 `xdg-desktop-portal` 服务起不来） | 回形针 › 上传文件没有任何反应，文件传不进去，核心功能「上传文件分析」用不了 | 只在这个镜像上（后端看到系统的 nix-ld 目录、而沙箱里 `/lib64` 没有系统自己的加载器时，即 12-05 的 NixOS 镜像），页面里多注入 `src/window/file-list.js`：文件输入框的 `click()` 改为打开一个自带的列表，列出「桌面」「文档」「下载」（经系统给应用的文件接口 `acde:fs` 只读访问，清单里声明了这三个文件夹）；选中的文件放回同一个输入框并触发 `change`，后面的检查和上传都是 DeerFlow 自己的。别的镜像上仍是系统的选择框：评审用的 `dopameos-20261208-1` 上系统的选择框能弹出、选中的文件能交到页面（`File.type` 是空的，DeerFlow 上传不看它，PDF、CSV 都传上去了，12-10 实测），所以不启用自带列表。环境变量 `DEERFLOW_FILE_LIST=own` / `system` 可以强制选一种 |
| Dopame 的窗口没有标签页，也不保存下载（平台对下载回 501「现在不存文件」） | 文件面板的「下载」按 `target="_blank"` / `window.open` 打开文件地址，窗口直接跳到这个文件、离开了工作区，文件也没存下；「导出 › 导出为 Markdown / JSON」、整次运行的文件打包、技能和记忆的导出用 Blob 加 `download` 属性的链接，点了没有任何反应 | 注入 `src/window/desktop.js`：这两种下载都改成在页面里取到文件内容，经 `acde:fs` 写进用户的「下载」文件夹（清单里声明了它），同名时另起名字（`primes (2).csv`），右下角提示「已存到「下载」文件夹：…」。窗口不再跳走 |
| 应用沙箱里没有 DNS，联网只能走系统给的代理（环境变量 `HTTP_PROXY` / `HTTPS_PROXY`，`127.0.0.1:3128`） | Python 和 curl 认这个变量，研究功能正常；但 Node 自带的 `fetch` 默认不认，图表技能的 `node scripts/generate.js` 报 `fetch failed`（`EAI_AGAIN`），智能体每次画图都要白试几分钟再改用 Python | 网关的环境里加 `NODE_USE_ENV_PROXY=1`（Node 22.21 / 24.5 起支持；12-05 镜像带 Node 26、NixOS 镜像带 Node 24），智能体跑的命令继承它，Node 也走系统代理 |

`backdrop-filter`、preload、`display: table`、`adoptedStyleSheets`、`Animation.startTime`、下载和 NixOS 文件列表这几条注入的样式和脚本，以及「新功能」「总管」用到的 `src/window/word.js`、`src/window/actions.js`、`src/window/desktop.js`，只在转发 HTML 页面时插进 `</head>` 前面（`<style data-dopame-os>`、`<script data-dopame-os>`），别的请求原样转发。普通浏览器里这些改动不起作用也不碍事（没有 `acde:` 模块时什么都不做）。

### 与原项目不同

- **首页**：原版的 `/` 是项目官网的介绍页。这里 `/` 直接进工作区（未登录时到注册或登录页），因为窗口打开就是要用。
- **配置**（`scripts/make-config.py`，其余全是 DeerFlow 的默认值）：
  1. `models` 只留一个要你填的 OpenAI 兼容模型 `default`（原版的示例都注释着，没有可用的模型）。
  2. `run_events.backend: db`（原版默认 `memory`）：对话的消息和执行记录存进同一个 SQLite 数据库，关掉应用再打开还在。原版放在内存里，重启后对话页能从检查点恢复，但 `/api/threads/<id>/messages` 这类接口会变空。
  3. `sandbox.allow_host_bash: true`：默认的本地沙箱（`LocalSandboxProvider`）用系统的 bash 执行智能体的命令，原版不打开就不能跑代码，而跑代码是核心功能之一。在 Dopame OS 上这些命令在应用自己的沙箱里执行（只能碰到应用自己的文件和沙箱放行的网络），不是在整台机器上。
- **包里的 Python 多装了 matplotlib**（3.11.2，按 DeerFlow 的 `uv.lock` 约束，不改它锁定的任何版本）：本地沙箱用这个 Python 运行智能体写的代码。DeerFlow 的依赖里已经有 numpy、pandas、duckdb、openpyxl、pdfplumber、Pillow，唯独没有画图用的 matplotlib，智能体每次画图都要先联网 `pip install`（12-03 镜像上实测一次画图任务因此用了 6 分多钟）。
- **包里带上了 readabilipy 的 Node 依赖**（Mozilla Readability、jsdom 26.1.0、minimist，版本由 `scripts/readabilipy-js/package-lock.json` 锁定）：DeerFlow 抓网页正文用 readabilipy，系统里有 Node（18 及以上）时它用 Mozilla 的 Readability.js 提取正文，前提是这些依赖在它自己的目录里；没有时它会当场 `npm install`。原版 Docker 镜像里这个目录可写，第一次用时就装上了；应用包是只读的，装不上，就一直退回 Python 提取，所以在打包时装好。系统没有 Node 时仍用 Python 提取，和以前一样。
- **图表技能默认关着，图在本机画**：DeerFlow 自带的图表技能（`skills/public/chart-visualization`）用 Node 跑 `scripts/generate.js`，把图表数据发到蚂蚁 AntV 的在线服务 `antv-studio.alipay.com` 出图，回答里放的是那个服务的图片地址。这样有两个问题：图表里的数据发到了外部；Dopame 的窗口不加载外部图片，回答里显示「Image not available」，要智能体再把图下载下来才看得到。所以数据目录里还没有 `extensions_config.json` 时（新装，或从更早的版本更新），后端写出这个文件，把这个技能设成关（只写这一次，之后以你在界面上的设置为准；这和原版在「能力中心」里关掉它是同一个文件、同一个写法）。关着时智能体用包里 Python 的 matplotlib 在本机画图、存成 PNG 放进输出文件。想用在线出图，在「能力中心 › 技能」里把 `chart-visualization` 打开即可。12-05 镜像上同一个「1 到 10 的平方」柱状图：沙箱代理修好前（Node 连不上，见上面的适配表最后一行）7 分 12 秒，修好后走在线服务 2 分 22 秒。
- **没有带的部分**：Docker / Kubernetes 沙箱（`AioSandboxProvider`，Dopame 上没有 Docker）、浏览器工具（要 Playwright 和 Chromium）、飞书 / Slack / Telegram 等渠道（要各自的机器人配置；`lark-oapi` 等依赖在包里，按原版文档配上可以用，没有测）。这些在原版里也是默认关着或要另外配的。
- **包里去掉了用不到的两类 Python 文件**（`scripts/build-deerflow.sh`，约 530 MB；去掉后装好约 1.2 GB）：火山引擎的云 API SDK `volcengine-python-sdk`（约 420 MB，128 个包）只是 Docker 沙箱客户端 `agent-sandbox` 声明的依赖，它和 DeerFlow 都没有导入其中任何一个（构建时检查，一旦有代码导入它就报错停下）；各依赖自带的测试目录（`pandas/tests` 等）。其余照 `uv.lock` 原样装。
- **「智能体」页**是灰的：原版默认就关着自定义智能体（`agents_api.enabled: false`），没有改。
- 没有 nginx，分流由 `src/server.ts` 做；没有 LangGraph Studio 的开发服务器（原版生产部署也不用它）。

## 服务

**随包带的**（都在应用自己的沙箱里运行，不监听沙箱外的端口）：

| 服务 | 版本 | 怎么起、怎么通信 |
|---|---|---|
| DeerFlow 网关（FastAPI + LangGraph 智能体运行时） | DeerFlow v2.2.0，跑在包里的 CPython 3.12.16（python-build-standalone，依赖按 `backend/uv.lock`） | `src/server.ts` 运行 `python3.12 -m uvicorn app.gateway.app:app --host 127.0.0.1 --port <空闲端口>`；端口是启动时向系统要的空闲端口（监听端口 0 再释放），每次可能不同 |
| DeerFlow 网页（Next.js standalone） | DeerFlow v2.2.0，用系统的 Bun 运行 | 同样在 `127.0.0.1` 的另一个空闲端口；它的服务端渲染经环境变量 `DEER_FLOW_INTERNAL_GATEWAY_BASE_URL=http://127.0.0.1:<网关端口>` 回调网关 |
| 分流（代替原版的 nginx） | 本仓库 `src/server.ts` | 和上面两个一起组成「引擎进程」，按 DeerFlow 的 `docker/nginx` 配置把 `/api/*` 等转给网关、其余转给网页；引擎监听 AF_UNIX 套接字 `http.sock`，`engine.sock` 是它活着的标志 |
| 前端进程（Dopame 启动的后端） | 本仓库 `src/server.ts` | 监听清单里的 `PORT`（Dopame 把它换成窗口连接的套接字），把每个连接原样转给引擎的 `http.sock`；每个前端另有一个 `front-<随机>.sock` 表示自己还在，没有前端 30 秒后引擎自己退出 |

套接字文件放在数据目录的 `run/` 下；数据目录的路径太长、放不下套接字文件名时（上限约 100 字节）改放系统临时目录下的 `deer-flow-<数据目录路径的哈希>/`。智能体执行的命令（本地沙箱）用系统的 bash 和常用命令，工作目录在数据目录的 `.deer-flow/` 下；readabilipy 抓网页正文时用系统的 Node（有 18 及以上才用，见「与原项目不同」）。

**现场安装的**：只有模型。DeerFlow 要一个支持工具调用的 OpenAI 兼容接口，地址、模型名和密钥写在数据目录的 `config.yaml` 里（见「配置模型」）。网页搜索用默认的 DuckDuckGo，不要密钥；网页正文抓取用默认的 Jina AI Reader（`r.jina.ai`，不填密钥也能用，有频率限制）。

## 核心功能怎么验

先按「怎么装」装好、按「配置模型」填好模型并关掉再打开一次。下面五条是本项目在 Star Hunter 清单上的核心功能：

1. **注册本地账号并登录**：第一次打开是「Create admin account」页，填邮箱和至少 8 位的密码，点「Create Admin Account」→ 一两秒内进入工作区（新对话页）。「设置和更多 › 设置 › 账号」里退出登录 → 回到登录页；用同一组邮箱密码登录 → 回到工作区。
2. **联网研究**：新对话里问「调研 SQLite 最新稳定版：版本号、发布日期、三个主要变化，附来源链接」→ 几十秒到几分钟后得到一份报告，正文或末尾有来源链接，「使用了 N 个来源」可以展开。
3. **写代码并在沙箱里运行**：问「写一个 Python 脚本算 1 到 1000 的素数个数和它们的和，运行它，把结果存成 CSV」→ 对话里能看到智能体运行脚本的步骤，回答是 168 个、和 76127；右侧文件面板里有脚本和 CSV，可以查看；点 CSV 的「下载」→ 右下角提示「已存到「下载」文件夹：…」，「下载」文件夹里有这个文件。
4. **上传 PDF 或 CSV 分析**：回形针 › 上传文件，选一个 PDF 和一个 CSV（评审用的镜像上是系统的文件选择框，在 Documents 里选后点 Open；12-05 的 NixOS 镜像上是自带文件列表，在「文档」等文件夹里点选后点「添加」），问「总结这份文档，再按 CSV 算各城市的增长率，画一张柱状图」→ 总结与文档内容一致，增长率算对，图（PNG，在本机用 matplotlib 画）在文件面板里，点「下载」存进「下载」文件夹。
5. **关掉再打开，接着问**：关掉窗口，再从启动器打开 → 仍是登录状态，左侧「对话」里刚才的对话都在；点开第 4 条的对话追问一个要用到前面数据的问题 → 答案用的是这个对话里的数和文件。

连着走两遍也一样：第二遍在第一遍留下的账号和对话上做（第 1 条改成直接登录）。下面是自动测试和每次在虚拟机里实测的记录。

12-08 晚之前的记录里写的「可下载」，是指文件的下载地址能取到这个文件（`e2e/core-api.ts` 和实测里都这样查）；那时在 Dopame 的窗口里点「下载」，窗口会跳到这个文件、并不保存（见「为 Dopame OS 做的适配」的下载一行），12-08 晚的版本起才存进「下载」文件夹。

### 自动测试（CI 每次推送都跑）

`scripts/test-package.sh .acde`：不用桌面，按 Dopame 运行应用的方式（全新环境、数据目录、socket 目录、acdev 的 listen 预加载、Bun）启动安装包里的后端，用 `e2e/mock-model.ts` 这个替身模型（本机的 OpenAI 兼容接口，被要求时会调用 bash 工具和展示文件工具）代替真模型，然后用 `e2e/core-api.ts` 走窗口用的同一组 HTTP 接口：

0. 启动前：readabilipy 的 Node 依赖在包里；有 Node 18 及以上时，用包里的 Python 让 readabilipy 提取一个页面，确认走的是 Readability.js、没有去 `npm install`（CI 的 Ubuntu 自带 Node，会跑这一条）。
1. 页面：`/` 用 200 小页面跳到 `/workspace`；未登录时 `/workspace` 跳到注册页；页面里带着上面那几处窗口修正；`/` 收到 RSC 请求回纯文本。
2. 第一次启动写出的 `extensions_config.json` 里图表技能是关的；新装要求先建账号；建管理员后已登录；`/workspace` 进到新对话页。
3. 新建对话，智能体用模型的话回答。
4. 上传一个 CSV；智能体在沙箱里运行 Python 读这个文件、算出合计、写出 `total.txt` 并展示；回答里有结果；这个文件能下载。
5. 总管能调用的操作（`e2e/actions.ts`）：按页面里的脚本原样加载 `src/window/word.js` 和 `src/window/actions.js`，经它注册的处理函数调用（`acde:actions`、`acde:fs` 用替身）：清单声明的操作都有处理函数、没有多的；`ask` 新建对话并回答；`analyze_files` 从「文档」读一个 CSV 上传，智能体在沙箱里用 Python 算出合计并写出文件，返回里有这个文件，进度报出步骤；`follow_up` 在同一个对话里接着做；`list_conversations` 列出这两个对话；`read_conversation` 读出问与答；`save_file` 存进 `文档/DeerFlow`，再存一次另起名字；智能体画一张 PNG、写一份带表格的 Markdown 报告后，`export_word` 把这个对话导出成 `文档/DeerFlow` 里的 .docx，用 Python 的 zipfile 打开、解析每份 XML，查问题、回答、图、报告里的表格、代码和文件清单都在；对话不存在、文件不存在、空问题、`..` 出文件夹、未登录时回对应的错误。
6. 像刷新页面那样重启后端（只重启前端进程）：5 秒内恢复，引擎没有重启；原来的登录还有效，用密码能登录，对话还在列表里，消息还在，智能体在同一个对话里接着做、能读到之前写的文件。
7. 像关掉应用那样一次杀掉全部进程，在同一个数据目录上重新启动，再查一遍第 6 条。

`bun e2e/desktop.ts`（不用安装包，几秒钟，CI 里在打包前先跑）：按页面里的脚本原样加载 `src/window/word.js` 和 `src/window/desktop.js`，`acde:fs`、`acde:window` 和输入框用替身，查「新功能」第 3、4、5 条：从文件管理器拖进来的带子文件夹的文件夹打成一个 zip，里面保留子文件夹、去掉隐藏文件和 `node_modules`，Python 能打开；只有两个文件的文件夹两个文件各自附上；拖进来的单个文件原样附上，`../`、带 `/` 的名字被丢掉；不是文件管理器的拖放留给 DeerFlow；文件夹句柄的拖放、打开文件夹的请求（`open-folder`）都打成 zip；超过 500 个文件只带前 500 个并提示；同一个文件夹拖两次只附一份；窗口菜单「文件」的各项和在新对话页的可用状态；「做完自动存到「文档」」默认关、关着时不看运行，勾上后一次运行（替身接口：先忙两轮、再带两个新文件结束）做完时，两个新文件存进「文档/DeerFlow/<标题>」、旧文件不存，再点一次关掉。

12-07 在一台 x86_64 的 Ubuntu 26.04 机器上对本次的安装包：全部通过（重启后端那步 1 秒恢复，关掉再开那步 6 秒）。12-08 加上第 0 步后再跑（Node 22）：全部通过。12-08 晚加上第 5 步（总管的操作）后再跑：全部通过。12-08 夜第 5 步加上 `export_word` 后再跑：全部通过。

### 在 Dopame OS 虚拟机里用真实的鼠标键盘测

`acdev vm`，屏幕 1280×800，模型是上面说的 `Qwen3.8-27B-Uncensored`。安装包是推送前在本地构建、和本次提交同一份代码（安装方式与「怎么装」相同，只是下载地址换成本地，用 `DEERFLOW_BASE_URL`）。点击和打字走的是 `acdev input`（12-05 镜像；基于 NixOS 的镜像上用和它配套的 acdev 1.2.3-ces.2，12-08 又换 1.2.3-ces.5 测了一遍；公开的 1.2.3 起不了那个镜像），或者 QEMU 送进客户机的鼠标键盘（12-03 镜像上 `acdev input` 找不到应用窗口，系统的文件选择框也只有这种办法能点到），和人操作走同一条路。12-08 下午那一轮用的是 `acdev act`：在窗口的无障碍树里找到按钮、链接、输入框，对它点击或打字（按键事件），启动器和关窗也一样。

**12-10，评审用的环境（CES 版 acdev 1.2.3-ces.7 + 镜像 `dopameos-20261208-1`，acdes 0.2.1-ces.12；全新虚拟机；从 GitHub Release `build-12` 照本 README 原样安装，不用本地构建的包）**：

- 安装：在客户机终端运行「怎么装」那一行，下载、校验、安装共 50 秒，提示注销再登录。还没打开过 DeerFlow 时运行「评审速查」里填模型的那一行：脚本按包里的模板写出 `config.yaml` 并改好三行，报告地址能访问、模型在列表里。重启（等于注销再登录）后从启动器打开，14.2 秒到「Create admin account」页；`deer-flow.log` 里没有错误。
- 核心 1：注册，点按钮到进入工作区 1.11 秒；「设置 › 账号 › 退出登录」回到登录页，用同一组邮箱密码登录 1.08 秒。
- 核心 2（SQLite 最新稳定版）：2 分 37 秒，3.55.0、2026-12-07 发布，三个主要变化，来源是 SQLite 官方的发布历史页和新闻页。
- 核心 3（1 到 1000 的素数）：约 1 分半，168 个、和 76127，智能体在沙箱里运行了 `python primes.py`；点 `primes_1_1000.csv` 的「下载」→ 右下角提示「已存到「下载」文件夹：primes_1_1000.csv」，`~/Downloads` 里的文件是 `count,168`、`sum,76127`。
- 核心 4：回形针 › 上传文件，弹出的是系统的文件选择框（这个镜像上它能用，所以没有换成自带列表）；分两次选备忘录 PDF 和 `sales.csv`，两个都附在输入框上，发出后都上传成功（PDF 1.4 KB、CSV 0.1 KB）。问「总结这份文档，再按 CSV 算各城市的增长率，画一张柱状图」：6 分 42 秒，要点与原文一致（营收环比 +12%、480 万美元，上海店 6 周回本，冷萃占 31%，生豆涨 18%，11 月 15 日前锁合同，杭州开 2 家），深圳 +22.2%、上海 +13.3%、北京 +12.5%，`city_growth_q3_2026.png` 是智能体用包里的 pandas 和 matplotlib 画的。
- 核心 5：关掉窗口，1.45 秒后进程归零；从启动器再开 8.9 秒：仍是登录状态，「对话」页里三个对话都在；打开上传分析那个对话追问「杭州下季度开几家店？上海 11 月按同样的环比大约多少？」：35 秒，2 家、约 192.7（用的是这个对话里的备忘录和数）。
- 总管能调用（`acdev action … --session vm`）：`list_conversations` 列出这几个对话；`ask`「法国的首都是哪里？」22 秒返回「法国的首都是巴黎。」，左侧多了这个对话；`export_word` 把上传分析的对话存成 `文档/DeerFlow/总结这份文档……docx`（`questions: 2`、`pictures: 1`）；`analyze_files` 交「文档」里的 `sales.csv` 问 10 月合计，14 秒答 415（北京 135 + 上海 170 + 深圳 110）。
- 新功能：DeerFlow 在前台时屏幕顶上的菜单栏有「文件」；`acdev open deer-flow` 打开备忘录 PDF → 转到新对话，PDF 附在输入框上；打开文件夹 `q4-sales`（带子文件夹）→ `q4-sales.zip` 附上。
- 对总管说话（系统「设置 › 总管和 Agent › 模型服务」里添加 Spark 上的同一个模型，「总管用的模型」选它；经桌面后端的 `ask` 命令发话）：「用 DeerFlow 列出我最近的三个对话的标题」→ 44 秒，总管调用 `deer-flow.list_conversations`，列出的三个标题和时间都对；「让 DeerFlow 分析文档里的 sales.csv：10 月哪个城市销售额最高、比 9 月涨了多少？」→ 64 秒，总管调用 `deer-flow.analyze_files`，回答上海 170、比 9 月涨 20（+13.33%），DeerFlow 左侧多了这个对话。
- 每次打开 DeerFlow，约 10 秒后都出现「DeerFlow 没有响应」提示条，约 30 秒后消失，期间上面这些操作照常（见「已知问题」）。

**12-10，CES 通道 12-09 发布的镜像 `dopameos-20261209-1`（acdes 0.2.1-ces.15；acdev 1.2.3-ces.7 能起；全新虚拟机；同样从 GitHub Release `build-12` 照 README 安装）**，冒烟测试：

- 安装和填模型同上（共 60 秒）；重启后从启动器打开 11.1 秒到注册页，注册 1.13 秒进入工作区。
- 写代码并运行（1 到 1000 的素数）：56 秒，168 个、和 76127，`prime_stats.csv` 在文件面板里。
- 回形针 › 上传文件弹出系统的文件选择框，选 `sales.csv` 附上并上传（CSV 0.1 KB），问 10 月合计和占比：15 秒，415，北京 32.5%、上海 41.0%、深圳 26.5%。
- 关掉（1.55 秒进程归零）再从启动器打开（8.2 秒）：仍是登录状态，两个对话都在；`acdev action` 的 `list_conversations`、`ask` 正常。
- 两次打开都没有「没有响应」提示（系统日志没有无响应记录）；`deer-flow.log` 没有错误。

**12-08 夜，新功能 2–4（同一个镜像、acdev 1.2.3-ces.7，`KEEP_DATA=1` 覆盖安装；每次改完都先跑一遍上面的自动测试，全部通过）**：

- 窗口菜单：DeerFlow 在前台时，屏幕顶上的菜单栏在「DeerFlow」右边多了「文件」，点开是新对话、打开文件…、打开文件夹…、导出为 Word（存到「文档」）、设置…；新对话页上「导出为 Word」是灰的，进到对话后可点。「设置…」打开设置对话框；「新对话」转到新对话页。把窗口缩到 720 宽（侧栏收成抽屉、页面上没有新对话链接）再试：五项照样可用，「新对话」照样跳转。
- 打开文件夹：「文件 › 打开文件夹…」弹出自带列表的选文件夹模式（标题「选择文件夹」，只列文件夹），点进 `q4-sales` 再点「选这个文件夹」→ 输入框上是 `q4-sales.zip`，提示「已把文件夹「q4-sales」的 5 个文件打包成 q4-sales.zip 附上（保留子文件夹）」（`.cache` 里的隐藏文件没带）。问「解开这个压缩包，按 by-city 里的三张表算每个城市第四季度的合计，再和 summary.csv 对一下」→ 59 秒，智能体解压后用 Python 算出北京 480、上海 390、深圳 460，三城 1335，说明和 summary.csv 逐月一致，还读到 `notes.md` 里深圳 12 月促销的说明。
- 拖进窗口：文件管理器和 DeerFlow 并排，把 `two-notes` 拖进 DeerFlow（`acdev act … drag`，按下、移动、松开）→ `a.txt`、`b.txt` 各自附上；再拖 `sales.csv` → 也附上（原版拖文件进来没反应）。在窄窗口的一个已有对话里拖进 `q4-sales` → 56 毫秒后 `q4-sales.zip` 附在这个对话的输入框上，没有跳到新对话。
- 用 DeerFlow 打开文件夹：DeerFlow 关着时 `acdev open deer-flow /home/tester/Documents/q4-sales` → 约 10 秒后进到新对话，`q4-sales.zip` 附上，只附一份；开着时打开 `two-notes` → 两个文件附上。在窄窗口的对话页上打开 PDF → 转到新对话、PDF 附上。
- 导出 Word：在 q4-sales 那个对话里点右上角「导出」→ 菜单是「导出为 Markdown | 导出为 JSON | 导出为 Word（存到「文档」）」，点最后一项 → 菜单关上，提示「已存到「文档」：DeerFlow/解开这个压缩包……docx」。侧栏里对下午那个画了饼图的对话点「更多 › 导出 › 导出为 Word」（当时打开的是别的页面）→ 存下的是那个对话：拷出来用 macOS 的快速预览渲染，标题、两轮问答、10 月销售额的表格都在，饼图 `october-sales-pie.png` 在回答里「饼图如下」的位置。同一个对话再导出 → `… (2).docx`。
- `export_word`：`acdev action deer-flow export_word '{"conversation_id":"…","folder":"desktop"}' --session vm` → 0.2 秒返回 `saved_to: 桌面/DeerFlow/请总结这份备忘录的要点……docx`，`questions: 2`、`pictures: 1`，桌面上出现 `DeerFlow` 文件夹。
- 文件管理器（这个镜像的「文件」）右键文件夹只有「打开」等，没有「打开方式…」（右键文件有），所以从文件管理器交文件夹用拖的（见「新功能」第 3 条）。

**12-08 晚，加分项（同一个镜像、acdev 1.2.3-ces.7，`KEEP_DATA=1` 覆盖安装，账号和下午的对话都在）**：

- 总管能调用（`acdev action … --session vm`，经系统总管批准，返回带 `untrusted: true`）：DeerFlow 关着时调 `read_conversation`，系统先打开它，7 秒返回下午那个对话最后两条问答和它的 `october-sales-pie.png`。`ask`「写一个 Python 脚本算 1 到 1000 的素数……存成 primes.csv」：47 秒，进度报到「第 3 步：展示文件」，回答 168 个、和 76127，`files` 里有 `primes.csv`。`save_file` 把它存进 `文档/DeerFlow/primes.csv`（客户机里 `head` 出 `count,168`、`sum,76127`）。`analyze_files` 交「文档」里的备忘录 PDF 和 `sales.csv`、要三句话总结和 10 月合计：26 秒，总结与原文一致，合计 415 万元。`follow_up` 问上海占比：41.0%。`list_conversations`、`open_conversation`（窗口转到那个对话）都正常。由操作启动的窗口在总管的工作台上（无障碍树里标 `[stage]`），不出现在你的桌面上，这是系统的安排。
- 下载：从启动器打开 DeerFlow，进到素数那个对话，点「查看此对话的文件」› `primes.csv` 的「下载」（`acdev act` 按名字点）→ 窗口没有跳走，右下角提示「已存到「下载」文件夹：primes (2).csv」（之前已存过一份 `primes.csv`），「下载」文件夹里两个文件都在。「导出 › 导出为 Markdown」→ 存成以对话标题命名的 `.md`。
- 用 DeerFlow 打开文件：DeerFlow 开着时 `acdev open deer-flow /home/tester/Documents/sales.csv` → 转到新对话，`sales.csv` 附在输入框上；问 10 月合计 → 22 秒，回答 415 万元，用的是上传的这个文件。关掉 DeerFlow 再打开备忘录 PDF → 10 秒后进到新对话，PDF 附在输入框上，只有一份（修之前每次启动页刷新都会再收到一次打开请求，附了三份）。
- 无障碍树：逐页查新对话、对话、「对话」「能力中心」「定时任务」页和「设置和更多」菜单、设置对话框，看得见的可操作元素都有名字（补名字之前是「设置和更多」按钮和 GitHub 链接两个）。

**12-08 下午，CES 版 acdev 1.2.3-ces.7（评审用的版本），最终的包完整走两遍**（用 ces.7 对本次提交的代码 `acdev check`、`acdev build`，`scripts/test-package.sh` 全部通过；镜像 `dopameos-20261205T104051Z-reexported`；删掉应用和数据后全新安装）：

- 从源码打包照本 README 走了一遍：在一台 x86_64 Ubuntu 26.04 上用全新的 HOME，按「从源码打包」装 bun（官方脚本）和 acdev（ces-7 的安装脚本），从 GitHub 克隆 `main`（再放上本次改的文件），`bun install`、`scripts/build-deerflow.sh`（2 分 15 秒）、`acdev check --platform linux`（没有提示）、`acdev build`、`scripts/test-package.sh .acde`，全部通过。构建目录连同下载缓存约 7 GB。
- 安装 7 秒，装好 1.6 GB。第一次打开 10.9 秒到注册页，数据目录里写出 `config.yaml` 和 `extensions_config.json`（图表技能关）。运行「配置模型」那一行命令（从 GitHub 取 `set-model.sh`），报告地址能访问、模型在列表里；关掉（1.6 秒进程归零）再开 10.7 秒。
- **第一遍**：
  1. 注册：点「Create Admin Account」到进入工作区 1.13 秒。
  2. 联网研究（SQLite 最新稳定版）：3 分 10 秒，3.55.0、2026-12-07，三个主要变化，来源是 SQLite 官方发布日志、下载页和两篇新闻报道。
  3. 写代码并运行（1 到 1000 的素数）：1 分 56 秒，168 个、和 76127，`prime_stats.py`、`prime_stats.csv` 可下载。
  4. 上传分析：回形针 › 上传文件 › 自带文件列表的「文档」里选中备忘录 PDF 和 `sales.csv` › 「添加 2 个」，要求总结并算 9 月到 10 月的环比、画柱状图：3 分 7 秒，要点与原文一致，北京 +12.5%、上海 +13.3%、深圳 +22.2%；图是智能体用 matplotlib 在本机画的（`city_growth.py` 里 `import matplotlib`，日志里没有图表技能和 AntV 的记录），`city_growth_sep_oct.png` 可下载。
  5. 先在「设置 › 外观」里改成深色，再关掉窗口（1.6 秒进程归零）、从启动器打开（8.0 秒）：仍是登录状态、仍是深色，「对话」里三个对话都在；打开上传分析那个对话追问「杭州下季度开几家店？上海 11 月按同样的环比大约多少？」：29 秒，2 家、约 192.7。
- **第二遍**（在第一遍的数据上）：
  1. 「设置 › 账号 › 退出登录」回到登录页，用同一组邮箱密码登录：1.04 秒进入工作区。
  2. 联网研究（Python 最新稳定版）：约 3 分 50 秒，3.15.2（2026-10-25），三个新特性，7 个来源（python.org 的发布页、What's New、版本状态和几个 PEP）。
  3. 写代码并运行（斐波那契前 30 项的偶数项）：3 分 35 秒，从 0 开始的前 30 项里偶数 10 个、和 257114（正确），`fibonacci.py`、`fibonacci.csv` 可下载。
  4. 新对话里再经自带文件列表上传那两个文件，问备忘录的风险与决策、10 月合计和各城市占比并画饼图：3 分 55 秒，风险（生豆涨 18%）和决策（11 月 15 日前锁定 12 个月合同）对，合计 415、上海 41.0% / 北京 32.5% / 深圳 26.5%；饼图在回答里直接显示（本机生成，不是外部图片）。
  5. 关掉再开（7.9 秒）：仍是登录状态、深色，「对话」里两遍的六个对话都在；打开饼图那个对话追问「合计增长 10%、上海占比不变，11 月上海多少」：49 秒，187。
- 「能力中心 › 技能」里 `chart-visualization` 显示「未启用」；在界面上打开、再关上，`extensions_config.json` 里对应地变成 `true`、`false`。
- 应用沙箱内存峰值 735 MB（上限 4 GiB），没有被限速。`deer-flow.log` 481 行，只有一处 ERROR：Jina 的在线抓取服务对一个网页返回 422（见「已知问题」）。
- 页面控制台（`acdev console`）里有过一条未处理的报错：`Cannot set property startTime of #<Animation> which has only a getter`（窗口引擎的 `Animation.startTime` 只能读，见「为 Dopame OS 做的适配」）。补上之后重新构建、测试，用 `KEEP_DATA=1` 更新到这台虚拟机：数据和登录都在；再把对话页、打开对话并提问（10 秒答对）、设置、能力中心走一遍，控制台只剩 DeerFlow 自己的一条 warn（`Dropped unsupported LangGraph run option: streamResumable`），没有报错。

**12-08，换 acdev 1.2.3-ces.5 再测一遍**（CES 通道 12-08 发布的 acdev，带 libacde 1.1.1-ces.4；用它对本仓库当前代码 `acdev check`、`acdev build` 后打包，`scripts/test-package.sh` 全部通过；镜像仍是 `dopameos-20261205T104051Z-reexported`，因为 `acdev vm fetch` 不论哪个版本取的都是它；全新虚拟机，acdev 1.2.3-ces.5 启动）：

- `acdev check` 只提示项目里的 SDK（`.acde-sdk`，只有类型声明）还是 1.2.3，没跟上 ces.5；构建和运行不受影响。
- 安装 7 秒，装好 1.4 GB，注销重登后启动器里有 DeerFlow。第一次打开 10.96 秒到注册页；运行「配置模型」那一行命令，关掉（1 秒内进程归零）再开 7.5 秒；注册时点按钮到进入工作区 0.97 秒。
- 联网研究（SQLite 最新版本）：1 分 3 秒，回答 3.55.0、2026-12-07 发布，来源是 SQLite 官网首页和 3.55.0 的发布说明。抓网页时 readabilipy 用了包里的 Readability.js，日志里没有 npm 报错。
- 写代码并在沙箱里运行（1 到 1000 的素数）：4 分 34 秒，168 个、和 76127，智能体在沙箱里运行了 `python primes.py`，`primes.py` 可查看。
- 上传文件分析：回形针 › 上传文件，弹出自带文件列表，在「文档」里选中备忘录 PDF 和 `sales.csv`、点「添加 2 个」，要求总结并算 9 月到 10 月的环比、画柱状图：3 分 57 秒，备忘录要点与原文一致，北京 +12.5%、上海 +13.3%、深圳 +22.2%，`city_mom_growth.png`（1800×1200）可下载。图表技能第一次运行 `./scripts/generate.js` 被上游的路径检查拦下（见「已知问题」），智能体把脚本复制到工作区再运行，走在线服务出图。
- 关掉窗口：1 秒内 DeerFlow 的进程归零。再从启动器打开（8.3 秒）：仍是登录状态，「对话」页里三个对话都在；打开上传分析那个对话追问「杭州下季度开几家店，上海 11 月按同样环比是多少」：1 分 1 秒，2 家，约 192.7（智能体用 Python 算的）。
- 应用沙箱内存峰值 974 MB（上限 2 GiB），没有被限速。`deer-flow.log` 224 行，只有一处错误：Jina 的在线抓取服务对一个网页返回 422（它那边从目标网站收数据失败），智能体换了别的页面继续。
- 之后把清单的 `heapMb` 从 512 改成 1024（见「已知问题」），重新构建，`scripts/test-package.sh` 全部通过；用 `KEEP_DATA=1` 更新到这台虚拟机（6 秒）再打开（8.3 秒）：应用沙箱的上限从 2048 MB 变成 4096 MB（限速线 3686 MB），仍是登录状态，三个对话都在，新问一句 6 秒答对。

**12-08，从 GitHub Release 全新安装**（`build-2`，本仓库 CI 构建并测过的包；基于 NixOS 的镜像 `dopameos-20261205T104051Z-reexported`，也就是公开通道现在给的镜像；全新虚拟机；照本 README 原样操作）：

- 在客户机终端运行「怎么装」的那一行命令：从 GitHub 下载、校验、安装共 35 秒，装好 1.4 GB，提示注销再登录；注销重登后启动器里有 DeerFlow。
- 第一次打开 11.05 秒到「Create admin account」页。运行「配置模型」的那一行命令：脚本找到 `config.yaml`，改好三行，并报告这个地址的 `/models` 能访问、列表里有这个模型。关掉再开（7.7 秒）后注册，点按钮到进入工作区 1.41 秒。
- 联网研究（SQLite 最新版本）：41 秒，回答 3.55.0、2026-12-07 发布，来源是 SQLite 官网的发布历史页。
- 写代码并在沙箱里运行（1 到 1000 的素数）：1 分 55 秒，168 个、和 76127，`primes.py` 可查看。
- 上传文件分析：回形针 › 上传文件，弹出自带文件列表，在「文档」里选中备忘录 PDF 和 `sales.csv`、点「添加」，要求总结并算 9 月到 10 月的环比、画柱状图：4 分 9 秒，备忘录要点与原文一致，北京 +12.5%、上海 +13.3%、深圳 +22.2%，`city_mom_growth.png` 可下载（图表技能走在线服务出图）。
- 关掉窗口：2 秒内 DeerFlow 的进程归零。再从启动器打开（8.5 秒）：仍是登录状态，「对话」页里三个对话都在；打开上传分析那个对话追问「杭州下季度开几家店，上海 11 月按同样环比是多少」：54 秒，2 家，192.67（智能体用 Python 算的）。
- 应用沙箱内存峰值 735 MB（上限 2 GiB）。`deer-flow.log` 309 行，只有一处错误：readabilipy（抓网页正文用的库）想往只读的应用包里 `npm install` 它的 JS 依赖而失败，于是退回 Python 提取。之后改成打包时就装好这些依赖（见「与原项目不同」），用 `KEEP_DATA=1` 更新到这台虚拟机再读一个网页（SQLite 3.55.0 的发布日志，三条要点，58 秒）：日志里没有 npm 报错，有 `Readability.js returned the unextracted document; using resolved HTML body`，说明 Readability.js 跑了（这个页面很简单，它返回整页，DeerFlow 按自己的逻辑用页面正文）。

**12-07，12-05 的镜像**（`dopameos-20261205T020004Z`，全新虚拟机）：

- 安装 5–8 秒。从启动器点开到注册页 7.7–11.5 秒。注册：点「Create Admin Account」到进入工作区 1.24 秒；登录 1.18 秒。
- 第一轮：
  - 联网研究（Python 最新版本）：6 分 47 秒，回答末尾列出 python.org、官方文档等来源链接，并写出 `outputs/python-3.14-报告.md`，可下载。
  - 写代码并运行：前 10 个偶数和一个累加，结果正确（和 1089154），`fib.py`、`fib.csv` 可下载。
  - 上传 PDF（自己做的 2 页备忘录）和 CSV，要求总结并算增长率、画图：3 分 22 秒，总结与备忘录一致，增长率表正确（深圳 22.22%），生成的折线图 PNG 中文正常显示。
  - 关掉窗口：DeerFlow 的进程 0 个。再打开：仍是登录状态，历史对话都在，接着上一个对话追问，答案正确（134.44）并写出 `forecast.md`。
- 用 `KEEP_DATA=1` 覆盖安装（更新）后数据都在。在「设置 › 记忆」里加的一条记忆，经过更新、重开、退出再登录都还在，之后的回答按它的要求「结论先说」。
- 第二轮：退出登录回到登录页 → 登录 → 联网研究（SQLite 最新版本，24 秒）→ 写代码（1000 以内的素数：168 个，和 76127，1 分 21 秒）→ 就上传的 PDF 提问（40 秒）→ 关掉再开：6 个对话都在，追问正确（约 $514,000）。
- `deer-flow.log` 613 行，没有错误。内存（应用后端的沙箱）：空闲 624–750 MB，长时间研究后峰值 1167 MB（这个镜像上限 2 GiB），窗口进程 651 MB。
- 回归（换上带 matplotlib 和自带文件列表的包，`KEEP_DATA=1` 覆盖安装）：6 个对话都在；这个镜像有系统文件选择框，自带文件列表不启用。画图（1 到 10 的平方柱状图，存成 `squares.png`）7 分 12 秒完成，图可下载；这次没有再 `pip install`，直接用包里的 matplotlib。时间主要花在先试图表技能的在线服务上：智能体在沙箱里跑的 Node 报 `fetch failed`（`EAI_AGAIN`），查下来是沙箱里没有 DNS、只能走系统代理，而 Node 的 `fetch` 默认不走代理。加上 `NODE_USE_ENV_PROXY=1` 后再更新、再问一次：走在线服务出图，2 分 22 秒，图可下载。（回答里先贴了在线图片的地址，窗口里显示「Image not available」，窗口不加载外部图片；智能体随后把图下载到 outputs 再展示。）

**12-07，基于 NixOS 的镜像**（`dopameos-20261205T104051Z-reexported`，12-07 晚公开通道换上的镜像；系统构建号 26.11.20261121.2786a2a，引擎 `acde/1.1.1-ces.3`；全新虚拟机）：

- 安装 9 秒，装好 1.4 GB；第一次往 `packages` 装应用，按提示注销再登录。从启动器点开到注册页 11.1 秒（第一次），之后 7.7–8.5 秒。日志里有 `no loader at /lib64/ld-linux-x86-64.so.2 in this sandbox: linked it to the system's …` 一行，网关 8.1 秒就绪；数据在 `~/.local/share/acde/apps/deer-flow`（磁盘上）。
- 注册（真实鼠标点、键盘打字）：点按钮到进入工作区 0.94 秒。
- 上传文件分析：点回形针 › 上传文件，系统的文件选择框没有出现（系统日志 `file chooser: fs.pick: no FileChooser portal`）。装上自带文件列表后再点，弹出「选择文件（可多选）」，在「文档」里点 `northwind-q3-memo.pdf` 和 `sales.csv`、点「添加 2 个」，两个文件出现在输入框的附件里；提问发出后两份附件都上传成功（对话里显示 PDF 1.4 KB、CSV 0.1 KB）。智能体读出了备忘录全文，并指出这份 CSV 只有 9 月和 10 月的数据、没有第二季度，问按哪种口径算（DeerFlow 的澄清提问）；选「按现有数据算 9 月→10 月的环比」后继续。回答从开始算共 6 分 26 秒：备忘录要点和原文一致（营收 480 万美元、环比 +12%，上海店 6 周回本，冷萃占 31%，生豆涨 18%，146 人，流失率 9%→6%，杭州开两家店），环比增长率正确（北京 +12.5%、上海 +13.3%、深圳 +22.2%），画出的 `city_growth_q3_q4.png`（左边两个月销售额对比，右边增长率柱状图，中文标签正常）可下载。画图时智能体先按图表技能调在线服务，连不上后改用包里的 matplotlib（见「与原项目不同」）。
- 覆盖安装（`KEEP_DATA=1`，等于再运行一次安装命令）后打开，仍是登录状态，之前的账号和对话都在。
- 关掉窗口：2 秒内 DeerFlow 的进程归零。从启动器再打开：仍是登录状态，左侧对话在；点开上面那个对话接着追问「深圳 11 月按同样的环比增长率大约多少」，26 秒回答，用的是对话里的数（110 和 20/90），但模型自己把乘法算成 135.8（应为 134.44），这是模型算术错误，不是应用丢了上下文。
- 加上沙箱代理的修复（`NODE_USE_ENV_PROXY=1`）后用 `KEEP_DATA=1` 更新：登录和对话都在；「1 到 10 的平方」柱状图约 3 分钟，图表技能走在线服务出图，`squares_1_to_10.png` 可下载。
- 联网研究（Node.js 最新 LTS 版本）：2 分 48 秒，回答 v26.14.0、2026-11-30 发布，列出 Node.js 官方发布博客、发布列表和一个第三方页面作为来源。
- 内存：这个镜像上应用沙箱的上限是 2 GiB（当时清单的 `heapMb` 是 512，上限是它的 4 倍，见「已知问题」），空闲 637 MB，上传分析过程中峰值 837 MB，没有被限速。

**12-07，12-03 的镜像**（`dopameos-20261203T125313Z`，全新虚拟机，这个镜像上应用沙箱的内存上限是 1 GiB，超过 0.9 GiB 会被限速）：

- 第一次往 `~/.local/share/acde/packages` 装应用，按提示注销再登录后启动器里出现 DeerFlow。从启动器点开到注册页 7.6–11.2 秒，数据放在存储目录（日志里那一行 `data in …/storage/app-deer-flow/backend-data`）。
- 注册（真实键盘打字、鼠标点按钮）：点按钮到进入工作区 1.37 秒。
- 联网研究（PostgreSQL 最新版本）：约 1 分半，回答写明 PostgreSQL 19（2026-11-19 发布）和三个新特性，列出官方发布公告、官方发布说明和一篇第三方文章三个来源。
- 内存：启动后 612–624 MB，研究过程中峰值 886 MB，没有触到 0.9 GiB 的限速线。
- 写代码画图（12 个月 4 个城市的销售数据，存 CSV、画折线图）：6 分 21 秒完成，脚本、`sales.csv`、`sales_chart.png` 都可下载；其中智能体先发现没有 matplotlib、联网装上（这之后包里已经带上 matplotlib）。这一轮内存顶到限速线：峰值 931 MB，被限速约 22 万次（`memory.events` 的 high），没有进程被结束。沙箱里窗口进程 468 MB、Python 网关 344 MB、网页服务 138 MB、两个 Bun 进程共约 115 MB。

## 新功能

原版是网页，下面五条它都没有（按规则最多计四条）。为了在 Dopame OS 上能用而做的适配（下载存进「下载」文件夹、自带文件列表等，见「为 Dopame OS 做的适配」）不算在这里。

### 1. 用 DeerFlow 打开文件

**用途**：手边有一份 PDF、表格或文档要分析时，不用先开 DeerFlow、再点回形针、再在文件框里找一遍：在文件管理器里对它选「打开方式 › DeerFlow」，文件直接附在新对话的输入框里，打字提问就行。原版是网页，系统没法把文件交给它。

**怎么做的**：清单的 `mimeTypes` 列出 PDF、CSV、TSV、纯文本、Markdown、JSON、Excel（xlsx、xls）、Word（docx）、PowerPoint（pptx），系统就在这些文件的「打开方式」里列出 DeerFlow，并把文件作为打开请求交给窗口。`src/window/desktop.js` 收到后取出文件，转到「新对话」，放进输入框的文件输入（和回形针选文件是同一个输入、同一个 `change` 事件，之后的检查和上传都是 DeerFlow 自己的）。DeerFlow 没在运行时也一样：系统先打开窗口，启动中的那几秒文件先暂存在应用自己的数据文件夹里，工作区出来后附上；还没登录时登录后附上。

**怎么验**：
1. DeerFlow 开着，在文件管理器里对「文档」里的 `sales.csv` 选「打开方式 › DeerFlow」（或在终端 `acdev open deer-flow ~/Documents/sales.csv`）→ DeerFlow 窗口转到新对话，输入框上方出现 `sales.csv` 附件，右下角提示「已附上 sales.csv，输入问题后发送」。
2. 问「这个表里 10 月三个城市的销售额合计是多少？」发送 → 对话里显示上传的 `sales.csv`，回答用的是表里的数（415 万元）。
3. 关掉 DeerFlow，再对一个 PDF 选「打开方式 › DeerFlow」→ 窗口打开，先显示「DeerFlow 正在启动…」，几秒后进到新对话，PDF 附在输入框上，只附一份。

### 2. 对话导出成 Word，存进「文档」

**用途**：DeerFlow 的研究报告、分析结论常常要交给别人或贴进汇报材料。原版只能把对话导出成 Markdown 或 JSON，拿到 Word 里还得自己排版、图也不在里面。这里直接导出成 Word 文档（.docx），存进「文档/DeerFlow」，交给别人或拷到装了 Word、WPS、Pages 的电脑上就能接着改。

**导出的内容**：对话标题和导出时间；每个问题（带底色的段落）和它最后的回答，回答里的 Markdown 照样排成 Word 格式（标题、加粗 / 斜体 / 行内代码、链接、有序和无序列表、引用、代码块、表格）；智能体在这个对话里画的图（PNG / JPEG，回答里引用到的放在原处，其余放在「图片」一节）；它写成文件的 Markdown 报告（附在后面，同样排好版）；最后是这个对话生成的全部文件的清单。中文用微软雅黑、英文用 Calibri，A4 纸。

**限制**：数学公式（LaTeX）按原文写出，不排版；SVG 图和外部网址上的图不嵌进文档（只嵌这个对话里生成的 PNG / JPEG，最多 30 张）；附在后面的 Markdown 报告最多 5 份。导出的文件在 macOS 的 Pages 和预览里打开过、用 python-docx 读过（12-08 夜），没有在 Microsoft Word / WPS 里打开过。Dopame OS 里现在没有能打开 .docx 的程序（见「已知问题」），所以要拷出来看。

**怎么做的**：`src/window/word.js` 在页面里用 DeerFlow 自己的接口读出对话、消息和文件，直接写出 .docx（Word 文件就是一个 zip 包加几份 XML，不用任何库，也不经过智能体和模型）。`src/window/desktop.js` 在 DeerFlow 的两个「导出」菜单里各加一项「导出为 Word（存到「文档」）」：对话页右上角的「导出」，和左侧对话列表里每个对话的「更多 › 导出」；窗口菜单「文件」里也有一项（见第 4 条）。总管也能调用：操作 `export_word`（见「总管」）。

**怎么验**：
1. 打开一个有图的对话（比如「核心功能怎么验」第 4 条画了柱状图的那个），点右上角「导出」→ 菜单里在「导出为 Markdown」「导出为 JSON」下面多了「导出为 Word（存到「文档」）」，点它 → 右下角提示「已存到「文档」：DeerFlow/<对话标题>.docx」。
2. 在文件管理器里打开「文档/DeerFlow」→ 有这个 .docx。把它拷到装了 Word、WPS 或 Pages 的电脑上打开（或在客户机里用 `unzip -l` 看到 `word/document.xml` 和 `word/media/` 里的图）→ 标题、每个问题和回答、表格、图都在，格式和对话里看到的一致。
3. 左侧对话列表里对另一个对话点「更多 › 导出 › 导出为 Word（存到「文档」）」→ 导出的是那个对话，不是当前打开的；再导出一次同一个对话 → 存成「<标题> (2).docx」，不覆盖。

### 3. 把整个文件夹交给 DeerFlow

**用途**：要分析的往往不是一个文件，而是一个文件夹：一季度的几十张报表、一个项目的文档、一份数据集。原版只能在文件框里一个个选（一次最多 10 个），子文件夹里的还得一层层点进去；把文件夹拖进窗口也没反应。这里把整个文件夹交给 DeerFlow：从文件管理器把文件夹拖进 DeerFlow 窗口，或用窗口菜单「文件 › 打开文件夹…」选一个，文件夹里的文件就附在输入框上，直接问「比较这些表的季度变化」。

**怎么做的**：`src/window/desktop.js` 读出文件夹里的文件（含子文件夹，最深 8 层；跳过隐藏文件和 `node_modules`、`__pycache__`；最多 500 个、45 MB）：不超过 10 个、又都在第一层时，一个个附上；否则打成一个「<文件夹名>.zip」附上，里面保留子文件夹的结构，智能体在沙箱里解开再看（DeerFlow 一次最多传 10 个文件、单个 50 MB，这样整个文件夹都能交过去）。三个入口：
- 拖进窗口：从 Dopame 的文件管理器拖出来的东西，页面里收到的不是文件，只是文件管理器写的一条说明（`application/x-dopame-files`：在哪个位置、哪个路径下、哪几个名字），DeerFlow 自己的拖放什么也拿不到，原版里拖文件、拖文件夹都没反应。这里按这条说明经 `acde:fs` 读出来（清单给了「文档」「下载」「桌面」的读权限）：文件夹照上面的规则附上，单个文件原样附上，附在当前对话的输入框上（在新对话页就是新对话）。从别处拖来的、带文件夹句柄的拖放也接；只有普通文件时仍是 DeerFlow 自己处理。同一个文件夹（同名的附件）已经在输入框上时不会再附一份，提示「已经在对话框里了」。
- 「文件 › 打开文件夹…」：有系统文件夹选择框的镜像上用系统的；基于 NixOS 的镜像上用 DeerFlow 自带的文件列表（「上传文件分析」那一个），换成选文件夹：进到要交的文件夹，点「选这个文件夹」。
- 别的应用或总管用 DeerFlow 打开一个文件夹（`acde:open`；清单的 `mimeTypes` 加了 `inode/directory`，就是文件夹的类型）：和「用 DeerFlow 打开文件」一样，DeerFlow 没在运行时先启动它、再附上。终端里 `acdev open deer-flow <文件夹>` 走的是同一条路。现在这个镜像的文件管理器右键文件夹只有「打开」，没有「打开方式」，所以从文件管理器交文件夹用拖的。

**限制**：拖放靠的是文件管理器那条说明的格式，公开文档里没有写，系统改了格式拖放就会失效（「打开文件夹…」和 `acde:open` 不受影响）；清单只申请了「文档」「下载」「桌面」，从别的位置（如 U 盘）拖进来会提示「读不了」。`e2e/desktop.ts` 在 CI 里每次都把这几个入口走一遍（见「自动测试」）。

**怎么验**：
1. 在「文档」里建一个文件夹 `q4-sales`：`summary.csv`、`notes.md`，子文件夹 `by-city` 里放 `beijing.csv`、`shanghai.csv`、`shenzhen.csv`（每个是 10–12 月的销售额）。DeerFlow 在新对话页，点「文件 › 打开文件夹…」，在列表里点「文档」里的 `q4-sales`，再点「选这个文件夹」→ 输入框上方是一个附件 `q4-sales.zip`，右下角提示「已把文件夹「q4-sales」的 5 个文件打包成 q4-sales.zip 附上（保留子文件夹）」。
2. 问「解开这个压缩包，按 by-city 里的三张表算每个城市第四季度的合计，再和 summary.csv 对一下」发送 → 智能体在沙箱里解压、读表，回答北京 480、上海 390、深圳 460，并说明和 summary.csv 一致。
3. 在文件管理器里把「文档」里只有两个文本文件的 `two-notes` 拖进 DeerFlow 窗口 → 两个文件各自附上（不打包），提示「已附上文件夹「two-notes」里的 2 个文件」。打开一个已有对话，把 `q4-sales` 拖进去 → `q4-sales.zip` 附在这个对话的输入框上，可以接着问。
4. 关掉 DeerFlow，在终端里 `acdev open deer-flow ~/Documents/q4-sales` → DeerFlow 启动，进到新对话后 `q4-sales.zip` 附上，只附一份。

### 4. 窗口菜单

**用途**：DeerFlow 的常用入口分散在侧栏、输入框的回形针和右上角里，原版是网页、没有菜单。这里给窗口加了菜单「文件」：新对话、打开文件…、打开文件夹…、导出为 Word（存到「文档」）、做完自动存到「文档」（第 5 条）、设置…。在 Dopame 桌面上它显示在屏幕顶上的菜单栏里（和别的桌面应用一样），总管也能在无障碍树里找到这些菜单项。

**怎么做的**：`src/window/desktop.js` 用窗口的 `setMenus` 设菜单：「新对话」点侧栏的新对话链接；「打开文件…」转到新对话并打开回形针的选文件（系统文件框，或 12-05 NixOS 镜像上的自带文件列表）；「打开文件夹…」见第 3 条；「导出为 Word」导出当前打开的对话，不在对话里时是灰的；「设置…」用 DeerFlow 自己的快捷键（Ctrl+,）打开设置对话框。还没登录（注册 / 登录页）时，都是灰的。

**怎么验**：
1. 让 DeerFlow 在前台 → 屏幕顶上的菜单栏出现「文件」，点开是上面六项；在新对话页「导出为 Word」是灰的，打开一个对话后变成可点。
2. 点「文件 › 新对话」→ 转到新对话页；点「文件 › 打开文件…」→ 弹出选文件（12-05 NixOS 镜像上是自带文件列表），选一个 CSV → 附在输入框上；点「文件 › 设置…」→ 设置对话框打开。
3. 在一个对话里点「文件 › 导出为 Word（存到「文档」）」→ 和第 2 条的菜单项一样存进「文档/DeerFlow」。

### 5. 做完自动存进「文档」

**用途**：DeerFlow 一次研究或分析常常要跑几分钟，最后生成报告、表格、图。原版要等它做完、打开右侧文件面板、一个个点「下载」（或下载整个 zip 再自己解开）；人走开了，文件就一直留在 DeerFlow 里。打开这一项后，每次做完，这次新生成的文件自动存进「文档/DeerFlow/<对话标题>」，一个对话一个文件夹，在文件管理器里直接能用。

**怎么做的**：窗口菜单「文件」里的勾选项「做完自动存到「文档」」，默认不勾，勾上后一直有效（记在窗口的本地存储里）。`src/window/desktop.js` 看到页面发起一次运行（DeerFlow 的 `POST …/threads/<编号>/runs/stream`，总管的操作发起的 `…/runs` 也算；请求本身原样发出，只看地址），就记下这个对话当时已有的文件，每 3 秒查一次这个对话的运行记录，运行结束后把多出来的文件取下来存进「文档/DeerFlow/<对话标题>」（同名另起名字，不覆盖），右下角提示存了哪几个。只存这次新生成的，之前的不重复存。运行中关掉窗口或整页刷新，这一次就不存了（文件仍在对话里，可以手动下载）。实测时发现 DeerFlow 的网关在运行中把对话的状态报成 `interrupted` 而不是 `busy`，所以看的是运行记录（`…/threads/<编号>/runs` 里有没有 `pending` / `running`），不是对话状态。

**怎么验**：
1. 点「文件」→ 有一项「做完自动存到「文档」」，没有勾；点它 → 右下角提示「已打开…」，再点开菜单是勾着的。
2. 新对话里问「写一个 Python 脚本算 1 到 1000 的素数个数和它们的和，运行它，把结果存成 CSV」→ 做完后几秒，右下角提示「已把这次生成的 N 个文件存到「文档/DeerFlow/<标题>」：…」；文件管理器里「文档/DeerFlow/<标题>」下有这个 CSV（存的是智能体在回答里交出来的文件，也就是右侧文件面板里的那些；它只在沙箱里写过、没交出来的中间文件，比如有时的脚本，不存）。
3. 在同一个对话里接着问「再把结果画成柱状图」→ 做完后只多存了这张图，前面的 CSV 没有再存一份。
4. 再点一次菜单项取消勾选，之后的运行不再存。

## 总管

### 总管能操作

DeerFlow 原版的按钮、链接、输入框、菜单、对话框大多带着名字（文字或 `aria-label`），在无障碍树里能认出来。只有图标、没有名字的有两个，由 `src/window/desktop.js` 补上名字（不改原版代码，页面加进来的同类元素也会补）：侧栏最下面的「设置和更多」菜单按钮，「对话」和「定时任务」页顶上的 GitHub 链接（「DeerFlow 在 GitHub 上的项目页」）。补完后新对话页、对话页、「对话」「能力中心」「定时任务」页、「设置和更多」菜单和设置对话框里，所有看得见的可操作元素都有名字（12-08 晚在虚拟机里逐页查过）。核心功能的五条都能只靠无障碍树操作完成：12-08 下午那一轮实测就是这样做的（`acdev act` 按名字找到元素后点击、打字，见「核心功能怎么验」），不用屏幕坐标。

### 总管能调用

清单的 `actions` 声明了 8 个操作，总管（和别的智能体）可以直接调用，不用操作界面。处理函数在窗口的页面里（`src/window/actions.js`），走的是窗口自己用的同一套 DeerFlow 接口、用窗口里登录的账号，所以总管发起的对话就是普通的对话：出现在左侧列表里，你可以打开接着问。DeerFlow 没在运行时，调用会先启动它（启动中的页面也带着处理函数，不会因为启动慢而超时）。没登录时回 `signed_out`，说明先在窗口里登录。

| 操作 | 做什么 | 参数 | 返回 | 覆盖的核心功能 |
|---|---|---|---|---|
| `ask` | 新建对话，让研究智能体做完一个问题或任务（联网搜索、读网页、写并运行代码） | `question`，可选 `mode`（`flash` / `thinking` / `pro` / `ultra`，默认用窗口里选的） | `conversation_id`、`title`、`answer`、这次生成的 `files`、`steps` | 联网研究、写代码并在沙箱里运行 |
| `analyze_files` | 把「文档」「下载」「桌面」里的文件（最多 10 个）上传到新对话，按要求分析 | `files: [{folder, path}]`、`question`，可选 `mode` | 同上 | 上传文件分析 |
| `follow_up` | 在已有对话里接着问，智能体记得之前的内容和文件 | `conversation_id`、`question`，可选 `mode` | 同上 | 关掉再打开接着问 |
| `list_conversations` | 列出对话（最近更新的在前），可按标题搜索 | 可选 `limit`（1–50，默认 10）、`search` | `conversations: [{conversation_id, title, updated_at, busy}]` | 关掉再打开接着问 |
| `read_conversation` | 读一个对话最后几条问与答和它生成的文件 | `conversation_id`，可选 `last`（默认 10） | `title`、`messages: [{role, text, at}]`、`files` | 关掉再打开接着问 |
| `save_file` | 把对话里生成的一个文件存进「文档」「下载」或「桌面」下的 `DeerFlow` 文件夹，同名另起名字、不覆盖 | `conversation_id`、`file`（文件名或路径），可选 `folder`（默认 `documents`） | `saved_to`（如 `文档/DeerFlow/primes.csv`） | 写代码并运行、上传分析的结果文件 |
| `export_word` | 把一个对话导出成 Word 文档（问答、表格、图、报告），存进「文档」「下载」或「桌面」下的 `DeerFlow` 文件夹（见「新功能」第 2 条） | `conversation_id`，可选 `folder`（默认 `documents`） | `saved_to`、`title`、`questions`、`pictures` | 研究、分析的结果交给别人 |
| `open_conversation` | 在 DeerFlow 窗口里打开一个对话给你看 | `conversation_id` | `opened` | — |

`ask`、`analyze_files`、`follow_up` 标了 `longRunning`：运行中按智能体的步骤报进度（「第 3 步：运行命令」），调用被取消时 DeerFlow 里的这次运行也停下。参数都在处理函数里检查（空问题、`..` 出文件夹、文件夹名不对都回 `bad_args`）。

**怎么验**（`acdev action` 和总管调用走同一条路；在虚拟机的会话里由系统总管按智能体调用来批准，要开开发者模式）：

```bash
acdev action deer-flow ask '{"question":"写一个 Python 脚本算 1 到 1000 的素数个数和它们的和，运行它，把结果存成 primes.csv"}' --session vm
```

→ 进度行之后返回 `ok: true`，`answer` 里是 168 和 76127，`files` 里有 `primes.csv`，DeerFlow 左侧多了这个对话。再用返回的 `conversation_id`：

```bash
acdev action deer-flow save_file '{"conversation_id":"<上一步的编号>","file":"primes.csv"}' --session vm
```

→ `saved_to: 文档/DeerFlow/primes.csv`，文件管理器里能看到。其余几个同理：`analyze_files` 用 `{"files":[{"folder":"documents","path":"sales.csv"}],"question":"…"}`，`follow_up` / `read_conversation` / `export_word` / `open_conversation` 用 `conversation_id`，`list_conversations` 用 `{}`。

`scripts/test-package.sh` 里的 `e2e/actions.ts` 在 CI 里每次都把这些操作走一遍（用替身模型，见「自动测试」）。

## AI 工具

- [Claude Code](https://claude.com/claude-code)（模型 Claude Opus 5.5）：读 DeerFlow 的代码、写 `src/server.ts` 和构建、测试脚本，在 Dopame OS 虚拟机里操作和排查。
- 开发和实测时 DeerFlow 用的模型是局域网里 DGX Spark 上 llama.cpp 的 `llama-server` 提供的 `Qwen3.8-27B-Uncensored`（见「配置模型」）。

## 已知问题

- **日志里会有网页抓取失败的 ERROR 行**：网页正文抓取默认走 Jina AI Reader（`r.jina.ai`，外部在线服务）。它抓某些网站失败时返回 422 等错误，`deer-flow.log` 里记一行 `ERROR`，智能体收到失败后换别的网页继续，回答不受影响。这是外部服务的结果，不是应用出错；DeerFlow 的其他抓取方式（browserless、crawl4ai、Exa 等）也都要另外的服务或密钥，所以保留默认。

- **12-03 的镜像上内存比较紧**：那里应用的窗口和后端共用一个 1 GiB 的沙箱（0.9 GiB 开始限速），DeerFlow 空闲约 620 MB，一次研究到 886 MB，一次画图任务顶到 931 MB 并被限速（变慢，但做完了）。再长的任务（12-05 镜像上见过 1.17 GB）可能超过 1 GiB，那时系统会结束进程。12-03 的镜像已经不是公开通道的最新镜像。

  这个上限跟着清单的 `heapMb` 走：基于 NixOS 的镜像自带的说明（acdes 的 `run.md`「资源上限」）写的是应用沙箱 4 GiB、按 `heapMb` 的 4 倍收紧。上面这些测试时清单写的是 `heapMb: 512`，所以 12-05 的镜像和基于 NixOS 的镜像上都是 2 GiB；现在改成 1024，那两个镜像上就是允许的最高值 4 GiB（`heapMb` 本身是每个窗口的 JS 堆上限，调大只是放宽）。12-03 镜像上的 1 GiB 是不是也按 `heapMb` 算（看起来像 2 倍），没有核实。
- **打开 DeerFlow 后约 10 秒，系统会提示「DeerFlow 没有响应」约半分钟**：工作区页面出现后，窗口底部弹出「DeerFlow 没有响应 [强制关闭]」，大约 30 秒后自己消失；这期间页面照常能用（打字、点按钮、提问都正常），不要点「强制关闭」。评审用的镜像 `dopameos-20261208-1` 上**每次打开都会出现**：12-10 在那里逐帧录屏，同一次开机里关掉再开，提示条从点开后第 9.6 秒挂到第 39.4 秒，系统日志在页面加载那几秒记下 `client … left a ping unanswered for 5s`。12-05 的 NixOS 镜像（`dopameos-20261205T104051Z-reexported`，acdev 1.2.3-ces.7）上只在开机后第一次打开时出现：12-09 重启后逐次测过，页面 1.3 秒内加载完，页面自己的脚本没有卡住（每 100 毫秒打一次点，没有超过 0.5 秒的空档）；忙的是系统窗口引擎的网页线程（`top -H` 里的 `acde-web`），窗口因此有 5 秒没回应系统心跳。新对话页欢迎语上原有一个一直在动的渐变，会让这个线程在页面开着时一直占约 56% 的 CPU，现在已关掉（见 `src/server.ts` 的页面补丁），打开后 CPU 回到 0（12-10 在评审镜像上提示条消失后看，窗口进程 0.7%）。12-10 还试过让「正在启动」页不再每 2 秒整页刷新（这个窗口引擎每刷新一次就重建一次窗口），窗口重建从 3–5 次降到 2 次，提示条照样出现（第 12.4–42.6 秒），所以没有改；卡的是窗口引擎第一次加载 DeerFlow 页面的那几秒，不在本仓库能改的启动和配置里。CES 通道 12-09 发布的镜像 `dopameos-20261209-1`（acdes 0.2.1-ces.15）上同样的安装包打开两次（含开机后第一次），系统日志里没有一条无响应记录，提示条没有出现，看来系统那边已经修了。
- **原版的问题，照原样保留**：本地沙箱的命令检查有时把命令里的 `/2` 这类除法、或图表技能（打开它时）自己写的 `./scripts/generate.js` 当成绝对路径而拒绝执行（`Unsafe absolute paths in command`），智能体会换个写法或把脚本复制到工作目录再跑，最后结果正确，只是多花一两步。
- **导出的 Word 在 Dopame OS 里打不开**：这是系统里缺程序，不是文件的问题。基于 NixOS 的镜像（CES 版）在文件管理器里双击 .docx 没有反应；「打开方式」里的「文稿」打开后提示「编辑器暂时不可用：Document Server 要用 Docker 或 Podman 运行」，干净的系统上两个都没有；快速预览（空格）显示「这种文件这里看不了内容」。导出的文件拷到 macOS（Pages、快速预览）上打开正常，见「新功能」第 2 条。
- `install.sh` 只认 x86_64 Linux。

## 许可证

MIT，见 `LICENSE`。DeerFlow 本身是 MIT（`upstream/LICENSE`），包里随带的第三方组件见 `NOTICE`。
