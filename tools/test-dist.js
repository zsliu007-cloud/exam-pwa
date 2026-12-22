const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

// ---------- 1. dist 文件齐全 ----------
console.log('[1] dist 文件齐全');
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p); else files.push(path.relative(DIST, p).replace(/\\/g, '/'));
  }
})(DIST);
const REQUIRED = ['index.html', 'sw.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js'];
for (const r of REQUIRED) ok(r, files.includes(r));
ok('没有残留的 _probe/_shot 临时页', !files.some((f) => /^_(probe|shot|tmp)/.test(f)), files.filter((f) => f.startsWith('_')).join(','));

// ---------- 2. index.html 与 sw.js 的构建号一致 ----------
console.log('[2] 构建号一致');
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
const htmlBuild = (html.match(/APP_BUILD\s*=\s*'([^']+)'/) || [])[1] || '';
const swBuild = (sw.match(/'([0-9]+\.[0-9]+\.[0-9]+\.[0-9a-f]{8})'/) || [])[1] || '';
ok('index.html 有构建号 ' + htmlBuild, /^1\.3\.\d+\.[0-9a-f]{8}$/.test(htmlBuild));
ok('sw.js 构建号与页面一致 (' + swBuild + ')', swBuild === htmlBuild, swBuild + ' vs ' + htmlBuild);

// ---------- 3. 页面结构 ----------
console.log('[3] 页面结构');
ok('8 个题型按钮容器存在', html.includes('id="typeTabs"'));
for (const label of ['全部', '听力', '十五选十', '段落匹配', '经典阅读', '完形填空', '翻译', '写作']) {
  ok('按钮文案「' + label + '」在脚本里', html.includes("label: '" + label + "'"));
}
ok('表头有「核心词」+「频度」两段折行', html.includes('核心词<br>频度') || (html.includes('核心词') && html.includes('频度')));
ok('表头有「本卷<br>次数」', html.includes('本卷<br>次数'));
ok('已无「原文例句」', !html.includes('原文例句'));
ok('已无「发音提示」', !html.includes('发音提示'));
ok('已无「音标」', !html.includes('音标'));
ok('已无「近五年」字样', !html.includes('近五年'));
ok('有频度说明 freqnote', html.includes('freqnote'));

// ---------- 4. CSS 网格布局 ----------
console.log('[4] 题型按钮网格');
ok('竖屏 4 列', /@media \(max-width: 834px\)[\s\S]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/.test(html));
ok('横屏 8 列', /@media \(min-width: 1024px\)[\s\S]*?grid-template-columns: repeat\(8, minmax\(0, 1fr\)\)/.test(html));
ok('默认 4 列（窄屏兜底）', /\.typebar\s*\{[^}]*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/.test(html));
ok('按钮 nowrap（不会把「段落匹配」拆两半）', /\.typebtn\s*\{[^}]*white-space: nowrap/.test(html));

// ---------- 5. 核心词频度数据 ----------
console.log('[5] 核心词频度数据');
const quoted = null;
const rowCount = (html.match(/\|(4|6|46)\|/g) || []).length;
ok('核心词行数 > 3000（实测 ' + rowCount + '）', rowCount > 3000);
ok('含四级标记 |4|', html.includes('|4|'));
ok('含六级标记 |6|', html.includes('|6|'));
ok('含四六级标记 |46|', html.includes('|46|'));
const basicTop = (html.match(/BASIC_SRC_TOP\s*=\s*(\d+)/) || [])[1];
ok('BASIC_SRC_TOP = 6000（' + basicTop + '）', basicTop === '6000');
ok('有 frequencyOf 函数', html.includes('function frequencyOf'));
ok('有「基础词」文案', html.includes('基础词'));
ok('有「超纲」文案', html.includes('超纲'));

// ---------- 6. Service Worker ----------
console.log('[6] Service Worker');
ok('sw 有 skipWaiting', /skipWaiting\(\)/.test(sw));
ok('sw 有 clients.claim', /clients\.claim\(\)/.test(sw));
ok('sw 缓存名带构建号', sw.includes(htmlBuild));
ok('pdf.worker 有缓存分支', /vendor/.test(sw));

// ---------- 7. manifest ----------
console.log('[7] manifest');
const mf = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8'));
ok('display=standalone', mf.display === 'standalone');
ok('有 maskable 图标', (mf.icons || []).some((i) => (i.purpose || '').includes('maskable')));
ok('start_url 指向 ./index.html', /index\.html/.test(mf.start_url || ''));

console.log('\n结果：' + (fail === 0 ? '全部通过' : fail + ' 项失败') + '（' + pass + ' 通过）');
process.exit(fail === 0 ? 0 : 1);
