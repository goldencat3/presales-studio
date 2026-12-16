"""分别执行两个项目的离线核心检查，不下载依赖，不连接外部服务。"""

from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
for name in ("fieldbrief", "poc-bridge"):
    path = root / name
    print("检查", name, flush=True)
    subprocess.run(
        ["node", "--test", *sorted(str(f) for f in (path / "tests").glob("*.test.js"))],
        cwd=path,
        check=True,
    )
    subprocess.run(
        [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests"],
        cwd=path,
        check=True,
    )
