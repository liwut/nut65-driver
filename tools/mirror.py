# -*- coding: utf-8 -*-
"""把 via.toqmk.com 的静态前端镜像到本地 web/ 目录，供 Electron 离线加载。"""
import os
import re
import sys
import urllib.request
from urllib.parse import urljoin

BASE = "https://via.toqmk.com"
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"

seen = set()
total = 0


def fetch(path):
    url = urljoin(BASE + "/", path.lstrip("/"))
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read()


def save(path, data):
    global total
    path = path.lstrip("/")
    if not path or path.endswith("/"):
        path += "index.html"
    dst = os.path.join(ROOT, path.replace("/", os.sep))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as f:
        f.write(data)
    total += len(data)
    print(f"  [{len(data):>8}] {path}")


def crawl_html(path):
    html = fetch(path).decode("utf-8", "ignore")
    # 去掉 Google Fonts 引用（离线会阻塞），但不要改全局 font-family：
    # VIA 的键帽文字画在 canvas 上，改字体样式会让键帽图变成空白
    html = re.sub(r'<link rel="preconnect"[^>]*>', "", html)
    html = re.sub(r'<link href="https://fonts\.googleapis\.com[^>]*>', "", html)
    save(path, html.encode("utf-8"))
    seen.add(path)
    refs = set(re.findall(r'(?:src|href)="(/assets/[^"]+)"', html))
    refs |= set(re.findall(r'href="(/[a-z][^"]*\.(?:webmanifest|png|svg|ico))"', html))
    return refs


def crawl_js(path):
    src = fetch(path)
    text = src.decode("utf-8", "ignore")
    save(path, src)
    seen.add(path)
    # Vite 的 chunk 引用：import("./xx-hash.js")
    chunks = set(re.findall(r'"\./([A-Za-z0-9_.\-]+\.js)"', text))
    chunks |= set(re.findall(r"'\./([A-Za-z0-9_.\-]+\.js)'", text))
    return {"/assets/" + c for c in chunks}


def main():
    if not os.path.isdir(ROOT):
        os.makedirs(ROOT)
    queue = list(crawl_html("/"))
    while queue:
        p = queue.pop(0)
        if p in seen:
            continue
        if not p.startswith("/assets/"):
            try:
                seen.add(p)
                save(p, fetch(p))
            except Exception as e:  # 图标之类允许缺失
                print(f"  skip {p}: {e}")
            continue
        try:
            if p.endswith(".js"):
                queue.extend(crawl_js(p))
            else:
                seen.add(p)
                save(p, fetch(p))
        except Exception as e:
            print(f"  fail {p}: {e}")
    print(f"\n完成：{len(seen)} 个文件，{total/1024/1024:.2f} MB -> {ROOT}")


if __name__ == "__main__":
    sys.exit(main())
