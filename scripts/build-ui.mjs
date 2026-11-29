import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const uiDir = path.join(root, 'src', 'ui');
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const jsResult = await esbuild.build({
  entryPoints: [path.join(uiDir, 'app.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
});

const jsCode = jsResult.outputFiles[0].text;
const cssCode = fs.readFileSync(path.join(uiDir, 'styles.css'), 'utf8');
const htmlTemplate = fs.readFileSync(path.join(uiDir, 'index.html'), 'utf8');

const finalHtml = htmlTemplate
  .replace('/*__INLINE_CSS__*/', () => cssCode)
  .replace('/*__INLINE_JS__*/', () => jsCode.replace(/<\/script>/gi, '<\\/script>'));

const outPath = path.join(distDir, 'app.html');
fs.writeFileSync(outPath, finalHtml, 'utf8');
console.log(`Built ${outPath} (${(Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1)} KB)`);
