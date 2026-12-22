/* ============================================================
 * 30-llm.js —— 模型接口（多家服务商预设）：调用、重试、词/短语补全、图片转写
 * ============================================================ */
'use strict';

/* 服务商预设。base 为接口根地址；json=false 表示不支持 response_format，改用提示词约束。 */
const PROVIDERS = {
  modelscope: {
    name: '魔搭 ModelScope',
    free: true, vision: true, json: false,
    base: 'https://api-inference.modelscope.cn/v1',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
    models: ['Qwen/Qwen2.5-VL-72B-Instruct', 'Qwen/Qwen2.5-VL-7B-Instruct', 'Qwen/Qwen3-VL-8B-Instruct'],
    keyUrl: 'https://modelscope.cn/my/myaccesstoken',
    hint: '免费：注册魔搭（需实名）→ 我的 → 访问令牌，粘贴到这里。每天 2000 次免费调用，答题卡、卷子都够用。',
  },
  zhipu: {
    name: '智谱 GLM（免费·需代理）',
    free: true, vision: true, json: true,
    needsProxy: true,
    base: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4.7-flash',
    models: ['glm-4.7-flash', 'glm-4.6-flash', 'glm-4-flash', 'glm-4v-flash', 'glm-4v-plus-0111'],
    keyUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    hint: '智谱有 glm-4.7-flash 免费模型，但官方接口不给浏览器跨域（预检没有 ACAO），网页直连必被拦。'
      + '把「接口地址」改成你的 Cloudflare Worker 代理地址即可（15 行代码，免费，见《使用说明》第 3 节）。',
  },
  openrouter: {
    name: 'OpenRouter',
    free: true, vision: true, json: false,
    base: 'https://openrouter.ai/api/v1',
    model: 'nvidia/nemotron-3.5-super-vl:free',
    models: [
      'nvidia/nemotron-3.5-super-vl:free',
      'google/gemma-4-31b-it:free',
      'particle-ai/particle-1:free',
    ],
    extraHeaders: { 'HTTP-Referer': 'https://exam-pwa.pages.dev', 'X-Title': 'exam-pwa' },
    keyUrl: 'https://openrouter.ai/keys',
    hint: '免费模型要带 :free 后缀。国内网络可能打不开这个域名，需要能访问海外站点。',
  },
  siliconflow: {
    name: '硅基流动 SiliconFlow',
    free: '部分模型免费', vision: true, json: true,
    base: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-VL-7B-Instruct',
    models: ['Qwen/Qwen2.5-VL-7B-Instruct', 'Qwen/Qwen2.5-VL-72B-Instruct'],
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    hint: '注册后送额度，部分模型免费；具体以站内「模型广场」的免费标注为准。',
  },
  deepseek: {
    name: 'DeepSeek（付费）',
    free: false, vision: true, json: true, thinking: true,
    base: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    hint: '原来的方案，按量付费；一张卷子约几分钱。质量稳定，国内直连。',
  },
  custom: {
    name: '自定义（OpenAI 兼容接口）',
    free: null, vision: true, json: true,
    base: '', model: '',
    models: [],
    hint: '任何兼容 POST /chat/completions 的服务都行：填接口根地址和模型名。',
  },
};

function providerOf(settings) {
  const s = settings || Settings.load();
  return PROVIDERS[s.provider] || PROVIDERS.modelscope;
}

class ApiError extends Error {
  constructor(message, kind, status) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind || 'unknown';
    this.status = status || 0;
  }
}

function friendlyError(err) {
  if (!(err instanceof ApiError)) {
    if (err && err.name === 'AbortError') return '请求超时了。试卷较大时可能需要 1~2 分钟，请重试或把文件拆小。';
    if (err && /Failed to fetch|NetworkError|Load failed/i.test(String(err.message))) {
      return '网络连接失败：请检查 iPad 是否联网，或换一个网络后重试。';
    }
    return (err && err.message) || '未知错误';
  }
  let s = {};
  try { s = Settings.load(); } catch (e) { /* ignore */ }
  const p = providerOf(s);
  switch (err.kind) {
    case 'auth': return '「' + p.name + '」的 API Key 无效或已过期，请到「设置」重新填写（当前模型：' + (s.model || p.model) + '）。';
    case 'balance': return '「' + p.name + '」余额/免费额度不足，请充值或换一个免费服务商。';
    case 'model': return '模型「' + (s.model || p.model) + '」不可用：请到「设置」换用列表里的模型名，或换服务商。';
    case 'rate': return '请求太频繁被限流了，等 20~30 秒后重试（免费额度按天计算）。';
    case 'server': return '「' + p.name + '」服务端暂时不可用，稍后重试。';
    case 'network':
      if (p.needsProxy && /open\.bigmodel\.cn|api\.z\.ai/.test(String(s.baseUrl || p.base))) {
        return '「' + p.name + '」不支持网页直连（浏览器跨域预检被拒）。请把「接口地址」改成你的 Worker 代理地址，'
          + '或切到「魔搭 ModelScope」用免代理的免费模型。';
      }
      return '网络连接失败：请检查网络后重试。';
    case 'empty': return '模型这次没有返回内容，正在重试（如果反复出现，请把阈值调低或减少文件）。';
    case 'json': return '模型返回的内容不是合法 JSON，已自动重试；若仍失败请换一个更强的模型或重试一次。';
    default: return err.message || '请求失败';
  }
}

/** 组装请求体（抽出来方便测试） */
function buildRequestBody(messages, opts, settings) {
  const o = opts || {};
  const s = settings || Settings.load();
  const p = providerOf(s);
  const body = {
    model: o.model || s.model || p.model,
    messages: messages,
    temperature: typeof o.temperature === 'number' ? o.temperature : 0.2,
    max_tokens: o.maxTokens || 8000,
    stream: false,
  };
  if (o.json !== false && p.json !== false) body.response_format = { type: 'json_object' };
  if (p.thinking && o.thinking !== true) body.thinking = { type: 'disabled' };
  return body;
}

async function apiChat(messages, opts) {
  const o = opts || {};
  const s = Settings.load();
  const p = providerOf(s);
  if (!s.apiKey) throw new ApiError('请先在「设置」里填写「' + p.name + '」的 API Key', 'auth', 401);

  const body = buildRequestBody(messages, o, s);
  const base = String(s.baseUrl || p.base).replace(/\/+$/, '');
  const headers = Object.assign({
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + s.apiKey,
  }, p.extraHeaders || {});

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), o.timeout || 240000);

  let resp;
  try {
    resp = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw e;
    throw new ApiError('network', 'network', 0);
  }
  clearTimeout(timer);

  if (!resp.ok) {
    let detail = '';
    try {
      const j = await resp.json();
      detail = (j && j.error && (j.error.message || j.error.code)) || (j && j.message) || '';
    } catch (e) { /* ignore */ }
    detail = String(detail);
    if (resp.status === 401 || resp.status === 403) throw new ApiError(detail || 'unauthorized', 'auth', resp.status);
    if (resp.status === 402) throw new ApiError(detail || 'insufficient balance', 'balance', 402);
    if (resp.status === 429) throw new ApiError(detail || 'rate limited', 'rate', 429);
    if (/model|not found|does not exist|invalid model/i.test(detail) && resp.status < 500) {
      throw new ApiError(detail || ('HTTP ' + resp.status), 'model', resp.status);
    }
    throw new ApiError(detail || ('HTTP ' + resp.status), 'server', resp.status);
  }

  const data = await resp.json();
  const choice = data && data.choices && data.choices[0];
  let content = choice && choice.message && choice.message.content;
  if (Array.isArray(content)) {
    content = content.map((c) => (c && (c.text || c.content)) || '').join('');
  }
  if (!content || !String(content).trim()) throw new ApiError('empty content', 'empty', 200);
  return { content: String(content), usage: data.usage || null, model: data.model || body.model };
}


function stripFence(text) {
  let s = String(text).trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '');
  }
  return s.trim();
}

function parseJsonLoose(text) {
  const s = stripFence(text);
  try { return JSON.parse(s); } catch (e) { /* try repair */ }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    const inner = s.slice(first, last + 1);
    try { return JSON.parse(inner); } catch (e) { /* ignore */ }
  }
  return null;
}

/** 带 JSON 重试的调用 */
async function apiJson(messages, opts) {
  const o = opts || {};
  let lastErr = null;
  for (let attempt = 0; attempt < (o.retries || 2); attempt++) {
    const msgs = messages.slice();
    if (attempt > 0) {
      msgs.push({ role: 'user', content: '上一次输出无法解析为 JSON。请只输出一个合法的 JSON 对象，不要任何解释文字、不要代码块标记。' });
    }
    try {
      const r = await apiChat(msgs, o);
      const parsed = parseJsonLoose(r.content);
      if (parsed) return parsed;
      lastErr = new ApiError('json parse failed', 'json', 200);
    } catch (e) {
      lastErr = e;
      if (e instanceof ApiError && ['auth', 'balance'].indexOf(e.kind) >= 0) throw e;
    }
    if (attempt < (o.retries || 2) - 1) await sleep(800 * (attempt + 1));
  }
  throw lastErr || new ApiError('failed', 'json', 0);
}

/* ---------------- 提示词 ---------------- */

const SYS_WORDS = [
  '你是中国大学英语四六级与考研英语的教研员，负责为试卷高频词补充学习信息。',
  '严格只输出一个 JSON 对象，不要输出解释、不要使用 markdown 代码块。',
  '输出格式：{"items":[{"w":"原词(小写)","lemma":"原形(小写)","pos":"n.","zh":"中文释义","forms":"复数: students"}]}',
  '字段规则：',
  '1. pos 用简写 n. / v. / adj. / adv. / prep. / conj. / pron. / num.，最多两个，用 / 连接；',
  '2. zh 不超过 16 个汉字，一个词性一个义项；多词性写成 "n. 学生；v. 研究"，用「；」分隔；',
  '3. forms 为词形变化，格式如 "复数: students；过去式: studied；现在分词: studying；比较级: bigger"，没有则空字符串；',
  '4. 每个词都必须出现在 items 里，顺序与输入一致，不要遗漏、不要添加输入以外的词。',
].join('\n');

const SYS_PHRASES = [
  '你是英语考试教研员，为试卷中出现的固定搭配提供中文释义。',
  '严格只输出一个 JSON 对象，不要解释、不要代码块。',
  '输出格式：{"items":[{"phrase":"原短语","zh":"中文释义"}]}',
  '要求：zh 不超过 12 个汉字，贴合该短语在学术/考试语境中的意思；每条都要输出，不要遗漏。',
].join('\n');

const SYS_SECTIONS = [
  '你是英语试卷结构分析助手。根据给出的板块划分与各板块开头片段，概括每个板块。',
  '严格只输出 JSON：{"sections":[{"label":"板块名(原样返回)","topic":"一句话主题(≤20字)","points":["复习提示1","复习提示2"]}]}',
  'points 给 1~2 条，每条 ≤24 字，聚焦该板块考查的能力或高频考点；不要评价试卷难度。',
].join('\n');

const SYS_OCR = [
  '你是英语试卷的文字转写工具。请把图片里的英文逐字转写成纯文本。',
  '要求：',
  '1. 保留板块标题（如 Part I Writing、Section A、Passage One、Text 1），标题单独占一行；',
  '2. 保留段落，段落之间空一行；',
  '3. 保留题号与选项（如 46. A) ... ），但不要重复图片里没有的内容；',
  '4. 不要翻译、不要总结、不要点评、不要输出任何说明文字；',
  '5. 看不清的地方用 [?] 标记；',
  '6. 只输出转写出来的文本本身。',
].join('\n');

/* ---------------- 补全 ---------------- */

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function cacheGet(key) { return Store.get('enr:' + key, null); }
function cacheSet(key, value) { Store.set('enr:' + key, value); }

/**
 * 为词表补全信息（分批 + 缓存 + 进度回调）
 * @param {Array} words 词对象数组（含 lemma/count/examples）
 */
async function enrichWords(words, onProgress) {
  const need = words.filter((w) => {
    /* 核心词表已给出词性与释义的，直接跳过，省一次调用 */
    if (w.local && w.pos && w.zh) return false;
    const c = cacheGet('w:' + w.lemma);
    if (c) { Object.assign(w, c); return false; }
    return true;
  });
  if (!need.length) return 0;

  const batches = chunk(need, 24);
  let done = 0;
  for (let bi = 0; bi < batches.length; bi++) {
    const batch = batches[bi];
    const lines = batch.map((w, i) => (i + 1) + '. ' + w.lemma + '（' + w.count + ' 次）');
    const messages = [
      { role: 'system', content: SYS_WORDS },
      { role: 'user', content: '为下面 ' + batch.length + ' 个词输出 JSON（items 数组）。出现次数已由程序统计，不要修改：\n' + lines.join('\n') },
    ];
    const data = await apiJson(messages, { maxTokens: 8000, retries: 3 });
    const items = (data && data.items) || [];
    const byWord = new Map();
    items.forEach((it) => {
      if (!it) return;
      const key = String(it.w || it.lemma || '').toLowerCase().trim();
      if (key) byWord.set(key, it);
    });
    batch.forEach((w) => {
      const it = byWord.get(w.lemma) || null;
      const patch = it ? {
        pos: it.pos || '',
        zh: it.zh || '',
        formsText: it.forms || '',
        lemmaModel: (it.lemma || '').toLowerCase(),
      } : {};
      if (it) { Object.assign(w, patch); cacheSet('w:' + w.lemma, patch); }
    });
    done += batch.length;
    if (onProgress) onProgress(done, need.length);
  }
  return need.length;
}

async function enrichPhrases(phrases, onProgress) {
  const need = phrases.filter((p) => {
    const c = cacheGet('p:' + p.phrase);
    if (c) { Object.assign(p, c); return false; }
    return true;
  });
  if (!need.length) return 0;

  const batches = chunk(need, 30);
  let done = 0;
  for (let bi = 0; bi < batches.length; bi++) {
    const batch = batches[bi];
    const lines = batch.map((p, i) => (i + 1) + '. ' + p.phrase + '（' + p.count + ' 次）');
    const messages = [
      { role: 'system', content: SYS_PHRASES },
      { role: 'user', content: '为下面 ' + batch.length + ' 个短语输出 JSON：\n' + lines.join('\n') },
    ];
    const data = await apiJson(messages, { maxTokens: 6000, retries: 3 });
    const items = (data && data.items) || [];
    const byPhrase = new Map();
    items.forEach((it) => {
      if (it && it.phrase) byPhrase.set(String(it.phrase).toLowerCase().trim(), it);
    });
    batch.forEach((p) => {
      const it = byPhrase.get(p.phrase);
      if (it) {
        const patch = { zh: it.zh || '' };
        Object.assign(p, patch);
        cacheSet('p:' + p.phrase, patch);
      }
    });
    done += batch.length;
    if (onProgress) onProgress(done, need.length);
  }
  return need.length;
}

async function digestSections(sections) {
  if (!sections.length) return;
  const brief = sections.map((s, i) => (i + 1) + '. ' + s.label + '（' + s.words + ' 词）').join('\n');
  const messages = [
    { role: 'system', content: SYS_SECTIONS },
    { role: 'user', content: '试卷板块如下（共 ' + sections.length + ' 个），请逐个概括：\n' + brief },
  ];
  const data = await apiJson(messages, { maxTokens: 3000, retries: 2 });
  const items = (data && data.sections) || [];
  const byLabel = new Map();
  items.forEach((it) => { if (it && it.label) byLabel.set(String(it.label).trim(), it); });
  sections.forEach((s) => {
    const it = byLabel.get(s.label);
    if (it) {
      s.topic = it.topic || '';
      s.points = Array.isArray(it.points) ? it.points.slice(0, 2) : [];
    }
  });
}

/** 图片 → 文字（视觉模型） */
async function ocrImage(dataUrl, index, total, onProgress) {
  const detail = Settings.load().imageDetail || 'high';
  const messages = [
    { role: 'system', content: SYS_OCR },
    {
      role: 'user',
      content: [
        { type: 'text', text: '这是第 ' + index + ' / ' + total + ' 张试卷图片，请转写其中的英文文本。' },
        { type: 'image_url', image_url: { url: dataUrl, detail: detail } },
      ],
    },
  ];
  const r = await apiChat(messages, { maxTokens: 8000, json: false, timeout: 300000 });
  if (onProgress) onProgress(index, total);
  return stripFence(r.content).trim();
}

async function testConnection() {
  const t0 = Date.now();
  const r = await apiChat([{ role: 'user', content: '只回复两个字：正常' }], { maxTokens: 20, json: false, temperature: 0 });
  return { ms: Date.now() - t0, text: r.content.trim().slice(0, 20), model: r.model };
}
