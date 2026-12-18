// Bundle the same offline editor for WKWebView. No server or external URLs.
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const root = resolve(process.argv[2]);
const dir = process.argv.includes('--web') ? root : root + '/playground/watermark';
await mkdir(dir, { recursive: true });
// A separate file: image can taint the WebGL backdrop on an opaque origin.
const sample = await readFile('assets/wallpapers/natural-lake.webp', 'base64');
await copyFile('playground/watermark/style.css', dir + '/style.css');
await copyFile('node_modules/exifreader/dist/exif-reader.js', dir + '/exif-reader.js');
const html = await readFile('playground/watermark/index.html', 'utf8');
await writeFile(dir + '/index.html', html.replace('../../node_modules/exifreader/dist/', './')
  .replace('../../assets/wallpapers/natural-lake.webp', 'data:image/webp;base64,' + sample)
  .replace('type="module" src="./main.js"', 'defer src="./main.js"'));
await build({
  absWorkingDir: process.cwd(), entryPoints: ['playground/watermark/main.js'], outfile: dir + '/main.js',
  bundle: true, format: 'iife', target: 'safari18.4', minify: true,
});
for (const pkg of ['exifreader', 'mediabunny', 'heic-to', 'gifenc', 'fflate']) {
  await copyFile('node_modules/' + pkg + (pkg === 'gifenc' ? '/LICENSE.md' : '/LICENSE'), root + '/' + pkg + '-LICENSE.txt');
}
