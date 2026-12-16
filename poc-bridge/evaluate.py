"""核对二十个配对案例，包含人工审改耗时。"""

import csv
import math
import statistics
from pathlib import Path

with Path("examples/measure.csv").open(encoding="utf-8-sig") as f:
    rows = list(csv.DictReader(f))
if sorted(r["编号"] for r in rows) != [f"P{i:02}" for i in range(1, 21)]:
    raise SystemExit("请保留 P01 至 P20 各一条")


def median(k):
    vals = [float(r[k] or 0) for r in rows]
    if any(not math.isfinite(n) or n <= 0 for n in vals):
        raise SystemExit("计时未完成。每个案例需要两次正数分钟记录。")
    return statistics.median(vals)


a, b = median("人工分钟"), median("辅助分钟")
print(f"人工中位数 {a:g} 分钟，辅助中位数 {b:g} 分钟，变化 {(b - a) / a:+.1%}")
