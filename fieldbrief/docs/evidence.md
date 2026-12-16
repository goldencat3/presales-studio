# 选型证据与核对方法

客户打算在售后知识助手里同时支持型号、故障码和自然语言提问。百炼 Knowledge 与 Azure AI Search 处在不同产品层次。这里仅选了能影响同一业务决策的检索、导入和权限问题。两套平台的总体交付范围、合规条件和成本需要单列。

## 初访前怎样用

| 议题 | 已查看的官方资料 | 还要问客户什么 | 怎样设计首轮验证 |
|---|---|---|---|
| 混合检索 | [百炼知识检索](https://help.aliyun.com/zh/model-studio/rag-knowledge-retrieval) · [Azure 混合搜索](https://learn.microsoft.com/zh-cn/azure/search/hybrid-search-overview) | 最近一次按故障码检索失败时，用户输入了什么？有没有同义说法？ | 固定同一份已授权文档和有标准答案的问题，分组记录正确段落进入前五条的比例。 |
| 重排序 | [百炼知识库效果优化](https://help.aliyun.com/zh/model-studio/rag-optimization) · [Azure 语义排名](https://learn.microsoft.com/zh-cn/azure/search/semantic-search-overview) | 顶部结果质量和响应时间哪个更重要？ | 在同一产品内固定首轮候选结果，比较开启重排前后的首条命中率及 P95 耗时。Azure 前 50 条指参与语义排名的候选上限，不能等同最终返回条数。 |
| 导入限制 | [百炼创建知识库](https://help.aliyun.com/zh/model-studio/rag-knowledge-base) · [Azure Blob 索引器](https://learn.microsoft.com/zh-cn/azure/search/search-how-to-index-azure-blob-storage) | 文件大小和页数的分布怎样？从网页上传还是同步对象存储？ | 百炼控制台每批文件数与 Azure 索引器单个 Blob 的处理上限不可直接比较。用双方实际配置分别导入同一批合规样本，并检查尾页是否可检索。 |
| 检索筛选 | [百炼知识检索 API](https://help.aliyun.com/zh/model-studio/knowledgesearch) · [Azure 文本查询筛选器](https://learn.microsoft.com/zh-cn/azure/search/search-filters) | 哪些字段区分产品线、版本和适用日期？ | 两份文档用相同标题、不同版本。记录字段缺失和版本筛选两种情况下的候选结果。 |
| 权限边界 | [百炼权限管理](https://help.aliyun.com/zh/model-studio/permission-management-overview) · [Azure 文档级访问控制](https://learn.microsoft.com/zh-cn/azure/search/search-document-level-access-overview) | 谁负责授予和撤销每份文档的阅读权限？变更需多久生效？ | 百炼所引段落讨论知识库管理操作授权，无法由此推得最终用户的文档级权限。Azure 文档级权限需核对数据源、身份、索引与 API 版本。用两个部门的授权测试账号核对检索、答案、引用和撤权后的表现。 |

若客户将跨部门隔离列为必须项，两套方案都应等实测和负责人确认后再作验收判断。缺少资料时保留待确认，避免将未知能力当作零分或满分。

## 资料说明

2026-12-16 逐条请求 10 个中文官方文档页面并核对短摘录。`corpus.js` 中的 `date` 取自阿里云网页的 `last-modified` 或微软网页的 `ms.date` 元数据，取原值前十位。该日期用于追踪文档版本，独立于核对日期和功能上线日期。微软页面部分标题使用 Foundry IQ（Azure AI Search）名称。界面简称 Azure，对应 Azure AI Search 服务。

`text` 是按 HTML 文本节点拼接后的短上下文，`quote` 是其中连续的原文片段。节点之间可能多出空格，特别是链接、表格和加粗处。`claim` 与 `value` 由人工整理供审核。两条文本相同或均有引用，也不能据此判断业务效果相同。

## 复查页面是否更新

在仓库根目录运行以下可选脚本，需联网和 Node.js、Python 3、requests、beautifulsoup4。仅访问代码中预先列出的官方文档域名。脚本报告变更，不会覆盖工作台的审核记录。

```bash
python -m pip install requests beautifulsoup4
python - <<'PY'
import json
from subprocess import check_output
from urllib.parse import urlsplit

import requests
from bs4 import BeautifulSoup

rows = json.loads(check_output(["node", "-p", "JSON.stringify(require('./corpus.js'))"]))
for row in rows:
    source = urlsplit(row["url"])
    assert source.scheme == "https" and source.hostname in {"help.aliyun.com", "learn.microsoft.com"}
    response = requests.get(row["url"], timeout=25, allow_redirects=False)
    if response.status_code != 200:
        print(row["title"], response.status_code, "需人工检查网址")
        continue
    document = BeautifulSoup(response.content, "html.parser")
    text = " ".join(document.stripped_strings)
    key = "last-modified" if row["vendor"] == "百炼" else "ms.date"
    tag = document.find("meta", attrs={"name": key})
    date = tag.get("content", "")[:10] if tag else ""
    match = row["text"] in text and row["quote"] in row["text"]
    print(row["title"], date, "摘录仍匹配" if match else "需重新定位",
          "日期已变化" if date != row["date"] else "")
PY
```

原文或日期变化时先查产品范围和上下文，再决定是否更新证据。网页改版也可能只改变排版或标点。
