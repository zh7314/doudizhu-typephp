import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  outfile: 'dist/game.js',
  format: 'iife',
  target: ['chrome100', 'safari15'],
  minify: !watch,
  legalComments: 'none',
  logLevel: 'info',
};

/** 构建时间戳，用作 ?v= 的缓存键 */
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');

  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * 把 dist/ 组装成「可以直接整包覆盖到 ddz-typephp/public/ 的部署包」：
 *   dist/index.html   引用同级的 game.js 与 styles.css
 *   dist/styles.css
 *   dist/game.js
 * 每次构建刷新 ?v=，避免浏览器继续用旧缓存。
 */
function assembleDist() {
  copyFileSync('index.html', 'dist/index.html');
  copyFileSync('styles.css', 'dist/styles.css');

  const v = stamp();
  const html = readFileSync('dist/index.html', 'utf8')
    // 源码里是 dist/game.js，进包后与 index.html 同级
    .replace(/dist\/game\.js\?v=\d+/g, `game.js?v=${v}`)
    .replace(/game\.js\?v=\d+/g, `game.js?v=${v}`)
    .replace(/styles\.css\?v=\d+/g, `styles.css?v=${v}`);

  writeFileSync('dist/index.html', html);
  console.log(`dist/ 就绪：index.html + styles.css + game.js（v=${v}）`);
}

if (watch) {
  // watch 只负责重打包；静态文件复制与版本号交给 npm run build，避免频繁重写
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('watching...');
} else {
  // 清空 dist，避免上一轮残留文件混进部署包
  rmSync('dist', { recursive: true, force: true });
  mkdirSync('dist', { recursive: true });

  await esbuild.build(options);
  assembleDist();
}
