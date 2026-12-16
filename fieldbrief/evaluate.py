"""要求核对 50 个事实点并记录每份简报的人工修改时间。"""

import csv
import math
import statistics
from pathlib import Path


def load(name):
    with Path("examples/" + name + ".csv").open(encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


facts = load("facts")
tasks = [f"T{i:02}" for i in range(1, 11)]
if sorted((r["任务"], r["事实点"]) for r in facts) != [
    (t, str(i)) for t in tasks for i in range(1, 6)
]:
    raise SystemExit("请检查 10 个任务各自的 5 个事实点")
for r in facts:
    if not all(
        r[k].strip()
        for k in ["冻结的标准答案及证据", "基线依据或错误原因", "改造依据或错误原因"]
    ):
        raise SystemExit("请先填写标准答案和两组判断依据。")
for k in ["基线得分", "改造得分"]:
    if any(r[k] not in ("0", "1") for r in facts):
        raise SystemExit("每项请填 0 或 1")
    score = sum(int(r[k]) for r in facts)
    print(f"{k} {score}/50，覆盖率 {score / 50:.1%}")
times = load("measure")
if sorted(r["编号"] for r in times) != tasks:
    raise SystemExit("请核对任务编号")
for k in ["基线分钟", "改造分钟"]:
    vals = [float(r[k] or 0) for r in times]
    if any(not math.isfinite(n) or n <= 0 for n in vals):
        raise SystemExit("请填写两组核查时间（正数）")
    print(k, "平均", round(statistics.mean(vals), 2))
