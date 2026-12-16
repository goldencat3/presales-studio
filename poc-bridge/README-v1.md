# PoC Bridge · 售前需求分析与 PoC 协作助手

将客户原话、能力依据、验收条件和实测结果放在同一行。适合在验证前确认边界，在验证后交接未通过项。个人演示项目，内置资料及测试结果全部为合成样例。

![需求、条款和工具轨迹](docs/preview.png)

## 第一次运行

下载并解压，用新版 Chrome、Edge 或 Safari 打开 `legacy.html`。页面无需安装依赖，不请求云服务。刷新前请用“保存进度”下载 JSON，协作方式是文件交接。只导入可信文件，进度文件不提供签名或加密。导入进度后需重新签核。

1. 以“伙伴资料门户”开始，点击“整理需求与检索证据”。核对访问隔离、审计记录、部署方式这三条需求的来源和版本。
2. 到“人工核验”。将第二条的验收条件细化为“授权管理员查 D01 最近 7 天，返回完整且不含第 8 天记录，耗时不超过 3 秒”。填写演练结果“用例 T02 耗时 4 秒”，选“未通过”。另两条填入自己的演练记录及判断。
3. 填审核人，生成报告。可打印或导出 Markdown。查看 [含失败项的示例](examples/report.md)。签核表示已审阅，允许保留失败项。
4. 切换场景。试试“资料冲突”中两份互斥的条款、“工具超时”中的重试和替代证据，或“训练区选型”中的现场勘查。新场景会覆盖当前工作，请先存档。

## 处理链

```mermaid
flowchart LR
 A[客户原话] --> B[分句与约束提取] --> C[筛选生效版本和检索条款]
 C --> D[人工核验]
 C -.可选.-> E[受限拟稿助手] --> D
 F[模拟轨迹或 Azure CLI 快照] --> D
 D --> G[对应表与问题清单]
```

| 位置 | 设计和边界 |
|---|---|
| `engine.js` | 分句去重，按场景和关键词归类，提取数字单位、标记模糊词。未归类保留。按类别和生效版本过滤，用字词一元、二元集合的余弦相似度排序。分数只用于排序。不同文本一律提示疑似冲突，可能误报。 |
| `app.js` 与 `ui.js` | 管理条款、审核、导入导出。改动输入或资料会重置核验。签核检查字段和状态，无法代替审核人判断真实内容。 |
| `rag_draft.py` | 可选的检索增强生成路径。模型选择需求编号，读取已检索的条款，返回带编号建议或转人工。最多 4 轮、3 次不同编号的只读查询。拒绝未查过的引用。编号合法仍需核实语义。 |
| `azure_probe.py` | 可选只读查询，由操作员独立执行。模型无云账户权限。脚本不会部署应用、变更角色或下载业务文件。 |

默认使用规则和模板。小规模资料容易检查，适合验证工作流。多义词、长段落、间接表述和混合单位仍需手工核对。资料变多后可在同一组漏检案例上比较语义检索与混合检索。当前没有向量数据库、模型微调或多人在线协作。

## 可选 · 检索增强拟稿

使用 Python 3.12，标准库即可。在“证据与工具”导出 `request.json`，在导出文件所在目录运行脚本，按实际位置调整路径。

```bash
python rag_draft.py request.json
```

默认用脚本模拟首次查询。导入 `advice.json`。当原话或候选条款不匹配时会拒绝导入。若需真实模型，通过环境变量安全设置 `DASHSCOPE_API_KEY`，确认数据已脱敏且获准外发后运行下方命令。默认使用阿里云百炼北京地域兼容接口和 `qwen-plus`，可通过 `DRAFT_MODEL` 更换支持 JSON 输出的模型。会发送需求原话和模型选中的依据，可能计费。每次拟稿仅覆盖部分条款。

```bash
python rag_draft.py request.json --live
```

## 可选 · Azure 只读快照

在本人获授权的测试订阅登录新版 Azure CLI。确认拥有目标账户读取、角色分配读取及活动日志查询权限。以下变量分别指存储账户完整资源 ID 与应用托管身份的对象 ID。

```bash
az login
python azure_probe.py --storage-id "$STORAGE_ID" --principal "$PRINCIPAL_ID"
```

在“需求整理”导入 `azure-snapshot.json`。超时最多重试一次。仅显示存储账户部分属性、指定范围及其上级的角色和过去 24 小时的管理事件数（最多 100）。角色列表可能遗漏容器级或组授权。管理事件不能证明业务下载成功。仍须用测试账号执行正、反例，记录请求编号、业务日志及实际结果。设备场景走人工复核。

## 测试和计时

```bash
node --test tests/*.test.js
python -m unittest discover -s tests
```

Node.js 22+ 和 Python 3.12。单元测试使用离线样本与模拟调用。GitHub Actions 使用同一组命令。[20 个固定案例](examples/cases.json)覆盖常规、缺资料、模糊表达、冲突和失败。测试运行速度不代表人工节省时间。

配对评测时冻结相同的条款和验收清单，交替使用手工与工具两种顺序。从阅读纪要开始到人工复核结束，包含查漏、纠错和等待。在 [计时表](examples/measure.csv) 填写两组分钟数、遗漏与引用错误，再运行 `python evaluate.py`。比较两组中位数，检查质量是否下降。未填数据不会给出结论。提交前勿覆盖公开模板或误传客户文件。

[Azure CLI 角色查询](https://learn.microsoft.com/cli/azure/role/assignment) · [存储账户查询](https://learn.microsoft.com/cli/azure/storage/account) · [活动日志](https://learn.microsoft.com/cli/azure/monitor/activity-log) · [阿里云百炼](https://help.aliyun.com/zh/model-studio/)


### 可选浏览器回归

在虚拟环境中安装 Playwright 和 Chromium 后，运行本地页面的导入、编辑、审核、导出和窄屏检查。若已有 Chromium，可通过环境变量 `CHROMIUM_PATH` 指定路径。

```bash
python -m pip install playwright
python -m playwright install chromium
python tests/smoke.py
```
