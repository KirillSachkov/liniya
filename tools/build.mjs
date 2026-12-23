// Собирает всё – код, шрифт, стили – в один автономный index.html.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2021', legalComments: 'eof' });
const f = (s) => readFileSync(`node_modules/@fontsource/unbounded/files/unbounded-${s}-400-normal.woff2`).toString('base64');
const font = `@font-face{font-family:Unbounded;src:url(data:font/woff2;base64,${f('cyrillic')}) format("woff2");unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}@font-face{font-family:Unbounded;src:url(data:font/woff2;base64,${f('latin')}) format("woff2")}`;
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const html = readFileSync('src/page.html', 'utf8').replace('/*FONT*/', () => font).replace('/*APP*/', () => js);
writeFileSync('index.html', html);
console.log(`index.html ${(html.length / 1024).toFixed(0)} КБ`);
