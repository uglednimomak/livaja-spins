// Zero-dependency Single-File Embed Bundler for Big Bass HNL
// Produces dist/big-bass-hnl.embed.js — a single drop-in <script> bundle containing:
//   - All JS modules (config, engine, audio, sprites, renderer, game, embed)
//   - All 3 optimized bespoke artworks inlined as Base64 Data URIs (zero CORS / broken asset paths on 3rd-party sites!)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const assetsDir = path.join(rootDir, 'assets');
const distDir = path.join(rootDir, 'dist');

const MODULE_ORDER = [
  'config.js',
  'engine.js',
  'audio.js',
  'sprites.js',
  'renderer.js',
  'game.js',
  'embed.js',
];

function stripModuleSyntax(code) {
  // Remove static ES import blocks (single or multi-line)
  let out = code.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // Replace `export const/let/var/function/class` with plain declarations
  out = out.replace(/^\s*export\s+(?=(const|let|var|function|class|async\s+function)\b)/gm, '');
  // Remove any bare `export { ... };`
  out = out.replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '');
  // Guard `import.meta.url` inside non-module IIFE bundle
  out = out.replace(/import\.meta\.url/g, 'null');
  out = out.replace(/typeof\s+import\.meta\s*!==\s*'undefined'/g, 'false');
  return out.trim();
}

function fileToDataUri(filePath, mime) {
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function build() {
  fs.mkdirSync(distDir, { recursive: true });

  const inlinedAssets = {
    bg: fileToDataUri(path.join(assetsDir, 'bg-poljud-adriatic.jpg'), 'image/jpeg'),
    scatter: fileToDataUri(path.join(assetsDir, 'scatter-livaja.jpg'), 'image/jpeg'),
    wild: fileToDataUri(path.join(assetsDir, 'wild-livaja.jpg'), 'image/jpeg'),
    trophy: fileToDataUri(path.join(assetsDir, 'sym-trophy.jpg'), 'image/jpeg'),
    flare: fileToDataUri(path.join(assetsDir, 'sym-flare.jpg'), 'image/jpeg'),
    rod: fileToDataUri(path.join(assetsDir, 'sym-rod.jpg'), 'image/jpeg'),
    referee: fileToDataUri(path.join(assetsDir, 'sym-referee.jpg'), 'image/jpeg'),
    fishSchool: fileToDataUri(path.join(assetsDir, 'sym-fish-school.jpg'), 'image/jpeg'),
    fishGold: fileToDataUri(path.join(assetsDir, 'sym-fish-gold.jpg'), 'image/jpeg'),
    ajmooo: fileToDataUri(path.join(assetsDir, 'ajmooo.m4a'), 'audio/mp4'),
  };

  const parts = [];
  parts.push(`/*! Big Bass HNL 1000 — Embeddable HTML5 Canvas Slot Bundle | Zero Dependencies */`);
  parts.push(`(function(global) {`);
  parts.push(`'use strict';`);
  parts.push(`global.__BIG_BASS_HNL_INLINED_ASSETS__ = ${JSON.stringify(inlinedAssets)};`);

  for (const file of MODULE_ORDER) {
    const raw = fs.readFileSync(path.join(srcDir, file), 'utf8');
    parts.push(`\n/* ---- ${file} ---- */\n`);
    parts.push(stripModuleSyntax(raw));
  }

  parts.push(`\n})(typeof globalThis !== 'undefined' ? globalThis : window);\n`);

  const bundle = parts.join('\n');
  const outPath = path.join(distDir, 'big-bass-hnl.embed.js');
  fs.writeFileSync(outPath, bundle, 'utf8');

  const sizeKb = (Buffer.byteLength(bundle, 'utf8') / 1024).toFixed(1);
  console.log(`✓ Built single-file 3rd-party embed bundle: ${outPath} (${sizeKb} KB)`);
}

build();
