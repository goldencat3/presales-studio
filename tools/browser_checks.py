"""在仓库根目录按顺序验证各产品和联动演示。"""

from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
checks = [
    "tools/test_pages.py",
    "tools/test_suite.py",
    "tools/test_acceptance.py",
    "tools/test_model_flow.py",
    "tools/test_revision.py",
    "fieldbrief/tests/selection_flow.py",
    "fieldbrief/tests/discovery_flow.py",
    "fieldbrief/tests/library_flow.py",
    "tools/test_design_flow.py",
    "fieldbrief/tests/interview_flow.py",
    "fieldbrief/tests/research_flow.py",
    "poc-bridge/tests/delivery_flow.py",
    "poc-bridge/tests/scope_flow.py",
]
for product in ("fieldbrief", "poc-bridge"):
    checks.extend([product + "/tests/interactive.py", product + "/tests/office_check.py"])

if __name__ == "__main__":
    for name in checks:
        print("检查", name, flush=True)
        subprocess.run([sys.executable, "-B", name], cwd=root, check=True)
    print(f"共 {len(checks)} 组浏览器检查通过。")
