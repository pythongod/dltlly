const DATA_URL = '/data/battle_events.csv';
const MC1_INDEX = 0;
const MC2_INDEX = 1;
const EVENT_INDEX = 2;
const YEAR_INDEX = 4;
const LEAGUE_INDEX = 5;
const UPLOADED_INDEX = 6;
const URL_INDEX = 7;
const VIEWS_INDEX = 9;
const START_YEAR = 2010;
const THEME_KEY = 'theme';

const MC_HEADERS = ['Rank', 'MC', 'Total Views', 'Battle Count'];
const YEAR_HEADERS = ['Rank', 'Matchup', 'Event', 'League', 'Views', 'URL'];

let topMCCache = [];
let yearlyBattleCache = [];

function parseCSV(text) {
    return BattleTable.parseCSV(text);
}

function formatNumber(num) {
    return num.toLocaleString();
}

// A "+ Interview" suffix denotes a battle with an additional interview.
function isBattle(row) {
    const category = String(row[10] || '').trim().toLowerCase();
    if (/\bface[\s‐‑–-]*off\b/i.test(String(row[EVENT_INDEX] || ''))) return false;
    if (['battle', 'faceoff', 'interview', 'promo', 'other'].includes(category)) return category === 'battle';
    const event = String(row[EVENT_INDEX] || '');
    if (/\b(teaser|trailer|promo(?:tion(?:al)?)?)\b/i.test(event)) return false;
    return !/\binterview\b/i.test(event) || /(?:\+|&|\band\b|\bund\b)\s*interview\b/i.test(event);
}

function computeTopMCs(rows) {
    const totals = new Map();

    rows.forEach(row => {
        if (!isBattle(row) || BattleTable.compilation(row[8])) return;
        const views = parseInt(row[VIEWS_INDEX], 10);
        if (Number.isNaN(views)) {
            return;
        }
        [row[MC1_INDEX], row[MC2_INDEX]].forEach(name => {
            if (!name) {
                return;
            }
            const trimmed = BattleTable.canonicalArtist(name);
            if (!trimmed) {
                return;
            }
            const key = trimmed.toLowerCase();
            const entry = totals.get(key) || { name: trimmed, views: 0, battles: 0 };
            entry.views += views;
            entry.battles += 1;
            totals.set(key, entry);
        });
    });

    return Array.from(totals.values())
        .sort((a, b) => b.views - a.views)
        .slice(0, 10);
}

function computeYearlyTopBattles(rows) {
    const byYear = new Map();

    rows.forEach(row => {
        if (!isBattle(row)) return;
        const year = parseInt(row[YEAR_INDEX], 10);
        const views = parseInt(row[VIEWS_INDEX], 10);
        if (Number.isNaN(year) || Number.isNaN(views) || year < START_YEAR) {
            return;
        }

        if (!byYear.has(year)) {
            byYear.set(year, []);
        }

        const compilation = BattleTable.compilation(row[8]);
        byYear.get(year).push({
            matchup: compilation ? `${compilation.matchups} (compilation)` : null,
            mc1: row[MC1_INDEX],
            mc2: row[MC2_INDEX],
            event: compilation && row[EVENT_INDEX] === compilation.parsedEvent ? compilation.event : row[EVENT_INDEX],
            league: row[LEAGUE_INDEX],
            uploaded: row[UPLOADED_INDEX],
            url: row[URL_INDEX],
            views
        });
    });

    const sortedYears = Array.from(byYear.keys()).sort((a, b) => b - a);

    return sortedYears.map(year => ({
        year,
        battles: byYear.get(year)
            .sort((a, b) => b.views - a.views)
            .slice(0, 10)
    }));
}

function renderTopMCs(mcs) {
    topMCCache = mcs;
    const tbody = document.getElementById('top-mc-body');
    tbody.innerHTML = '';

    if (!mcs.length) {
        tbody.innerHTML = '<tr><td colspan="4">No MC data available.</td></tr>';
        return;
    }

    mcs.forEach((mc, index) => {
        const tr = document.createElement('tr');
        [index + 1, mc.name, formatNumber(mc.views), mc.battles].forEach(value => {
            const td = document.createElement('td');
            td.textContent = value;
            tr.appendChild(td);
        });
        [...tr.cells].forEach((cell, index) => { cell.dataset.label = MC_HEADERS[index]; });
        tbody.appendChild(tr);
    });
}

function createBattleRow(battle, rank) {
    const tr = document.createElement('tr');
    const matchup = battle.matchup || `${battle.mc1} vs ${battle.mc2}`;
    [rank, matchup, battle.event || '', battle.league || '', formatNumber(battle.views)].forEach(value => {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
    });
    const linkCell = document.createElement('td');
    linkCell.className = 'battle-link';
    BattleTable.appendLink(linkCell, battle.url, 'Watch');
    tr.appendChild(linkCell);
    [...tr.cells].forEach((cell, index) => { cell.dataset.label = YEAR_HEADERS[index] === 'URL' ? 'Watch' : YEAR_HEADERS[index]; });
    return tr;
}

function renderYearlyBattles(yearlyData) {
    yearlyBattleCache = yearlyData;
    const container = document.getElementById('yearly-sections');
    container.innerHTML = '';

    if (!yearlyData.length) {
        container.innerHTML = '<p>No battles available after 2010.</p>';
        return;
    }

    yearlyData.forEach(({ year, battles }) => {
        const section = document.createElement('div');
        section.className = 'year-section';

        const sectionHeading = document.createElement('div');
        sectionHeading.className = 'section-heading';

        const heading = document.createElement('h3');
        heading.textContent = year;
        sectionHeading.appendChild(heading);

        const actionWrapper = document.createElement('div');
        actionWrapper.className = 'table-actions';
        actionWrapper.innerHTML = `
            <button class="copy-btn" data-copy-target="yearly" data-year="${year}" data-copy-format="plain">Copy</button>
            <button class="copy-btn" data-copy-target="yearly" data-year="${year}" data-copy-format="reddit">Copy Reddit</button>
        `;
        sectionHeading.appendChild(actionWrapper);
        section.appendChild(sectionHeading);

        if (!battles.length) {
            section.innerHTML += '<p>No battle data.</p>';
            container.appendChild(section);
            return;
        }

        const table = document.createElement('table');
        const thead = document.createElement('thead');
        thead.innerHTML = `
            <tr>
                <th>#</th>
                <th>Matchup</th>
                <th>Event</th>
                <th>League</th>
                <th>Views</th>
                <th>Link</th>
            </tr>
        `;
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        battles.forEach((battle, idx) => {
            tbody.appendChild(createBattleRow(battle, idx + 1));
        });
        table.appendChild(tbody);
        section.appendChild(table);
        container.appendChild(section);
    });
}

function handleError(message) {
    const mcBody = document.getElementById('top-mc-body');
    const yearlyContainer = document.getElementById('yearly-sections');
    mcBody.replaceChildren();
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.textContent = message;
    tr.appendChild(td);
    mcBody.appendChild(tr);
    yearlyContainer.replaceChildren();
    const notice = document.createElement('p');
    notice.textContent = message;
    yearlyContainer.appendChild(notice);
}

function formatPlainTable(headers, rows) {
    const headerLine = headers.join('\t');
    const rowLines = rows.map(row => row.join('\t'));
    return [headerLine, ...rowLines].join('\n');
}

function formatRedditTable(headers, rows) {
    const headerLine = `| ${headers.join(' | ')} |`;
    const separator = `|${headers.map(() => ' --- ').join('|')}|`;
    const rowLines = rows.map(row => `| ${row.join(' | ')} |`);
    return [headerLine, separator, ...rowLines].join('\n');
}

function buildMCTableText(format) {
    if (!topMCCache.length) {
        return '';
    }
    const rows = topMCCache.map((mc, index) => [
        index + 1,
        mc.name,
        format === 'reddit' ? formatNumber(mc.views) : mc.views,
        mc.battles
    ]);
    return format === 'reddit'
        ? formatRedditTable(MC_HEADERS, rows)
        : formatPlainTable(MC_HEADERS, rows);
}

function getYearEntry(year) {
    return yearlyBattleCache.find(entry => entry.year === year);
}

function buildYearlyTableText(year, format) {
    const entry = getYearEntry(year);
    if (!entry || !entry.battles.length) {
        return '';
    }
    const rows = entry.battles.map((battle, index) => [
        index + 1,
        battle.matchup || `${battle.mc1} vs ${battle.mc2}`,
        battle.event || '',
        battle.league || '',
        format === 'reddit' ? formatNumber(battle.views) : battle.views,
        battle.url || ''
    ]);
    const tableString = format === 'reddit'
        ? formatRedditTable(YEAR_HEADERS, rows)
        : formatPlainTable(YEAR_HEADERS, rows);
    return `Year ${year}\n${tableString}`;
}

function showCopyFeedback(button, message, isError = false) {
    if (!button) return;
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = message;
    if (isError) {
        button.classList.add('copy-btn-error');
    }
    setTimeout(() => {
        button.disabled = false;
        button.textContent = originalText;
        button.classList.remove('copy-btn-error');
    }, 1500);
}

async function copyToClipboard(text, button) {
    if (!text) {
        showCopyFeedback(button, 'No data', true);
        return;
    }

    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
        }
        showCopyFeedback(button, 'Copied!');
    } catch (error) {
        console.error('Copy failed', error);
        showCopyFeedback(button, 'Copy failed', true);
    }
}

function handleCopyButton(button) {
    const target = button.dataset.copyTarget;
    const format = button.dataset.copyFormat || 'plain';
    let output = '';

    if (target === 'top-mc') {
        output = buildMCTableText(format);
    } else if (target === 'yearly') {
        const year = parseInt(button.dataset.year, 10);
        output = buildYearlyTableText(year, format);
    }

    copyToClipboard(output, button);
}

function updateDarkModeButton(isDark) {
    const toggle = document.getElementById('stats-dark-mode');
    if (toggle) {
        toggle.textContent = isDark ? 'Light Mode' : 'Dark Mode';
    }
}

function setTheme(isDark) {
    document.body.classList.toggle('dark-mode', isDark);
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    updateDarkModeButton(isDark);
}

function initThemeToggle() {
    const preferredDark = localStorage.getItem(THEME_KEY) === 'dark';
    setTheme(preferredDark);
    const toggle = document.getElementById('stats-dark-mode');
    if (toggle) {
        toggle.addEventListener('click', () => {
            const currentlyDark = document.body.classList.contains('dark-mode');
            setTheme(!currentlyDark);
        });
    }
}

function initCopyDelegation() {
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-copy-target]');
        if (!button) {
            return;
        }
        event.preventDefault();
        handleCopyButton(button);
    });
}

function init() {
    BattleTable.bindNavigation();
    initThemeToggle();
    initCopyDelegation();

    fetch(DATA_URL)
        .then(response => {
            if (!response.ok) {
                throw new Error('Failed to load data');
            }
            return response.text();
        })
        .then(text => {
            const rows = parseCSV(text);
            if (!rows.length) {
                throw new Error('Battle data is empty');
            }
            const dataRows = rows.slice(1);
            const mcData = computeTopMCs(dataRows);
            const yearlyData = computeYearlyTopBattles(dataRows);
            renderTopMCs(mcData);
            renderYearlyBattles(yearlyData);
        })
        .catch(err => {
            console.error(err);
            handleError('Unable to load battle data. Please try again later.');
        });
}

document.addEventListener('DOMContentLoaded', init);
