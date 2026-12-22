"""把构建产物整理成可直接上传 Cloudflare Pages 的部署包 dist/。"""
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

FILES = ['index.html', 'sw.js', 'manifest.webmanifest']
DIRS = ['icons', 'vendor']


def main():
    if os.path.isdir(DIST):
        shutil.rmtree(DIST)
    os.makedirs(DIST)

    for name in FILES:
        src = os.path.join(ROOT, name)
        if not os.path.exists(src):
            raise SystemExit('缺少构建产物：%s（先运行 python build.py）' % name)
        shutil.copy2(src, os.path.join(DIST, name))

    for name in DIRS:
        src = os.path.join(ROOT, name)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(DIST, name))

    total = 0
    lines = []
    for dirpath, _dirnames, filenames in os.walk(DIST):
        for f in sorted(filenames):
            p = os.path.join(dirpath, f)
            size = os.path.getsize(p)
            total += size
            lines.append('  %-32s %8.1f KB' % (os.path.relpath(p, DIST).replace('\\', '/'), size / 1024))
    print('部署包 dist/ 已生成：')
    print('\n'.join(lines))
    print('  合计 %.1f KB' % (total / 1024))
    print('\n上传方式：Cloudflare Dashboard → Workers & Pages → Pages → Upload assets → 拖入 dist 内全部文件')


if __name__ == '__main__':
    main()
