"""生成只含静态前端的演示站点，禁止把服务、密钥、数据目录混入站点。"""

from html import escape
from pathlib import Path
import re

from build import ROOT, build


def pages(repository="goldencat3/presales-studio"):
    if not re.fullmatch(r"[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+", repository):
        raise ValueError("请输入 owner/repository")
    build()
    output = ROOT / "_site"
    output.mkdir(exist_ok=True)
    index = output / "index.html"
    if output.is_symlink() or index.is_symlink() or any(f != index for f in output.iterdir()):
        raise RuntimeError("站点目录应仅含 index.html，请先检查 _site。")
    html = (ROOT / "demo/Presales-Studio-v2.html").read_text(encoding="utf-8")
    marker = 'data-suite="1"'
    assert html.count(marker) == 1 and '<body data-mode="field"' in html
    html = html.replace(marker, marker + ' data-demo-repo="' + escape(repository) + '"')
    meta = """<meta name="referrer" content="no-referrer">
<meta name="description" content="用模拟客户需求体验资料核查、方案选型、PoC 复测和验证报告导出。">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<link rel="icon" href="data:,">"""
    html = html.replace("<title>Presales-Studio</title>", meta + "\n<title>Presales Studio · 售前工作台演示</title>")
    if 'data-research=' in html or 'data-team="true"' in html or 'connect-src' not in html:
        raise RuntimeError("演示页面不得包含后端会话。")
    index.write_bytes(html.encode("utf-8"))
    print("静态站点", index.relative_to(ROOT))


if __name__ == "__main__":
    import sys
    pages(*sys.argv[1:])
