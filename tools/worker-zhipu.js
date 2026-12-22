/**
 * 智谱 GLM 中转（Cloudflare Worker，免费额度 10 万次/天）
 *
 * 为什么需要它：智谱官方 open.bigmodel.cn 的 CORS 预检响应里没有 Access-Control-Allow-Origin，
 * 浏览器会直接拦掉网页请求（实测：OPTIONS 200 但无 ACAO → 前端只看到 "Failed to fetch"）。
 * 这个 Worker 只做三件事：放行预检、转发请求（带 Authorization）、把响应加上跨域头返回。
 *
 * 部署：dash.cloudflare.com → Workers & Pages → Create → Worker → 把本文件内容粘进去 → Deploy
 * 然后把得到的 https://xxx.workers.dev 填进 PWA 的「接口地址」，末尾不用加 /v1。
 *
 * 隐私：Worker 不存 Key、不存内容、不写日志，纯粹透传；Key 仍然只存在你的浏览器里。
 */
export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };

    // 预检：直接放行，浏览器才会真正发出 POST
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const target = 'https://open.bigmodel.cn' + url.pathname + url.search;

    const headers = {
      'Content-Type': request.headers.get('Content-Type') || 'application/json',
    };
    const auth = request.headers.get('Authorization');
    if (auth) headers.Authorization = auth;

    let resp;
    try {
      resp = await fetch(target, {
        method: request.method,
        headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text(),
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: { message: '中转请求失败：' + String(e && e.message || e) } }), {
        status: 502,
        headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors),
      });
    }

    const body = await resp.text();
    return new Response(body, {
      status: resp.status,
      headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors),
    });
  },
};
