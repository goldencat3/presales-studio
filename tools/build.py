"""在任何目录运行，生成三个离线页面，不改写源码。"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIELD = ROOT / "fieldbrief"
BRIDGE = ROOT / "poc-bridge"
COMMON = ("icons.js", "team.js", "fileio.js", "model_ui.js", "studio.js", "studio.css")


def text(path):
    return path.read_text(encoding="utf-8")


def entries(folder):
    html = text(folder / "index.html")
    scripts = re.findall(r'<script src="([^"]+)"></script>', html)
    if not scripts or scripts[-1] != "studio.js":
        sys.exit(f"{folder.name} 的入口已变更，请检查构建脚本。")
    return html, [folder / name for name in scripts]


def render(folder, combined=False):
    html, scripts = entries(folder)
    if combined:
        html = html.replace(
            "<title>Fieldbrief</title>", "<title>Presales-Studio</title>"
        )
        html = html.replace(
            '<body data-mode="field" >', '<body data-mode="field" data-suite="1">'
        )
        if 'data-suite="1"' not in html:
            sys.exit("入口缺少整合版标识，请检查模板。")
        scripts[3:3] = [p for p in entries(BRIDGE)[1] if p.name not in COMMON]
    if any("</script" in text(s).lower() for s in scripts):
        sys.exit("脚本含结束标签，请转义后再嵌入。")
    html = html.replace(
        '<link rel="stylesheet" href="studio.css">',
        "<style>" + text(folder / "studio.css") + "</style>",
    )
    start = html.index("<script src=")
    end = html.rindex("</script>") + len("</script>")
    return (
        html[:start]
        + "\n".join("<script>\n" + text(path) + "\n</script>" for path in scripts)
        + html[end:]
    )


def build():
    for name in (*COMMON, "model_gateway.py"):
        if text(FIELD / name) != text(BRIDGE / name):
            sys.exit(
                f"共享模块 {name} 已经分叉，请先人工合并并同步，构建脚本不会覆盖源码。"
            )
    output = ROOT / "demo"
    output.mkdir(exist_ok=True)
    for folder, name in (
        (FIELD, "Fieldbrief"),
        (BRIDGE, "PoC-Bridge"),
        (FIELD, "Presales-Studio"),
    ):
        path = output / f"{name}-v2.html"
        path.write_bytes(render(folder, name == "Presales-Studio").encode("utf-8"))
        print("已生成", path.name)


if __name__ == "__main__":
    build()
