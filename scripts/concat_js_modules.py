# -*- coding: utf-8 -*-
"""将 js/common.js + js/tabs/*.js 合并为 js/main.js（修改 tab 源文件后运行）。"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
JS = ROOT / "js"
order = ["common.js", "tabs/returns.js", "tabs/allocation.js", "tabs/history.js", "tabs/signals.js", "tabs/review.js"]
chunks = ["// js/main.js — ES module (split sources: js/common.js + js/tabs/*.js)\n"]
for rel in order:
    path = JS / rel
    name = path.stem
    chunks.append(f"\n// --- tab: {name} ---\n")
    chunks.append(path.read_text(encoding="utf-8"))
    if not chunks[-1].endswith("\n"):
        chunks.append("\n")
(JS / "main.js").write_text("".join(chunks), encoding="utf-8")
print("wrote js/main.js")

# The offline file keeps its embedded synthetic ledger, charts and CSP.
# Replace only the module so file:// never needs to import a remote script.
preview = ROOT / "preview" / "index.html"
if preview.exists():
    html = preview.read_text(encoding="utf-8")
    start, end = '<script type="module">', '</script>'
    before, module = html.split(start)
    _, after = module.split(end, 1)
    code = "".join(chunks)
    for original, replacement in [
        ("本地全功能模式", "模拟账户 · 离线演示"),
        ("券商可用现金", "模拟可用现金"),
        ("确认资金并重算", "模拟确认并重算"),
        ("可按清单手动执行", "仅演示，禁止执行"),
        ("使用五资产实际复权日收益", "使用五资产模拟日收益"),
        ("同步完成：", "模拟同步完成："),
        ("if (form) form.reset();", "if (form) { form.reset(); form.elements.date.value='2026-12-31'; }"),
        ("async function apiGet(path) {", """async function apiGet(path) {
      if (location.search==='?pending=1' && path.startsWith('/api/returns-overview'))
        return {status:'unavailable',reason:'oversold'};"""),
        ("await loadSignals();\n      if(!res.ok)", """await loadSignals();
      if(res.ok) document.getElementById('gm-result').innerHTML='<p>模拟设置已更新 · 刷新后恢复</p>' +
        (body.reconciliation ? gmOrders(await apiGet('/api/gmas/rebalance')) : '');
      if(!res.ok)"""),
    ]:
        if original not in code:
            raise ValueError("Missing preview source: " + original)
        code = code.replace(original, replacement)
    if end in code or "connect-src 'none'" not in before or "window.fetch=" not in before:
        raise ValueError("Offline isolation check failed")
    preview.write_text(before + start + code + end + after, encoding="utf-8")
