const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');
const pages = [
    ['index.html', 'script.js', 'battle_events.csv', 5],
    ['gindex.html', 'gscript.js', 'gsheet_battle_events.csv', 5],
    ['gindex_v2.html', 'gscript_v2.js', 'gsheet_battle_events_v2.csv', 7]
];
const tick = () => new Promise(resolve => setTimeout(resolve, 20));

async function load(t, page, script, csv = 'battle_events.csv', query = '', fixtureText) {
    const errors = [];
    const dom = new JSDOM(fs.readFileSync(path.join(root, page), 'utf8'), {
        url: `https://battledb.test/${page}${query}`, runScripts: 'outside-only',
        virtualConsole: new VirtualConsole().on('jsdomError', error => errors.push(error))
    });
    t.after(() => dom.window.close());
    const { window } = dom;
    await new Promise(resolve => window.document.addEventListener('DOMContentLoaded', resolve));
    window.console = { log() {}, warn() {}, error(...args) { errors.push(args); } };
    let response = fixtureText ?? fs.readFileSync(path.join(root, 'data', csv), 'utf8');
    window.fetch = async url => ({ ok: true, text: async () => url === 'info.yml' ? '' : response });
    window.jsyaml = { load: () => ({ last_updated_time: '2026-10-01 12-00' }) };
    if (fs.existsSync(path.join(root, 'table_helpers.js'))) {
        vm.runInContext(fs.readFileSync(path.join(root, 'table_helpers.js'), 'utf8'), dom.getInternalVMContext());
    }
    vm.runInContext(fs.readFileSync(path.join(root, script), 'utf8'), dom.getInternalVMContext());
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await tick();
    return { window, document: window.document, errors, setResponse: text => { response = text; } };
}
function rows(document) { return [...document.querySelectorAll('#data-table tbody tr')]; }
function search(app, text) {
    const input = app.document.getElementById('searchBox');
    input.value = text;
    input.dispatchEvent(new app.window.Event('input'));
}
function rowFixture(v2, overrides = {}) {
    const values = { 'Name #1': 'Shizu', 'Name #2': 'Other', Event: 'Battle', Type: 'Accapella', Year: '2025', Channel: 'RAM', Uploaded: '2025-01-01', URL: 'https://www.youtube.com/watch?v=J0qDMBdgcGM', ID: 'J0qDMBdgcGM', Views: '100', ...overrides };
    const header = v2 ? ['Name #1','Name #2','Event','Location','Stadt','Type','Year','Channel','Uploaded','URL','Views','ID','hidden'] : ['Name #1','Name #2','Event','Type','Year','Channel','Uploaded','URL','ID','Views','Location','Stadt','Event 2'];
    return [header, header.map(key => values[key] || '')];
}

function csvFixture(v2, entries) {
    return [rowFixture(v2)[0], ...entries.map(entry => rowFixture(v2, entry)[1])]
        .map(row => row.join(',')).join('\n');
}

for (const [page, script, csv, leagueIndex] of pages) {
    const v2 = script === 'gscript_v2.js';
    test(`${script}: committed CSV renders without blank rows or errors`, async t => {
        const app = await load(t, page, script, csv);
        assert.ok(rows(app.document).length > 0);
        assert.ok(rows(app.document).every(row => row.cells[0].textContent.trim() || row.cells[1].textContent.trim()));
        assert.deepEqual(app.errors, []);
    });
    test(`${script}: parser skips blank records`, async t => {
        const fixture = csvFixture(v2, [{}, { 'Name #1': 'Mikesh' }]) + '\n\n , \r\n';
        const app = await load(t, page, script, csv, '', fixture);
        assert.equal(app.window.parseCSV('a,b\n1,2\n\n , \r\n').length, 2);
        assert.equal(rows(app.document).length, 2);
    });
    test(`${script}: Uploaded keeps search and highlighting`, async t => {
        const fixture = csvFixture(v2, [
            { 'Name #2': 'Early', Uploaded: '2025-01-01' },
            { 'Name #1': 'Mikesh', Uploaded: '2025-03-01' },
            { 'Name #2': 'Late', Uploaded: '2025-02-01' }
        ]);
        const app = await load(t, page, script, csv, '', fixture);
        search(app, 'Shizu');
        const before = rows(app.document).map(row => row.textContent).sort();
        assert.equal(before.length, 2);
        app.document.getElementById('sort-uploaded').click();
        assert.deepEqual(rows(app.document).map(row => row.textContent).sort(), before);
        assert.deepEqual(rows(app.document).map(row => row.cells[1].textContent), ['Late', 'Early']);
        assert.ok(app.document.querySelector('.highlight'));
    });
    test(`${script}: theme toggle preserves search`, async t => {
        const app = await load(t, page, script, csv);
        search(app, 'Mikesh');
        const before = rows(app.document).map(row => row.textContent);
        app.document.getElementById('dark-mode-toggle').click();
        assert.equal(app.document.getElementById('searchBox').value, 'Mikesh');
        assert.deepEqual(rows(app.document).map(row => row.textContent), before);
        assert.ok(app.document.body.classList.contains('dark-mode'));
        assert.deepEqual(app.errors, []);
    });
    test(`${script}: league buttons match only Channel and Reset clears them`, async t => {
        const fixture = csvFixture(v2, [
            { Channel: 'RAM' },
            { 'Name #1': 'Mikesh', Channel: ' ram ' },
            { 'Name #1': 'Yarambo', Channel: 'DLTLLY' }
        ]);
        const app = await load(t, page, script, csv, '', fixture);
        app.document.querySelector('[data-filter="RAM"]').click();
        const data = app.window.eval('currentData');
        assert.equal(data.length - 1, 2);
        assert.ok(data.slice(1).every(row => row[leagueIndex].trim().toLowerCase() === 'ram'));
        assert.deepEqual(rows(app.document).map(row => row.cells[0].textContent), ['Shizu', 'Mikesh']);
        app.document.querySelector('[data-filter=""]').click();
        assert.equal(rows(app.document).length, 3);
    });
    test(`${script}: imported markup stays literal while highlighted`, async t => {
        const app = await load(t, page, script, csv);
        const payload = '<img src=x onerror="window.pwned=1">Shizu';
        const fixture = rowFixture(script === 'gscript_v2.js', { 'Name #1': payload });
        app.window.populateTable(fixture, 'Shizu');
        assert.equal(rows(app.document)[0].cells[0].textContent, payload);
        assert.equal(app.document.querySelectorAll('#data-table img, #data-table [onerror]').length, 0);
        assert.equal(app.document.querySelector('.highlight').textContent, 'Shizu');
    });
    test(`${script}: imported links reject unsafe protocols and attribute injection`, async t => {
        const app = await load(t, page, script, csv);
        for (const url of ['javascript:alert(1)', 'data:text/html,test', 'http://example.com', 'not a url', 'https://example.com/" onclick="alert(1)']) {
            app.window.populateTable(rowFixture(script === 'gscript_v2.js', { URL: url }));
            assert.equal(app.document.querySelectorAll('#data-table [onclick]').length, 0);
            for (const link of app.document.querySelectorAll('#data-table a')) assert.equal(new URL(link.href).protocol, 'https:');
            if (!url.startsWith('https:')) assert.equal(app.document.querySelectorAll('#data-table a').length, 0);
        }
        app.window.populateTable(rowFixture(script === 'gscript_v2.js'));
        assert.equal(app.document.querySelector('#data-table a').href, 'https://www.youtube.com/watch?v=J0qDMBdgcGM');
    });
    test(`${script}: thumbnail IDs cannot insert HTML`, async t => {
        const app = await load(t, page, script, csv);
        const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent('x"><img src=x onerror=alert(1)>');
        app.window.populateTable(rowFixture(script === 'gscript_v2.js', { URL: url }));
        await tick();
        const link = app.document.querySelector('#data-table a');
        link.dispatchEvent(new app.window.MouseEvent('mouseover', { bubbles: true }));
        link.dispatchEvent(new app.window.MouseEvent('mouseenter'));
        assert.equal(app.document.querySelectorAll('#data-table img, #data-table [onerror]').length, 0);
        app.window.populateTable(rowFixture(script === 'gscript_v2.js'));
        await tick();
        const valid = app.document.querySelector('#data-table a');
        valid.dispatchEvent(new app.window.MouseEvent('mouseover', { bubbles: true }));
        valid.dispatchEvent(new app.window.MouseEvent('mouseenter'));
        assert.equal(app.document.querySelector('#data-table img')?.src, 'https://img.youtube.com/vi/J0qDMBdgcGM/maxresdefault.jpg');
    });
    if (script !== 'script.js') test(`${script}: refresh keeps typed search and selected league`, async t => {
        const app = await load(t, page, script, csv);
        app.document.querySelector('[data-filter="RAM"]').click();
        search(app, 'Shizu');
        const fixture = rowFixture(script === 'gscript_v2.js');
        const otherLeague = [...fixture[1]]; otherLeague[leagueIndex] = 'DLTLLY';
        const otherName = [...fixture[1]]; otherName[0] = 'Different';
        app.setResponse([fixture[0], fixture[1], otherLeague, otherName].map(row => row.join(',')).join('\n'));
        await app.window.fetchOnlineData();
        await tick();
        assert.equal(app.document.getElementById('searchBox').value, 'Shizu');
        assert.equal(rows(app.document).length, 1);
        assert.equal(app.window.eval('currentData')[1][leagueIndex], 'RAM');
    });
}

test('v2: URL percent values are decoded once', async t => {
    const app = await load(t, 'gindex_v2.html', 'gscript_v2.js', 'gsheet_battle_events_v2.csv', '?search=100%25');
    assert.deepEqual(app.errors, []);
    assert.equal(app.document.getElementById('searchBox').value, '100%');
    assert.equal(rows(app.document).length, 0);
});
test('v2: refresh keeps column URL filters and edited search', async t => {
    const app = await load(t, 'gindex_v2.html', 'gscript_v2.js', 'gsheet_battle_events_v2.csv', '?Channel=DLTLLY&search=Mikesh');
    search(app, 'Shizu');
    await app.window.fetchOnlineData();
    await tick();
    assert.equal(app.document.getElementById('searchBox').value, 'Shizu');
    assert.ok(rows(app.document).length > 0);
    assert.ok(app.window.eval('currentData').slice(1).every(row => row[7] === 'DLTLLY' && row.some(cell => cell.toLowerCase().includes('shizu'))));
    assert.equal(rows(app.document).length, app.window.eval('currentData.length - 1'));
});

test('statistics: MC identity is case insensitive', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js');
    const a = rowFixture(false, { 'Name #1': 'SSYNIC', Views: '100' })[1];
    const b = rowFixture(false, { 'Name #1': ' ssynic ', Views: '200' })[1];
    const stats = app.window.computeTopMCs([a,b]);
    const mc = stats.find(mc => mc.name.toLowerCase() === 'ssynic');
    assert.equal(mc.views, 300);
    assert.equal(mc.battles, 2);
    assert.equal(stats.length, 2);
});
test('statistics: standalone interviews and promotions excluded, combined videos retained', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js');
    const events = ['Interview Berlin', 'Interview zum Title Match', 'TEASER LEVEL UP', 'Match-Teaser', 'Promo MAYhem', 'Trailer', 'Battle + Interview', '+ Interview Splash', 'International + Interview MAYhem', 'Battle'];
    const data = events.map(Event => rowFixture(false, { Event })[1]);
    assert.equal(app.window.computeTopMCs(data)[0].battles, 4);
    assert.deepEqual(Array.from(app.window.computeYearlyTopBattles(data)[0].battles, battle => battle.event), events.slice(6));
});
test('statistics: imported names and event fields stay literal and unsafe links are inert', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js');
    const payload = '<img src=x onerror=alert(1)>';
    app.window.renderTopMCs([{ name: payload, views: 100, battles: 1 }]);
    assert.equal(app.document.querySelector('#top-mc-body tr').cells[1].textContent, payload);
    const row = app.window.createBattleRow({ mc1: payload, mc2: 'Other', event: payload, league: payload, views: 100, url: 'javascript:alert(1)' }, 1);
    assert.equal(row.cells[2].textContent, payload);
    assert.equal(row.querySelectorAll('img, [onerror], a').length, 0);
});

for (const [page, script, csv] of [...pages, ['most_viewed.html', 'most_viewed.js', 'battle_events.csv']]) {
    test(`${script}: CSV quotes preserve commas, line breaks and literal double quotes`, async t => {
        const app = await load(t, page, script, csv);
        const parsed = app.window.parseCSV('\uFEFFName,Event,Views\r\n"Artist, One","Berlin\r\nThe ""Final""",12\r\nPlain,"single\nline",0\r\n\r\n , , \r\n');
        assert.deepEqual(Array.from(parsed, row => Array.from(row)), [
            ['Name', 'Event', 'Views'],
            ['Artist, One', 'Berlin\r\nThe "Final"', '12'],
            ['Plain', 'single\nline', '0']
        ]);
        assert.deepEqual(Array.from(app.window.parseCSV('a,b\r1,2\r'), row => Array.from(row)), [['a', 'b'], ['1', '2']]);
    });
}

test('primary: appended ingestion metadata does not add table cells', async t => {
    const header = 'Name #1,Name #2,Event,Type,Year,Channel,Uploaded,URL,ID,Views,Content category,Availability';
    const fixture = header + '\n"Artist, One",Other,"Berlin\nFinal",Accapella,2026,DLTLLY,2026-01-01,https://www.youtube.com/watch?v=J0qDMBdgcGM,J0qDMBdgcGM,1234,battle,available\n';
    const app = await load(t, 'index.html', 'script.js', 'battle_events.csv', '', fixture);
    const rendered = rows(app.document);
    assert.equal(rendered.length, 1);
    assert.equal(rendered[0].cells.length, 9);
    assert.equal(rendered[0].cells[0].textContent, 'Artist, One');
    assert.equal(rendered[0].cells[2].textContent, 'Berlin\nFinal');
    assert.equal(rendered[0].cells[8].textContent, (1234).toLocaleString());
    assert.equal(rendered[0].cells[7].querySelector('a').href, 'https://www.youtube.com/watch?v=J0qDMBdgcGM');
});

test('statistics: explicit content categories determine eligibility before legacy event heuristics', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js');
    const entries = [
        ['battle', 'Interview Arena', true],
        ['interview', 'Berlin', false],
        ['promo', 'Berlin', false],
        ['other', 'Berlin', false],
        [' Battle ', 'Trailer Event', true],
        ['Berlin', 'Battle', true],
        ['Berlin', 'Interview', false]
    ];
    const data = entries.map(([category, Event, expected]) => {
        const row = rowFixture(false, { Event })[1];
        row[10] = category;
        assert.equal(app.window.isBattle(row), expected);
        return row;
    });
    assert.equal(app.window.computeTopMCs(data)[0].battles, 3);
    assert.equal(app.window.computeYearlyTopBattles(data)[0].battles.length, 3);
});

for (const [page, script, csv] of [pages[0], pages[2]]) {
    test(`${script}: natural matchup queries match both opponents in either order`, async t => {
        const app = await load(t, page, script, csv, '', csvFixture(script === 'gscript_v2.js', [
            {'Name #1':'Mikesh', 'Name #2':'Kato'}, {'Name #1':'Mikesh','Name #2':'Other'}
        ]));
        for (const query of ['Mikesh Kato','kato vs. MIKESH','  Mikesh   vs Kato  ']) {
            search(app, query);
            assert.equal(rows(app.document).length, 1);
            assert.equal(rows(app.document)[0].cells[1].textContent, 'Kato');
        }
        search(app, 'nobody nowhere');
        assert.equal(rows(app.document).length, 0);
        assert.equal(app.document.getElementById('empty-results').hidden, false);
    });
}

for (const [page, script, csv] of [pages[0], pages[2]]) {
    test(`${script}: category selector excludes interviews by default and can reveal them`, async t => {
        const v2 = script === 'gscript_v2.js';
        const header = [...rowFixture(v2)[0], 'Content category'];
        const fixture = [header, [...rowFixture(v2, {Event:'Battle'})[1], 'battle'], [...rowFixture(v2, {Event:'Interview'})[1], 'interview']].map(r=>r.join(',')).join('\n');
        const app = await load(t,page,script,csv,'',fixture);
        assert.equal(rows(app.document).length,1);
        const selector = app.document.getElementById('content-category');
        selector.value='interview';selector.dispatchEvent(new app.window.Event('change'));
        assert.equal(rows(app.document).length,1);
        assert.match(rows(app.document)[0].textContent,/Interview/);
        selector.value='all';selector.dispatchEvent(new app.window.Event('change'));
        assert.equal(rows(app.document).length,2);
    });
}

test('gscript_v2.js: visible rows omit ID and hidden cells', async t => {
    const fixture = csvFixture(true, [{
        'Name #1': 'Shizu',
        ID: 'J0qDMBdgcGM',
        hidden: 'machine-only-event-text',
        Event: 'Public Event'
    }]);
    const app = await load(t, 'gindex_v2.html', 'gscript_v2.js', 'gsheet_battle_events_v2.csv', '', fixture);
    const row = rows(app.document)[0];
    assert.equal(row.cells.length, 11);
    assert.equal(app.document.querySelectorAll('#data-table thead th').length, 11);
    assert.equal(row.textContent.includes('J0qDMBdgcGM'), false);
    assert.equal(row.textContent.includes('machine-only-event-text'), false);
    assert.equal(row.cells[2].textContent.includes('Public Event'), true);
});

test('gscript_v2.js: initial fetch failure preserves table headers', async t => {
    const errors = [];
    const dom = new JSDOM(fs.readFileSync(path.join(root, 'gindex_v2.html'), 'utf8'), {
        url: 'https://battledb.test/gindex_v2.html', runScripts: 'outside-only',
        virtualConsole: new VirtualConsole().on('jsdomError', error => errors.push(error))
    });
    t.after(() => dom.window.close());
    const { window } = dom;
    await new Promise(resolve => window.document.addEventListener('DOMContentLoaded', resolve));
    window.console = { log() {}, warn() {}, error(...args) { errors.push(args); } };
    window.fetch = async url => url === 'info.yml'
        ? { ok: true, text: async () => '' }
        : { ok: false, status: 503, text: async () => 'unavailable' };
    window.jsyaml = { load: () => ({ last_updated_time: '2026-10-01 12-00' }) };
    vm.runInContext(fs.readFileSync(path.join(root, 'table_helpers.js'), 'utf8'), dom.getInternalVMContext());
    vm.runInContext(fs.readFileSync(path.join(root, 'gscript_v2.js'), 'utf8'), dom.getInternalVMContext());
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await tick();
    await tick();
    assert.equal(window.document.querySelectorAll('#data-table thead th').length, 11);
    assert.match(rows(window.document)[0].textContent, /Error (displaying|loading) data/i);
});

test('gscript_v2.js: failed refresh keeps existing rendered rows', async t => {
    const fixture = csvFixture(true, [{ 'Name #1': 'Shizu', 'Name #2': 'Kato' }]);
    const app = await load(t, 'gindex_v2.html', 'gscript_v2.js', 'gsheet_battle_events_v2.csv', '', fixture);
    const before = rows(app.document).map(row => row.textContent);
    assert.equal(before.length, 1);
    app.window.fetch = async () => ({ ok: false, status: 503, text: async () => 'unavailable' });
    await app.window.fetchData('/data/gsheet_battle_events_v2.csv');
    await tick();
    assert.equal(app.document.querySelectorAll('#data-table thead th').length, 11);
    assert.deepEqual(rows(app.document).map(row => row.textContent), before);
    assert.equal(rows(app.document)[0].cells[0].textContent.includes('Shizu'), true);
});

test('pages expose navigation through data attributes instead of inline handlers', async t => {
    for (const [page, script, csv] of [...pages, ['most_viewed.html', 'most_viewed.js', 'battle_events.csv'], ['subpage.html', 'subpage.js', 'battle_events.csv']]) {
        const app = await load(t, page, script, csv);
        assert.equal(app.document.querySelectorAll('[onclick]').length, 0);
        assert.ok(app.document.querySelector('[data-navigate], [data-return-database], [data-refresh-online]'));
    }
});

test('database pages navigate when data-navigate and refresh controls are clicked', async t => {
    for (const [page, script, csv] of pages) {
        const app = await load(t, page, script, csv);
        const BattleTable = app.window.eval('BattleTable');
        const navigated = [];
        BattleTable.navigate = target => { navigated.push(target); };
        let refreshed = 0;
        if (typeof app.window.fetchOnlineData === 'function') {
            app.window.fetchOnlineData = () => { refreshed += 1; };
        }
        const navigateButtons = [...app.document.querySelectorAll('[data-navigate]')];
        assert.ok(navigateButtons.length > 0, page);
        for (const button of navigateButtons) button.click();
        assert.deepEqual(navigated, navigateButtons.map(button => button.dataset.navigate));
        const refresh = app.document.querySelector('[data-refresh-online]');
        if (refresh) {
            refresh.click();
            assert.equal(refreshed, 1);
        }
    }
});

test('most_viewed.html back button click returns to the curated database', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js', 'battle_events.csv', '?returnTo=gindex_v2.html&search=Shizu');
    const BattleTable = app.window.eval('BattleTable');
    const navigated = [];
    BattleTable.navigate = target => { navigated.push(target); };
    const back = app.document.querySelector('[data-return-database]');
    assert.ok(back);
    back.click();
    assert.deepEqual(navigated, ['gindex_v2.html']);
});

test('subpage.html back button click returns to the main database', async t => {
    const app = await load(t, 'subpage.html', 'subpage.js', 'battle_events.csv', '?returnTo=index.html');
    const BattleTable = app.window.eval('BattleTable');
    const navigated = [];
    BattleTable.navigate = target => { navigated.push(target); };
    const back = app.document.querySelector('[data-return-database]');
    assert.ok(back);
    back.click();
    assert.deepEqual(navigated, ['index.html']);
});

test('curated event fallback uses IDs and never replaces manual fields or mutates source rows', async t => {
    const app = await load(t,'gindex_v2.html','gscript_v2.js','gsheet_battle_events_v2.csv','',csvFixture(true,[{}]));
    const curated = [['ID','Event','Location','Stadt'],['one','','',''],['two','Manual event','Manual venue','Manual city']];
    const imported = [['ID','Event','Content category'],['two','Imported event','battle'],['one','Frankfurt','battle']];
    const before = JSON.stringify(curated);
    app.window.curatedFixture = curated; app.window.importedFixture = imported;
    const enriched = app.window.eval('BattleTable.enrichCurated(curatedFixture, importedFixture)');
    assert.equal(enriched[1][1],'Frankfurt');
    assert.equal(enriched[2][1],'Manual event');
    assert.equal(enriched[2][2],'Manual venue');
    assert.equal(enriched[2][3],'Manual city');
    assert.equal(enriched[1][2],'');
    assert.equal(JSON.stringify(curated),before);
});

for (const [page, script, csv] of [pages[0], pages[2]]) {
    test(`${script}: navigation serializes and restores query league category and sort`, async t => {
        const app = await load(t,page,script,csv,'?search=Mikesh&league=DLTLLY&category=all&sort=views-asc',csvFixture(script==='gscript_v2.js',[
            {'Name #1':'Mikesh','Name #2':'High',Channel:'DLTLLY',Views:'300'},
            {'Name #1':'Mikesh','Name #2':'Low',Channel:'DLTLLY',Views:'100'},
            {'Name #1':'Mikesh',Channel:'RAM',Views:'50'}
        ]));
        assert.deepEqual(rows(app.document).map(r=>r.cells[1].textContent),['Low','High']);
        search(app,'High');
        const params = new URL(app.window.location.href).searchParams;
        assert.equal(params.get('search'),'High');
        assert.equal(params.get('league'),'DLTLLY');
        assert.equal(params.get('category'),'all');
        const stats = new URL(app.window.eval("BattleTable.navigationURL('most_viewed.html')"));
        assert.equal(stats.searchParams.get('returnTo'),page);
        assert.equal(stats.searchParams.get('search'),'High');
    });
}

for (const [page, script, csv] of [pages[0], pages[2]]) {
    test(`${script}: information link href carries the return context without inline JavaScript`, async t => {
        const app = await load(t,page,script,csv,'?category=all&league=DLTLLY',csvFixture(script==='gscript_v2.js',[{Channel:'DLTLLY'}]));
        search(app,'Shizu');
        const link = app.document.querySelector('.footer-link');
        const target = new URL(link.href);
        assert.equal(target.searchParams.get('search'),'Shizu');
        assert.equal(target.searchParams.get('returnTo'),page);
        assert.equal(target.searchParams.get('league'),'DLTLLY');
        assert.equal(link.getAttribute('onclick'),null);
    });
}

for (const [page, script, csv] of [pages[0], pages[2]]) {
    test(`${script}: format composes with search and league, toggles off and survives navigation`, async t => {
        const fixture = csvFixture(script === 'gscript_v2.js', [
            {Channel:'DLTLLY', Type:'On Beat', 'Name #2':'Beat'},
            {Channel:'DLTLLY', 'Name #2':'Acapella'},
            {Channel:'RAM', Type:'On Beat'},
            {Channel:'DLTLLY', Type:'On Beat', 'Name #1':'Else'}
        ]);
        const app = await load(t,page,script,csv,'',fixture);
        search(app,'Shizu');
        app.document.querySelector('[data-filter="DLTLLY"]').click();
        const beat = app.document.querySelector('[data-filter="On Beat"]');
        beat.click();
        assert.equal(app.document.getElementById('searchBox').value,'Shizu');
        assert.deepEqual(rows(app.document).map(r=>r.cells[1].textContent),['Beat']);
        assert.equal(beat.getAttribute('aria-pressed'),'true');
        const target = new URL(app.window.eval("BattleTable.navigationURL('most_viewed.html')"));
        assert.equal(target.searchParams.get('onBeat'),'1');
        assert.equal(target.searchParams.get('league'),'DLTLLY');
        const restored = await load(t,page,script,csv,target.search,fixture);
        assert.deepEqual(rows(restored.document).map(r=>r.cells[1].textContent),['Beat']);
        beat.click();
        assert.equal(rows(app.document).length,2);
        app.document.querySelector('[data-filter="DLTLLY"]').click();
        assert.equal(rows(app.document).length,3);
        beat.click();
        app.document.querySelector('[data-filter=""]').click();
        assert.equal(rows(app.document).length,4);
        assert.equal(beat.getAttribute('aria-pressed'),'false');
    });
    test(`${script}: face-offs are discoverable separately and do not mutate manual event text`, async t => {
        const v2 = script === 'gscript_v2.js';
        const header = [...rowFixture(v2)[0], 'Content category'];
        const fixture = [header, ...['FACE-OFF','Face off Berlin','Faceoff','Battle'].map(Event=>[...rowFixture(v2,{Event})[1],'battle'])].map(r=>r.join(',')).join('\n');
        const app = await load(t,page,script,csv,'',fixture);
        assert.equal(rows(app.document).length,1);
        const select = app.document.getElementById('content-category');
        select.value='faceoff'; select.dispatchEvent(new app.window.Event('change'));
        assert.deepEqual(rows(app.document).map(r=>r.cells[2].textContent),['FACE-OFF','Face off Berlin','Faceoff']);
        assert.ok(rows(app.document).every(r=>r.querySelector('.content-badge').textContent==='Face-off'));
    });
    test(`${script}: trophy includes title-match spelling variants and composes with format`, async t => {
        const fixture = csvFixture(script === 'gscript_v2.js', ['TITLEMATCH','Title Match','Title-Match','🏆','Ordinary Battle','Notitlematch'].map(Event=>({Event,Type:'On Beat',Channel:'FOB','Name #1':'Vyrus','Name #2':'Steel'})));
        const app = await load(t,page,script,csv,'',fixture);
        search(app,'Vyrus Steel');
        app.document.querySelector('[data-filter="FOB"]').click();
        app.document.querySelector('[data-filter="On Beat"]').click();
        [...app.document.querySelectorAll('[data-filter]')].find(button => button.dataset.filter === '🏆').click();
        assert.equal(app.document.getElementById('searchBox').value,'Vyrus Steel');
        assert.deepEqual(rows(app.document).map(r=>r.cells[2].textContent),['TITLEMATCH','Title Match','Title-Match','🏆']);
        assert.equal(new URL(app.window.location.href).searchParams.get('titleMatch'),'1');
        assert.equal([...app.document.querySelectorAll('[data-filter]')].find(button => button.dataset.filter === '🏆').getAttribute('aria-pressed'),'true');
        const restored = await load(t,page,script,csv,new URL(app.window.location.href).search,fixture);
        assert.equal(rows(restored.document).length,4);
        [...app.document.querySelectorAll('[data-filter]')].find(button => button.dataset.filter === '🏆').click();
        assert.equal(rows(app.document).length,6);
    });
}

test('statistics: face-offs with stale battle categories do not count toward MC or yearly rankings', async t => {
    const app = await load(t,'most_viewed.html','most_viewed.js');
    const data = ['FACE-OFF','Face off','Faceoff','Battle'].map(Event => {
        const row = rowFixture(false,{Event})[1]; row[10]='battle'; return row;
    });
    assert.equal(app.window.computeTopMCs(data)[0].battles,1);
    assert.equal(app.window.computeYearlyTopBattles(data)[0].battles.length,1);
});

for (const [page, script, csv] of pages) {
    const v2 = script === 'gscript_v2.js';
    test(`${script}: customer search ignores accents and hidden technical substrings`, async t => {
        const app = await load(t, page, script, csv, '', csvFixture(v2, [
            { 'Name #1': 'Jäl', Event: 'München' },
            { 'Name #1': 'Shizu', ID: 'pbJaLLca8ec', URL: 'https://www.youtube.com/watch?v=pbJaLLca8ec', hidden: 'Munchen' }
        ]));
        for (const query of ['Jal', 'Jäl', 'Munchen', 'München']) {
            search(app, query);
            assert.equal(rows(app.document).length, 1, query);
            assert.match(rows(app.document)[0].textContent, /Jäl/);
        }
        search(app, 'pbJaLL');
        assert.equal(rows(app.document).length, 0);
    });
}

test('statistics: reviewed artist aliases merge without rewriting source names', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js', undefined, '', csvFixture(false, [{}]));
    const data = [
        rowFixture(false, { 'Name #1': 'SSYNIC', 'Name #2': 'BONG TEGGY', Views: '100' })[1],
        rowFixture(false, { 'Name #1': 'BMCL TITELMATCH: SSYNIC', 'Name #2': 'BONG TEGGY - REMATCH', Views: '200' })[1],
        rowFixture(false, { 'Name #1': 'Someone - REMATCH', 'Name #2': 'Other', Views: '5' })[1]
    ];
    const before = JSON.stringify(data);
    const stats = app.window.computeTopMCs(data);
    for (const name of ['ssynic', 'bong teggy']) {
        const mc = stats.find(mc => mc.name.toLowerCase() === name);
        assert.equal(mc.views, 300);
        assert.equal(mc.battles, 2);
    }
    assert.ok(stats.some(mc => mc.name === 'Someone - REMATCH'));
    assert.equal(JSON.stringify(data), before);
});

for (const [page, script, csv] of [pages[0], pages[2]]) {
    test(`${script}: compilation shows matchups separately and preserves a manual event`, async t => {
        const v2 = script === 'gscript_v2.js';
        const entry = { 'Name #1': 'LBB', 'Name #2': 'Ssynic', ID: '6_bXVyjHLF4', Event: 'Kato vs Brian Damage' };
        const app = await load(t, page, script, csv, '', csvFixture(v2, [entry]));
        search(app, 'Kato Brian Damage');
        assert.equal(rows(app.document).length, 1);
        assert.match(rows(app.document)[0].cells[0].textContent, /Includes: LBB vs Ssynic; Kato vs Brian Damage/);
        assert.equal(rows(app.document)[0].cells[2].textContent, 'MAYhem3');
        const manual = rowFixture(v2, { ...entry, Event: 'My manual event' });
        const before = JSON.stringify(manual);
        app.window.populateTable(manual);
        assert.equal(rows(app.document)[0].cells[2].textContent, 'My manual event');
        assert.equal(JSON.stringify(manual), before);
    });
}

test('statistics: compilation appears once in yearly lists and is excluded from MC totals', async t => {
    const app = await load(t, 'most_viewed.html', 'most_viewed.js', undefined, '', csvFixture(false, [{}]));
    const row = rowFixture(false, { ID: '6_bXVyjHLF4', 'Name #1': 'LBB', 'Name #2': 'Ssynic', Event: 'Kato vs Brian Damage' })[1];
    assert.equal(app.window.computeTopMCs([row]).length, 0);
    const battles = app.window.computeYearlyTopBattles([row])[0].battles;
    assert.equal(battles.length, 1);
    const tr = app.window.createBattleRow(battles[0], 1);
    assert.match(tr.cells[1].textContent, /LBB vs Ssynic; Kato vs Brian Damage/);
    assert.equal(tr.cells[2].textContent, 'MAYhem3');
});
