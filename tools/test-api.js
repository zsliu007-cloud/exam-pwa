const fs = require('fs');
const path = require('path');

const ROOT = path.dirname(__dirname);

const code = ['00-core.js', '30-llm.js']
  .map((f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'))
  .join('\n')
  .replace("'use strict';", '');

const api = new Function(
  'exports',
  'AbortController',
  'fetch',
  'TextEncoder',
  code + '\n;return { apiChat, friendlyError, apiJson, stripFence, parseJsonLoose };'
)({}, AbortController, globalThis.fetch, TextEncoder);

console.log('parseJsonLoose(fence):', JSON.stringify(api.parseJsonLoose('```json\n{"a":1}\n```')));
console.log('parseJsonLoose(prefix):', JSON.stringify(api.parseJsonLoose('prefix {"b":[1,2]} suffix')));

(async () => {
  try {
    const r = await api.apiChat([{ role: 'user', content: 'ping' }], { apiKey: 'sk-invalid-test', model: 'deepseek-flash' });
    console.log('unexpected ok:', JSON.stringify(r).slice(0, 120));
  } catch (e) {
    console.log('status:', e.status, '| friendly:', api.friendlyError(e));
  }
})();
