const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');

test('Netlify publishes dist and allows Google Sheets redirect fetches', () => {
    const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
    assert.match(toml, /\[build\]/);
    assert.match(toml, /command\s*=\s*"npm run build"/);
    assert.match(toml, /publish\s*=\s*"dist"/);
    assert.match(toml, /connect-src[^"]*https:\/\/docs\.google\.com/);
    assert.match(toml, /connect-src[^"]*https:\/\/\*\.googleusercontent\.com/);
});

test('dark-mode Google Sheet buttons keep a more specific link selector', () => {
    for (const file of ['style.css', 'gstyle.css']) {
        const css = fs.readFileSync(path.join(root, file), 'utf8');
        assert.match(css, /\.dark-mode a\.data-source-btn/);
        assert.match(css, /\.dark-mode a\.data-source-btn:visited/);
    }
    const v2 = fs.readFileSync(path.join(root, 'gstyle_v2.css'), 'utf8');
    assert.match(v2, /body\.dark-mode a\.data-source-btn/);
    assert.match(v2, /body\.dark-mode a\.data-source-btn:visited/);
});

test('site build copies only public assets into dist', () => {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'build-site.cjs')], { cwd: root });
    const dist = path.join(root, 'dist');
    for (const relative of [
        'index.html',
        'gindex.html',
        'gindex_v2.html',
        'most_viewed.html',
        'subpage.html',
        '404.html',
        'info.yml',
        'data/battle_events.csv',
        'data/gsheet_battle_events.csv',
        'data/gsheet_battle_events_v2.csv'
    ]) {
        assert.equal(fs.existsSync(path.join(dist, relative)), true, relative);
    }
    for (const relative of [
        'ops',
        'tests',
        'docs',
        'scripts',
        'review.md',
        'package.json',
        'netlify.toml',
        'data/history',
        'data/gsheet',
        'data/raw',
        'data/dltlly_fob_all.txt'
    ]) {
        assert.equal(fs.existsSync(path.join(dist, relative)), false, relative);
    }
});
