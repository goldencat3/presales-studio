# Fieldbrief · 客户与竞品调研助手

基于 [GPT Researcher](https://github.com/assafelovic/gpt-researcher) Python SDK 的售前调研工作台。把公开资料和研究草稿转成可逐条复核的证据卡，交付客户拜访简报或方案比较清单。

![证据卡、待核实项和人工审查](docs/preview.png)

## 无密钥试用

下载、解压，使用新版浏览器打开 `legacy.html`。前端不自动搜索网络。点击来源链接会访问对应网站。内置案例演示方法，未声称与涉及的机构存在业务合作。

1. 在“深势科技 · 玻尔科研助手”点击“筛选资料”。试搜 SciMaster，查看支持检索的公开摘录。另有一条**刻意缺乏依据的模拟预算主张**，不可当作真实客户信息。
2. 进入“审核”，开始计时，打开出处核对原文语境和版本，填审核人后确认。把引用改成正文中不存在的语句，观察确认被撤回。
3. 进入“拜访简报”，生成并修改提纲。将未证实采购意愿转成预算及决策流程问题。下载 Markdown 与审核记录，或打印 PDF。[示例简报](examples/brief.md)
4. 切换“海岬云”模拟案例，两个来源对同一指标给出不同值。先核对版本、地区和时间。没有可靠结论就保留待验证，有依据再排除过期项或分开口径。用“Azure App Service 与虚拟机”查看比较模板。
5. 支持空白任务、增补卡片、保存及恢复本地 JSON。修改目标会保留证据，换客户请新建。仅导入可信文件，进度与审批标志均无签名，关闭前保存。

## 上游与改造边界

```mermaid
flowchart LR
 A[公开调研主题] --> B[GPT Researcher 拆解搜索与起草]
 B --> C[收集原始来源与结构化主张]
 C --> D[去重和逐字引文核对]
 D --> E[人工复核]
 E --> F[公开事实与分析推断]
 E --> G[待验证问题及实施前提]
```

- 上游提供 `GPTResearcher`、`conduct_research()`、`write_report()` 和 `get_research_sources()`。本仓库独立调用 SDK，未复制或重写上游研究引擎。使用上游代码请查看对应版本的许可文件。
- `research.py` 定义两类研究指令、提取单行 JSON，并将 URL 与 SDK 实际收集的正文关联。仅模型提供的网址不会生成原文。结构不合格时仍可从原始材料录入。最多保留 30 个来源，每份正文截取前 24,000 字符，最多解析 30 条模型主张。截断可能造成漏检。
- `engine.js` 对链接去锚点，按相同主张与网址去重。只有可用 HTTP(S) 格式地址、逐字引文命中且人工确认的候选项才能进入事实栏。链接可访问性、来源权威性和语义仍靠人工判断。手填资料与内置摘录也需回到原网页核对。
- `app.js` 管理编辑、排除理由、计时和导出。相同“主体、版本与指标”字段有不同值时提示冲突。未做自动单位换算或语义判重。审改计时从点开始计时到暂停或进入简报，补充修改请继续计时。导出前勿把推断写成确认事实。

## 复现 SDK 路径

Python 3.12，建议独立虚拟环境。上游依赖体积较大，首次安装需要网络。只看页面可直接导入 [回放样例](examples/sdk-replay.json)。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python research.py --out research-bundle.json
```

Windows 可用 `.venv\Scripts\Activate.ps1` 激活。默认回放加载 `gpt-researcher==0.17.0`，运行研究与写报告入口，将搜索、规划、子任务、生成响应替换为固定样本。通过“导入调研包”打开 JSON。回放用于检查接口和数据流，不衡量真实检索质量。未使用 MCP 检索器，相关可选模块提示不影响回放。

## 联网研究

将 `OPENAI_API_KEY` 与 `TAVILY_API_KEY` 作为环境变量配置。默认 Tavily 搜索、OpenAI gpt-4o-mini 和 text-embedding-3-small，允许环境变量覆盖。确认主题仅含获准外发的公开内容。联网可能计费，可在服务商侧限制用量。建议在隔离的低权限环境中运行，勿赋予内网访问或云管理权限。网页及模型输出均视作不可信。

```bash
python research.py --live --topic "玻尔 SciMaster 公开的文献核验能力" --out customer.json
python research.py --live --compare --topic "App Service 与 Azure VM 承载下载门户的运维责任" --out compare.json
```

导入对应结果文件，若缺正文、模型返回格式异常或抓取失败，请核对上游草稿和实际来源，必要时手工补录。记录中“快照时间”指收集时间，发布日期未知时保留未知。工具没有自动访问私人资料库、识别客户内部预算或确认采购的能力。

## 测试和评价

```bash
node --test tests/*.test.js
python -m unittest discover -s tests
```

核心规则测试只需 Node.js 22+ 与 Python 3.12 标准库。SDK 回放另按上文运行。GitHub Actions 覆盖核心测试。

[10 个任务的 50 项核对表](examples/facts.csv)提供核对方向和起始网址。先人工冻结每项标准答案、来源、原文和时间。用同一模型、检索范围、配置和证据快照，对照上游通用报告与改造后输出。按同一审查阶段评分。每项只有结论正确且有可核验的支持原文才得 1 分，缺答或证据不支持计 0 分。分别附上依据或错误原因。独立记录从拿到初稿到完成核查、补查、改写和导出的[人工分钟数](examples/measure.csv)。运行 `python evaluate.py` 计算两组覆盖率和平均审改时间。数据表默认留空，不预填效果。请勿提交真实调研包或含未公开资料的评测记录。


### 可选浏览器回归

在虚拟环境中安装 Playwright 和 Chromium 后，运行本地页面的导入、编辑、审核、导出和窄屏检查。若已有 Chromium，可通过环境变量 `CHROMIUM_PATH` 指定路径。

```bash
python -m pip install playwright
python -m playwright install chromium
python tests/smoke.py
```
