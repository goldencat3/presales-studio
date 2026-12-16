"""用已登录的 Azure CLI 只读核查单个存储账户。仅导出有限字段，不包含标识符。"""

import argparse
import json
import re
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

GUID = r"[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}"
ID = rf"/subscriptions/({GUID})/resourceGroups/[a-zA-Z0-9_.()-]+/providers/Microsoft.Storage/storageAccounts/[a-z0-9]{{3,24}}"


def probes(storage, principal):
    match = re.fullmatch(ID, storage)
    if not match or not re.fullmatch(GUID, principal):
        raise ValueError("请检查存储账户完整资源 ID 和应用托管身份的对象 ID")
    sub = match.group(1)
    return [
        (
            "资源",
            [
                "storage",
                "account",
                "show",
                "--ids",
                storage,
                "--query",
                "{kind:kind,https:enableHttpsTrafficOnly,publicBlobAllowed:allowBlobPublicAccess}",
            ],
        ),
        (
            "权限",
            [
                "role",
                "assignment",
                "list",
                "--assignee-object-id",
                principal,
                "--scope",
                storage,
                "--include-inherited",
                "--subscription",
                sub,
                "--query",
                "[].roleDefinitionName",
            ],
        ),
        (
            "管理日志",
            [
                "monitor",
                "activity-log",
                "list",
                "--resource-id",
                storage,
                "--offset",
                "24h",
                "--max-events",
                "100",
                "--subscription",
                sub,
                "--query",
                "length(@)",
            ],
        ),
    ]


def query(name, command, az):
    for n in (1, 2):
        try:
            r = subprocess.run(
                [az, *command, "--only-show-errors", "-o", "json"],
                capture_output=True,
                text=True,
                timeout=40,
                check=True,
            )
            data = json.loads(r.stdout)
            detail = json.dumps(data, ensure_ascii=False)
            if name == "管理日志":
                detail = (
                    f"过去 24 小时管理事件条数（最多 100） {detail}，不含实际下载验证。"
                )
            elif name == "权限":
                detail = (
                    "目标范围角色及继承项 "
                    + detail
                    + "。请另查容器级、组授权及条件限制。"
                )
            yield dict(name=f"{name} · {n}", state="完成", detail=detail[:1000])
            return
        except subprocess.TimeoutExpired:
            yield dict(
                name=f"{name} · {n}",
                state="超时",
                detail="自动重试一次" if n == 1 else "改由人工核对。",
            )
        except (OSError, ValueError, subprocess.CalledProcessError):
            yield dict(
                name=f"{name} · {n}",
                state="待人工",
                detail="请检查登录状态、CLI 版本和查询权限。未导出原始错误。",
            )
            return


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--storage-id", required=True)
    p.add_argument("--principal", required=True)
    p.add_argument("--out", default="azure-snapshot.json")
    args = p.parse_args()
    az = shutil.which("az")
    if not az:
        p.error("未找到 Azure CLI")
    try:
        checks = probes(args.storage_id, args.principal)
    except ValueError as e:
        p.error(str(e))
    events = [event for name, cmd in checks for event in query(name, cmd, az)]
    events.insert(
        0,
        dict(
            name="CLI 查询时间",
            state="完成",
            detail=datetime.now(timezone.utc).isoformat(),
        ),
    )
    Path(args.out).write_text(
        json.dumps(dict(type="azure-v1", events=events), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print("已导出", args.out, "。请检查每项状态。")
