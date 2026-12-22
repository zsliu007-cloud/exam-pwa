# -*- coding: utf-8 -*-
"""
构建脚本：把 src/ 下的 CSS 与 JS 内联进 index.html，并生成带版本哈希的 Service Worker。

用法：
    python build.py

产物：
    index.html          单文件应用（可直接部署）
    sw.js               Service Worker（缓存名带构建哈希）
    manifest.webmanifest
"""
import hashlib
import os
import re
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")

VERSION = "1.3.1"


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def main():
    css = read(os.path.join(SRC, "style.css"))

    js_files = sorted(
        f for f in os.listdir(SRC)
        if f.endswith(".js") and re.match(r"^\d\d-", f)
    )
    if not js_files:
        sys.exit("src/ 下没有找到 00-*.js 之类的脚本")
    js_parts = []
    for name in js_files:
        js_parts.append("/* ==== %s ==== */\n%s" % (name, read(os.path.join(SRC, name))))
    js = "\n\n".join(js_parts)

    template = read(os.path.join(SRC, "index.template.html"))

    # 构建号必须覆盖模板：只改 HTML 文案时也要换新哈希，否则 Service Worker 会继续吐旧页面
    digest = hashlib.sha1((css + js + template).encode("utf-8")).hexdigest()[:8]
    build = "%s.%s" % (VERSION, digest)

    # 版本号与构建号注入（APP_VERSION 用占位符，避免每次改版本要改两处）
    js = js.replace("__VERSION__", VERSION).replace("__BUILD__", build)

    html = (template.replace("__CSS__", css).replace("__JS__", js)
            .replace("__VERSION__", VERSION).replace("__BUILD__", build))
    if "__CSS__" in html or "__JS__" in html:
        sys.exit("模板替换失败：仍有未替换的占位符")

    with open(os.path.join(ROOT, "index.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(html)

    # Service Worker
    sw_tpl = read(os.path.join(SRC, "sw.template.js"))
    sw = sw_tpl.replace("__BUILD__", build).replace("__VERSION__", VERSION)
    with open(os.path.join(ROOT, "sw.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write(sw)

    # manifest（图标文件名带版本查询串由 HTML 处理，manifest 里用固定路径）
    manifest_tpl = read(os.path.join(SRC, "manifest.template.json"))
    with open(os.path.join(ROOT, "manifest.webmanifest"), "w", encoding="utf-8", newline="\n") as f:
        f.write(manifest_tpl)

    size_kb = os.path.getsize(os.path.join(ROOT, "index.html")) / 1024
    print("构建完成 v%s" % VERSION)
    print("  构建号   %s" % build)
    print("  index.html  %.1f KB" % size_kb)
    print("  脚本     %s" % ", ".join(js_files))
    print("  sw.js / manifest.webmanifest 已更新")


if __name__ == "__main__":
    main()
