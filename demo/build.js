// Builds demo/preview.html: the real screens with sample data, in one file.
import { readFileSync as r, writeFileSync } from 'node:fs';
const P = new URL('../public/', import.meta.url), t = f => r(new URL(f, P), 'utf8');
const css = t('style.css').replace(/url\((\w+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${r(new URL(f, P)).toString('base64')})`);
const html = t('index.html')
  .replace(/<title>.*<\/title>/, '<title>Lap 2027 preview</title>\n<meta name="claude:search" content="Preview of a personal 2027 fitness tracker with sample data. The year is drawn as one lap of a running track, with lanes for gym days, weight and food. Frosted glass panels over a blue track. Log weigh-ins, workouts and goals. Similar to a habit tracker or gym log.">')
  .replace(/<link rel="(manifest|apple-touch-icon|icon)".*>\n/g, '')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}
.sample{position:static;text-align:center;color:#fff;font-size:14px;margin:0;padding:calc(10px + env(safe-area-inset-top)) 16px 0}.sample+main{padding-top:10px}</style>`)
  .replace('<main', '<p class="sample">Preview with sample data, set in mid-June. Changes here aren\'t saved.</p>\n<main')
  .replace('<script src="api.js"></script>', () => `<script>${r(new URL('mock.js', import.meta.url), 'utf8')}</script>`)
  .replace('<script src="app.js"></script>', () => `<script>${t('app.js')}</script>`);
writeFileSync(new URL('preview.html', import.meta.url), html);
