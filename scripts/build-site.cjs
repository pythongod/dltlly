#!/usr/bin/env node
// Copy only public site assets into dist/ so Netlify never publishes ops, tests, or pipeline files.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');

const publicFiles = [
    '404.html',
    'index.html',
    'gindex.html',
    'gindex_v2.html',
    'most_viewed.html',
    'subpage.html',
    'style.css',
    'gstyle.css',
    'gstyle_v2.css',
    'most_viewed.css',
    'table_responsive.css',
    'script.js',
    'gscript.js',
    'gscript_v2.js',
    'most_viewed.js',
    'subpage.js',
    'table_helpers.js',
    'info.yml',
    'data/battle_events.csv',
    'data/gsheet_battle_events.csv',
    'data/gsheet_battle_events_v2.csv'
];

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'data'), { recursive: true });

for (const relative of publicFiles) {
    const source = path.join(root, relative);
    if (!fs.existsSync(source)) {
        throw new Error(`Missing public asset: ${relative}`);
    }
    const destination = path.join(dist, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
}

console.log(`Copied ${publicFiles.length} public assets to dist/`);
