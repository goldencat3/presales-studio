"""浏览器原生 Office 导入与导出的独立回归检查。"""

import datetime
import io
import os
import zipfile
from base64 import b64decode, b64encode
from pathlib import Path

from docx import Document
from openpyxl import Workbook, load_workbook
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent


def fixture(obj):
    buf = io.BytesIO()
    obj.save(buf)
    return buf.getvalue()


def one_xml(name, data):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(name, data)
    return buf.getvalue()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    page = browser.new_page()
    page.set_content('<!doctype html><html lang="zh"><meta charset="utf-8"></html>')
    page.add_script_tag(content=(root / "fileio.js").read_text(encoding="utf-8"))

    def read(name, content, reject=False):
        result = page.evaluate(
            """async ([name,b64])=>{
            const file=new File([Uint8Array.from(atob(b64), x=>x.charCodeAt(0))], name)
            try {return {text:await OfficeIO.read(file)}}
            catch(e){return {error:e.message}}
        }""",
            [name, b64encode(content).decode("ascii")],
        )
        assert ("error" in result) == reject, result
        return result.get("text")

    doc = Document()
    para = doc.add_paragraph("销售")
    para.add_run("访谈").bold = True
    doc.add_paragraph("核查甲乙双方的合同 & 期限")
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "指标"
    table.cell(0, 1).text = "三秒"
    assert (
        read("访谈纪要.docx", fixture(doc))
        == "销售访谈\n核查甲乙双方的合同 & 期限\n指标\n三秒"
    )

    book = Workbook()
    sheet = book.active
    sheet.append(["序号", None, "文本"])
    sheet.append([3, None, "甲\n乙"])
    sheet.append([datetime.date(2026, 12, 16), "=1+5", True])
    sheet.append(["隐藏行"])
    sheet.row_dimensions[4].hidden = True
    sheet["D1"] = "隐藏列"
    sheet.column_dimensions["D"].hidden = True
    book.create_sheet("隐藏").sheet_state = "hidden"
    book["隐藏"].append(["隐藏内容"])
    book.create_sheet("附录").append(["附加条款"])
    assert (
        read("输入.xlsx", fixture(book))
        == "序号\t\t文本\n3\t\t甲 乙\n2026-12-16\t\tTRUE\n\n附加条款"
    )
    assert read("中文.CSV", "\ufeff第一列,第二列".encode()) == "第一列,第二列"
    read("损坏.xlsx", b"abc", True)
    read("未知.txt", b"\xff\xff", True)
    read("内容.pdf", b"x", True)
    read("实体.docx", one_xml("word/document.xml", b"<!DOCTYPE root><root/>"), True)
    read("超限.docx", one_xml("word/document.xml", b"x" * (8 * 1024 * 1024 + 1)), True)

    payload = page.evaluate("""async ()=>{
        const blob=OfficeIO.xlsx([
            {name:"验收/记录",rows:[["需求","实测"],["=1+1",2700],["越权下载 <&>","拒绝"],["中文😀",0],["@主体","+123"]]},
            {name:"验收/记录",rows:[["编号","描述"],["T01","未完成"]]}
        ])
        return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
    }""")
    data = b64decode(payload)
    out = load_workbook(io.BytesIO(data))
    assert out.sheetnames == ["验收 记录", "验收 记录 (2)"]
    s = out.active
    assert s.freeze_panes == "A2" and s.auto_filter.ref == "A1:B5"
    assert s["A2"].value == "=1+1" and s["A2"].data_type == "s"
    assert s["B2"].data_type == "n" and s["B2"].value == 2700
    assert s["A3"].value == "越权下载 <&>" and s["A4"].value == "中文😀"
    assert s["A1"].font.bold and s["B3"].alignment.wrap_text
    assert read("导出.xlsx", data).endswith("@主体\t+123\n\n编号\t描述\nT01\t未完成")
    browser.close()
    print("Office 文件测试通过，覆盖 Word、Excel、中文文本、导出复读与异常输入。")
