// 公开资料原文及适用范围见 docs/evidence.md，数据于 2026-12-16 核对。
const Corpus = [
  {
    "title": "百炼 · 知识检索",
    "url": "https://help.aliyun.com/zh/model-studio/rag-knowledge-retrieval",
    "date": "2026-12-03",
    "vendor": "百炼",
    "field": "混合检索",
    "text": "向量检索 + 关键词检索 ：分别通过语义相似度和关键词匹配召回相关切片。",
    "quote": "分别通过语义相似度和关键词匹配召回相关切片",
    "claim": "百炼知识检索将向量检索和关键词检索结合起来召回文档切片。",
    "value": "向量与关键词召回"
  },
  {
    "title": "Azure AI Search · 混合搜索概述",
    "url": "https://learn.microsoft.com/zh-cn/azure/search/hybrid-search-overview",
    "date": "2026-11-09",
    "vendor": "Azure",
    "field": "混合检索",
    "text": "并行运行全文搜索和矢量搜索。",
    "quote": "并行运行全文搜索和矢量搜索",
    "claim": "Azure 混合查询可并行执行全文搜索与向量搜索。",
    "value": "全文与向量并行"
  },
  {
    "title": "百炼 · 知识库效果优化",
    "url": "https://help.aliyun.com/zh/model-studio/rag-optimization",
    "date": "2026-11-24",
    "vendor": "百炼",
    "field": "重排序",
    "text": "排序模型对初步召回的切片进行重排序，决定最终送给大模型的切片顺序。",
    "quote": "排序模型对初步召回的切片进行重排序",
    "claim": "百炼可用排序模型重排初步召回的切片。",
    "value": "召回后重排切片"
  },
  {
    "title": "Azure AI Search · 语义排名概述",
    "url": "https://learn.microsoft.com/zh-cn/azure/search/semantic-search-overview",
    "date": "2026-08-05",
    "vendor": "Azure",
    "field": "重排序",
    "text": "重新调整过程仅使用文本。 即使结果包含超过 50 个结果，也只有前 50 个结果进入语义排名。",
    "quote": "只有前 50 个结果进入语义排名",
    "claim": "Azure 语义排名最多处理初始结果中的前 50 条。",
    "value": "前 50 条参与语义排名"
  },
  {
    "title": "百炼 · 创建知识库",
    "url": "https://help.aliyun.com/zh/model-studio/rag-knowledge-base",
    "date": "2026-12-03",
    "vendor": "百炼",
    "field": "导入限制",
    "text": "页面上传文件，一次最多 50 个，单个不超过 150 MB",
    "quote": "一次最多 50 个，单个不超过 150 MB",
    "claim": "创建百炼知识库时，控制台页面单批最多上传 50 个文件，单个不超过 150 MB。",
    "value": "页面每批 ≤50 个，每个 ≤150 MB"
  },
  {
    "title": "Azure AI Search · Azure Blob 索引器",
    "url": "https://learn.microsoft.com/zh-cn/azure/search/search-how-to-index-azure-blob-storage",
    "date": "2026-11-25",
    "vendor": "Azure",
    "field": "导入限制",
    "text": "Blob 内容不能超过定价层的 索引器限制 。 Blob 索引器限制涵盖 Blob 的最大大小以及 Foundry IQ 从 Blob 中提取的字符数。",
    "quote": "Blob 内容不能超过定价层的 索引器限制",
    "claim": "Azure Blob 索引器的单个 Blob 大小上限与所选服务层级有关。",
    "value": "Blob 导入上限取决于层级"
  },
  {
    "title": "百炼 · 知识检索 API",
    "url": "https://help.aliyun.com/zh/model-studio/knowledgesearch",
    "date": "2026-12-01",
    "vendor": "百炼",
    "field": "检索筛选",
    "text": "总字节数不超过 80,000。非结构化知识库仅允许 tags 和 meta 两种 key，数组长度不超过 1,000。",
    "quote": "非结构化知识库仅允许 tags 和 meta 两种 key",
    "claim": "百炼知识检索 API 对非结构化知识库限定了筛选键，可使用标签或元数据。",
    "value": "非结构化库按 tags、meta 过滤"
  },
  {
    "title": "Azure AI Search · 文本查询筛选器",
    "url": "https://learn.microsoft.com/zh-cn/azure/search/search-filters",
    "date": "2026-11-09",
    "vendor": "Azure",
    "field": "检索筛选",
    "text": "筛选器适用于属性为 filterable 的字段上的文本和数字（非函数）内容。",
    "quote": "筛选器适用于属性为 filterable 的字段",
    "claim": "Azure 文本查询可在设置为 filterable 的字段上筛选。",
    "value": "按可筛选字段过滤"
  },
  {
    "title": "百炼 · 权限管理",
    "url": "https://help.aliyun.com/zh/model-studio/permission-management-overview",
    "date": "2026-12-07",
    "vendor": "百炼",
    "field": "权限边界",
    "text": "可在 RAM 控制台 创建 自定义策略 ，仅授予所需操作的权限。 知识库相关 Action： sfm:CreateIndex 、 sfm:UpdateIndex 、 sfm:DeleteIndex 、 sfm:SubmitIndexJob 。",
    "quote": "可在 RAM 控制台 创建 自定义策略 ，仅授予所需操作的权限",
    "claim": "百炼允许用 RAM 自定义策略授予指定知识库管理操作的权限。",
    "value": "RAM 管理操作授权"
  },
  {
    "title": "Azure AI Search · 文档级访问控制",
    "url": "https://learn.microsoft.com/zh-cn/azure/search/search-document-level-access-overview",
    "date": "2026-12-08",
    "vendor": "Azure",
    "field": "权限边界",
    "text": "查询时，权限筛选会检查与索引记录关联的权限元数据。",
    "quote": "权限筛选会检查与索引记录关联的权限元数据",
    "claim": "Azure 的文档级权限筛选在查询时检查索引记录关联的权限元数据。",
    "value": "查询时检查权限元数据"
  }
];
if (typeof module !== "undefined") module.exports = Corpus;
