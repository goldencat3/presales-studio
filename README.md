# Presales Studio

[![验证与部署](https://github.com/goldencat3/presales-studio/actions/workflows/verify.yml/badge.svg)](https://github.com/goldencat3/presales-studio/actions/workflows/verify.yml)

**检索测试 20 题全部命中，能向客户承诺整套知识库可用吗？** 还要看客户要求验证什么。如果代理商能打开内部折扣表，命中率再高也不能交付。

Presales Studio 帮助售前把客户的一句话变成可以验证的条件。Fieldbrief 负责拜访、需求确认和方案设计，PoC Bridge 记录每一版方案测了什么、结果怎样、哪些承诺仍缺证据。

**[体验 Fieldbrief](https://goldencat3.github.io/presales-studio/)** · **[体验 PoC Bridge](https://goldencat3.github.io/presales-studio/?product=poc)** · [三分钟演练](03_售前实操.md) · [下载源码](https://github.com/goldencat3/presales-studio/archive/refs/heads/main.zip)

## 沿着一条客户需求体验

打开 [Fieldbrief 演练项目](https://goldencat3.github.io/presales-studio/)，从客户访谈开始。下表中的文件均来自合成演练。

| 售前要解决的问题 | 在哪里操作 | 标准输出 |
| --- | --- | --- |
| 第一次见客户，怎么问到真实业务流程？ | 客户访谈 → 拜访提纲。围绕最近一张工单记录触发、角色、系统、例外和影响 | [拜访提纲和流程表](examples/售前流程/01-客户拜访提纲.xlsx) |
| “要查得准”怎么验收？ | 整理纪要，核对草稿，导出澄清表，导回客户反馈，逐项确认 | [澄清表](examples/售前流程/02-需求澄清表.xlsx) · [客户版验收表](examples/售前流程/03-客户版验收表.xlsx) |
| 公司能提供什么？哪些能力有条件？ | 产品与服务 → 导入目录，或在本机按公司名查询并复核公开资料 | [公司目录模板](examples/售前流程/04-公司产品与服务目录模板.xlsx) |
| 为什么选这套组合？ | 方案设计 → 核对能力和权重 → 本地生成方案或 AI 定制。比较实现方式、缺口和风险 | [方案比较表](examples/售前流程/05-方案比较表.xlsx) |
| 测到哪一步可以对客户下结论？ | 选方案发起 PoC，选择本轮需求，登记实测或导入结果，再进入 PoC 验证报告 | [单项验证 PDF](examples/售前流程/06-单项PoC验证报告.pdf) · [整套进度 PPT](examples/售前流程/09-整套方案PoC进度.pptx) |

**同一套方案，两个结论。** 在「搜索结果测试」依次登记演练首测和复测。20 道题的正确段落都进入前五，检索项可行。回到「执行与复测」，代理商是否能从回答、引用链接看到内部价格仍待验证。对照[单项汇报](examples/售前流程/07-单项PoC汇报.pptx)和[整套进度](examples/售前流程/08-整套方案PoC进度.pdf)，查看两份文件如何限定结论。下载的澄清表用于看格式，回填时请用你当前项目导出的原表。

![从拜访提纲到客户确认](fieldbrief/docs/discovery.png)

两款产品可单独运行，也可用整合版传递需求。在线演示无需账号或 API Key，数据保存在当前浏览器。请使用模拟资料。联网调研、录音转写、模型调用和团队服务需在本地启动。

## 另一组演练 · 门户迁移复测

打开 [PoC Bridge 演练项目](https://goldencat3.github.io/presales-studio/?product=poc)，客户需要在迁移资料门户后追溯每一次下载。首轮测试同时发现查询慢、下载记录不完整。

1. 进入 **执行与复测**，找到 R01，点 **演练复测**。200 次审计查询的 P95 降至 2,131 毫秒，错误率为 0.5%，达到约定标准。
2. 在 **需整改** 查看 R03。38 次下载仍有 1 次缺少记录。即使速度达标，项目也要暂缓交付。
3. 在 **PoC 验证报告** 选择 R01 或同时选择 R01、R03，对比两份报告的结论。所选范围始终写进文件。

[两项需求的 PDF](examples/门户迁移-两项可行性验证.pdf) · [完整报告](examples/门户迁移-验证报告.pdf) · [可编辑 PPT](examples/门户迁移-复测汇报.pptx) · [内部访谈样表](examples/售后知识库-需求验收表.xlsx)

![按需求核对验证结论和报告范围](poc-bridge/docs/delivery.png)

在 [Fieldbrief](https://goldencat3.github.io/presales-studio/) 中，可以试用另一组知识库选型案例。选择 **评分与成本**，配置权重、必须项、依赖和互斥条件，再比较两套组合。目录覆盖、引用核实和实际测试分别记录。客户修改验收条件后，旧测试记录仍可追溯，新版本需要重新验证。

![按确认的验收条件比较候选方案](fieldbrief/docs/design.png)

<a id="quickstart"></a>
## 本机运行

直接打开 [离线整合版](demo/Presales-Studio-v2.html) 下载后的 HTML 文件即可运行基础功能。需要 AI 时使用 Python 3.12 或更高版本。

```bash
git clone https://github.com/goldencat3/presales-studio.git
cd presales-studio
python3 fieldbrief/launch.py
```

也可双击 Mac 上的 [启动调研.command](fieldbrief/启动调研.command) 或 Windows 上的 [启动调研.bat](fieldbrief/启动调研.bat)。打开 [本机工作台](http://127.0.0.1:8767/)，结束时在终端按 Ctrl+C。在线演示、单文件和本机工作台各自保存数据，迁移前请备份。

- **自带模型**　仅需文字模型可跳过 GPT Researcher 安装。在「AI 模型设置」选择 OpenAI、DeepSeek、阿里云百炼（北京）、硅基流动或管理员配置的兼容服务。支持资料分析、产品提取、按需求设计方案、方案解读、纪要整理和报告摘要。服务端按会话暂存凭据，最长两小时，使用后可主动清除。
- **公开网页调研**　按启动提示安装 GPT Researcher，另配 OpenAI 和 Tavily。录音转写单独使用 OpenAI。模型和搜索费用由用户承担，确认授权后再提交内容。
- **小团队协作**　参考 [Fieldbrief](fieldbrief/docs/team.md) 和 [PoC Bridge](poc-bridge/docs/team.md) 的部署说明。两个服务分别使用 SQLite，支持角色控制、版本恢复与并发冲突检查。请勿直接将本地服务暴露到公网。

## 工程与测试

| 核心逻辑 | 实现 |
| --- | --- |
| 来源与证据 | [本地 BM25 检索、原文定位与版本比对](fieldbrief/metrics.js) |
| 需求确认 | [访谈表、脱敏、客户回填与修订校验](fieldbrief/discovery.js) |
| 公司目录 | [按公司调研、来源和逐字引文校验](fieldbrief/library_ui.js) |
| 方案设计 | [能力对应、按权重计分、AI 提案检查和版本失效](fieldbrief/design.js) |
| 产品组合 | [依赖、互斥和必须项约束](fieldbrief/solutions.js) |
| AI 调用 | [会话隔离、调用确认与模型输出校验](fieldbrief/model_gateway.py) |
| 跨应用交接 | [修订号、差异合并与旧版保护](poc-bridge/handoff.js) |
| 量化验收 | [响应时间与错误率](poc-bridge/metrics.js) · [前几条命中率与全部结果的权限核对](poc-bridge/ranking.js) |
| 交付文件 | [范围选择](poc-bridge/report_ui.js) · [PDF 分页](poc-bridge/pdf_export.js) · [可编辑 PowerPoint](poc-bridge/briefing.js) |

核心检查使用 Node.js 22 和 Python 3.12。浏览器验收使用 Playwright 与临时测试库。外部模型、转写与搜索使用模拟响应，无需真实密钥。

```bash
python3 tools/check.py
python3 tools/build_pages.py
python3 -m pip install playwright openpyxl python-docx
python3 -m playwright install chromium
python3 tools/browser_checks.py
```

[持续集成](.github/workflows/verify.yml) 同时检查两款产品、三份离线 HTML 的可复现性和静态演示。主分支验证通过后，只将 `_site/index.html` 部署至 GitHub Pages。

## 数据与使用范围

新建项目默认限制本页面调用外部 AI、搜索和转写。演练和旧项目请单独检查「资料隐私」。客户版表格不取原话、确认人和内部追问字段，仍需复核自由文本。自动脱敏不能识别全部敏感信息，也不处理录音。限制外发不能阻止手动导出、团队同步或撤回已提交的请求。浏览器数据和导出的备份没有额外加密。不要把真实客户资料放进在线演示或公开仓库。

示例中的客户关系、人员、预算、评分和测试数据均为虚构。厂商文档短引文保留[原始出处](fieldbrief/docs/evidence.md)，实际选型前需复核最新版本和适用范围。图标授权声明保留在 [icons.js](fieldbrief/icons.js)。产品提供测试计划、结果核算和记录管理，真实环境操作需要授权测试人员执行。AI 草稿须人工核对，验收结论不能代替客户签收。
