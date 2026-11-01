#!/usr/bin/env node
/**
 * 更新 web/ 下的前端资源（无需 Python）。
 * 用法： node tools/update-web.js
 * 用途： via.toqmk.com 更新后，重跑一遍即可把新版界面同步到本地。
 */
const fs = require('fs');
const path = require('path');

const BASE = 'https://via.toqmk.com';
const ROOT = path.join(__dirname, '..', 'web');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';

const seen = new Set();
let total = 0;

async function get(p) {
  const res = await fetch(BASE + p, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${p} -> ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function save(p, buf) {
  const dst = path.join(ROOT, p.replace(/^\//, '').replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf);
  total += buf.length;
  console.log(`  [${String(buf.length).padStart(8)}] ${p}`);
}

/**
 * 去掉 Google Fonts 的引用（离线时会卡在字体请求上）。
 * 注意：千万不要覆盖全局 font-family ——VIA 的键帽文字是画在 canvas 上的，
 * 全局字体被改掉会导致键帽图一片空白（踩过的坑）。
 */
function sanitizeHtml(html) {
  return html
    .replace(/<link rel="preconnect"[^>]*>/g, '')
    .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/g, '');
}

async function main() {
  fs.mkdirSync(ROOT, { recursive: true });

  const html = sanitizeHtml((await get('/')).toString('utf-8'));
  save('/index.html', Buffer.from(html, 'utf-8'));
  seen.add('/index.html');

  const queue = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);

  while (queue.length) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);
    try {
      const buf = await get(p);
      save(p, buf);
      if (p.endsWith('.js')) {
        const text = buf.toString('utf-8');
        for (const m of text.matchAll(/["']\.\/([A-Za-z0-9_.\-]+\.js)["']/g)) {
          const chunk = '/assets/' + m[1];
          if (!seen.has(chunk)) queue.push(chunk);
        }
      }
    } catch (e) {
      console.log('  跳过', p, e.message);
    }
  }

  // 键盘定义索引（NUT65 定义文件本身保留，不会被覆盖）
  try {
    const kb = await get('/definitions/supported_kbs.json');
    save('/definitions/supported_kbs.json', kb);
  } catch (e) {
    console.log('  索引更新失败，保留旧版', e.message);
  }

  console.log(`\n完成：${seen.size} 个文件，${(total / 1024 / 1024).toFixed(2)} MB -> ${ROOT}`);
}

main().catch((e) => {
  console.error('更新失败：', e);
  process.exit(1);
});
