"""单机调研服务的双击入口。项目数据沿用浏览器个人工作区。"""

import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import threading
import webbrowser


ROOT = Path(__file__).resolve().parent
ENV = ROOT / ".venv"
PYTHON = ENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PORT = 8767


def install_sdk():
    """仅在明确同意后安装到项目虚拟环境，完成后用该解释器重新启动。"""
    if importlib.util.find_spec("gpt_researcher") or not sys.stdin.isatty():
        return
    if "--skip-install" in sys.argv:
        return
    print("联网调研需要 GPT Researcher，首次安装会从网络下载依赖到项目的 .venv。")
    answer = input("现在安装？输入 y 安装，直接回车跳过并使用本地功能。 ")
    if answer.strip().lower() not in ("y", "yes"):
        return
    try:
        if not PYTHON.is_file():
            subprocess.run([sys.executable, "-m", "venv", str(ENV)], check=True)
        subprocess.run(
            [str(PYTHON), "-m", "pip", "install", "-r", str(ROOT / "requirements.txt")],
            check=True,
        )
        os.execv(str(PYTHON), [str(PYTHON), "-B", str(ROOT / "launch.py"), "--skip-install"])
    except (OSError, subprocess.CalledProcessError):
        print("安装或重启未完成。可先使用本地功能，检查网络和项目目录权限后再次启动。")


def main():
    if sys.version_info < (3, 12):
        print("需要 Python 3.12 或更高版本。请安装后重新双击启动。")
        return 1
    from server import make_personal_server

    try:
        server = make_personal_server(port=PORT)
    except OSError as exc:
        print(f"无法在本机端口 {PORT} 启动。若已启动，请使用原标签页。否则请检查端口占用。")
        print(exc)
        return 1
    with server:
        install_sdk()
        url = f"http://127.0.0.1:{PORT}/"
        print(f"Fieldbrief 个人版已启动。若浏览器未打开，请访问 {url}")
        print("调研时请保持窗口开启，按 Ctrl+C 结束本次服务。", flush=True)
        threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        print("\n已停止。")
