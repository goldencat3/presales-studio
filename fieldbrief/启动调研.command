#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
for py in .venv/bin/python venv/bin/python python3.12 python3 python3.13 python3.14; do
  if "$py" -c 'import sys; sys.exit(sys.version_info < (3, 12))' 2>/dev/null; then
    "$py" -B launch.py
    status_code=$?
    if (( status_code )); then
      read -r '?请查看上方提示，按回车关闭。'
    fi
    exit "$status_code"
  fi
done
echo '需要 Python 3.12 或更高版本。请安装后再双击启动。'
read -r '?按回车关闭。'
exit 1
