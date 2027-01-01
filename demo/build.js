// Builds demo/preview.html: the real screens with sample data, in one file.
import { readFileSync as r, writeFileSync } from 'node:fs';
const P = new URL('../public/', import.meta.url), t = f => r(new URL(f, P), 'utf8');
const css = t('style.css').replace(/url\((\w+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${r(new URL(f, P)).toString('base64')})`);
const imgs = JSON.stringify(Object.fromEntries(['body-front', 'body-back', 'body-front-lit', 'body-back-lit'].map(n => [n + '.webp', r(new URL(n + '.webp', P)).toString('base64')])));
const html = t('index.html')
  .replace(/<title>.*<\/title>/, '<title>Lap 2027 preview</title>\n<meta name="claude:search" content="Preview of a personal 2027 fitness tracker with sample data. The year is drawn as one lap of a running track, with lanes for gym days, weight and food. Frosted glass panels over a blue track. A weekly lifting split lights up worked muscles on a sculpted body, beside a food log, sleep and heart rate trends, and goals. Similar to a habit tracker or gym log.">')
  .replace(/<link rel="(manifest|apple-touch-icon|icon)".*>\n/g, '')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}
.sample{position:static;text-align:center;color:#fff;font-size:14px;margin:0;padding:calc(10px + env(safe-area-inset-top)) 16px 0}.sample+main{padding-top:10px}</style>`)
  .replace('<main', '<p class="sample">Preview with sample data, set in mid-June. Changes here aren\'t saved.</p>\n<main')
  .replace('<script src="muscles.js"></script>', () => `<script>${t('muscles.js')}</script>`)
  .replace('<script src="catalog.js"></script>\n', '')
  .replace('<script src="api.js"></script>', () => `<script>${t('catalog.js')}</script>\n<script>window.BODY_IMG = Object.fromEntries(Object.entries(${imgs}).map(([k, v]) => [k, URL.createObjectURL(new Blob([Uint8Array.from(atob(v), c => c.charCodeAt(0))], { type: 'image/webp' }))]));</script>` + `<script>${r(new URL('mock.js', import.meta.url), 'utf8')}</script>`)
  .replace('<script src="app.js"></script>', () => `<script>${t('app.js')}</script>`);
writeFileSync(new URL('preview.html', import.meta.url), html);
