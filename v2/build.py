#!/usr/bin/env python3
"""SGMS v2 번들 빌드 — 개별 CSS·JS를 각각 1개 파일로 합친다.

  python3 build.py            # css/bundle.css · js/bundle.js 생성 + index.html·sw.js 버전 갱신
  python3 build.py --check    # 파일만 만들고 버전은 건드리지 않음(확인용)

· 순서는 아래 CSS_FILES / JS_FILES 그대로다(index.html이 읽던 순서).
· 원본 파일은 지우지 않는다 — 이 스크립트로 언제든 다시 만들 수 있다.
· 압축은 하지 않는다. GitHub Pages가 gzip으로 내려 주고, 자동 압축 도구(rjsmin 등)는
  템플릿 문자열을 잘못 건드려 화면이 깨지는 경우가 있어 그대로 이어 붙인다.
"""
import hashlib
import os
import re
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))

CSS_FILES = [
    "css/tokens.css",
    "css/base.css",
    "css/components.css",
    "css/layout.css",
    "css/views.css",
    "css/app-screens.css",
    "css/tablet.css",
    "css/dark.css",
    "css/demo.css",
]

JS_FILES = [
    "js/db.js",
    "js/lib/util.js",
    "js/theme.js",
    "js/lib/icons.js",
    "js/lib/qr.js",
    "js/lib/ui.js",
    "js/lib/roster-sheet.js",
    "js/data/council-schedule.js",
    "js/data/seed.js",
    "js/store.js",
    "js/integrations/neis.js",
    "js/duty.js",
    "js/metrics.js",
    "js/push.js",
    "js/install.js",
    "js/votes.js",
    "js/router.js",
    "js/shell.js",
    "js/views/auth.js",
    "js/views/student.js",
    "js/views/me.js",
    "js/views/votes.js",
    "js/views/community.js",
    "js/views/council.js",
    "js/views/teacher.js",
    "js/views/schedule-modal.js",
    "js/views/messages.js",
    "js/views/archive.js",
    "js/views/admin.js",
    "js/views/guide.js",
    "js/views/dept.js",
    "js/views/dept/seondo.js",
    "js/views/duty-pages.js",
    "js/views/dept/rights.js",
    "js/views/dept/promo.js",
    "js/views/dept/budget.js",
    "js/views/dept/arts.js",
    "js/views/dept/planning.js",
    "js/views/dept/sports.js",
    "js/views/dept/exec.js",
    "js/demo.js",
    "js/app.js",
]


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def write(rel, text):
    with open(os.path.join(ROOT, rel), "w", encoding="utf-8") as f:
        f.write(text)


def check_sources():
    """목록에 빠진 JS가 없는지 확인한다(새 화면 파일을 만들고 목록에 안 넣는 실수 방지)."""
    listed = set(JS_FILES)
    missing = []
    for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "js")):
        # vendor/ 는 필요할 때만 동적으로 부르는 외부 라이브러리라 번들에 넣지 않는다.
        if os.path.basename(dirpath) == "vendor":
            continue
        for name in files:
            if not name.endswith(".js") or name.startswith("bundle"):
                continue
            rel = os.path.relpath(os.path.join(dirpath, name), ROOT).replace(os.sep, "/")
            if rel not in listed:
                missing.append(rel)
    return missing


def minify_css(text):
    return text


def minify_js(text):
    return text


def build():
    missing = check_sources()
    if missing:
        print("⚠ 목록에 없는 JS:", ", ".join(missing))
        sys.exit(1)

    css = "\n".join("/* %s */\n%s" % (p, read(p)) for p in CSS_FILES)
    js_parts = []
    for p in JS_FILES:
        body = read(p).rstrip()
        js_parts.append("/* ===== %s ===== */\n%s\n;" % (p, body))
    js = "\n".join(js_parts)

    css_out = "/* 서울미술고등학교+ v2 — 번들 CSS (build.py로 생성, 원본은 css/ 개별 파일) */\n" + minify_css(css)
    js_out = "/* 서울미술고등학교+ v2 — 번들 JS (build.py로 생성, 원본은 js/ 개별 파일) */\n" + minify_js(js)

    write("css/bundle.css", css_out)
    write("js/bundle.js", js_out)

    digest = hashlib.sha256((css_out + js_out).encode("utf-8")).hexdigest()[:8]
    return digest, len(css), len(css_out), len(js), len(js_out)


def stamp(digest):
    """index.html·sw.js의 버전 값을 지금 번들 지문으로 바꾼다(이전 값은 다시 자리표시자로)."""
    for rel, pattern in (
        ("index.html", r'(bundle\.(?:css|js)\?v=)[A-Za-z0-9_]+'),
        ("sw.js", r'(const BUILD = ")[A-Za-z0-9_]+(")'),
    ):
        text = read(rel)
        text = re.sub(pattern, lambda m: m.group(1) + "__V__" + (m.group(2) if m.lastindex == 2 else ""), text)
        text = text.replace("__V__", digest)
        write(rel, text)
    # index.html 안의 빌드 코멘트도 날짜와 함께 갱신
    text = read("index.html")
    text = re.sub(r"<!-- build: [^>]*-->",
                  "<!-- build: %s · 번들(css/bundle.css + js/bundle.js) -->" % digest,
                  text)
    write("index.html", text)


if __name__ == "__main__":
    digest, css_raw, css_min, js_raw, js_min = build()
    if "--check" not in sys.argv:
        stamp(digest)
    print("build =", digest)
    print("css : %7.1f KB → %6.1f KB  (%.0f%%)" % (css_raw / 1024, css_min / 1024, 100 * css_min / css_raw))
    print("js  : %7.1f KB → %6.1f KB  (%.0f%%)" % (js_raw / 1024, js_min / 1024, 100 * js_min / js_raw))
