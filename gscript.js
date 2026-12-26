let csvData = []; // Declare csvData to store the CSV data
let currentData = []; // Data currently displayed (filtered or full dataset)
let activeLeague = '';
const googleSheetURL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSTQCuvOmXn1mJTpP8Xsxs_hQGuGvKgWuvbb_ZwvuM2rCb0hBmNUOEKiyk25-hy5ljG-4tCuLqVwrRx/pub?gid=1245526804&single=true&output=csv';
const localGsheetCSVURL = '/data/gsheet_battle_events.csv';

// Function to parse CSV text into a 2D array
function parseCSV(text) {
    return BattleTable.parseCSV(text);
}

function populateTable(data, searchText = '') {
    const tableBody = document.getElementById('data-table').getElementsByTagName('tbody')[0];
    tableBody.innerHTML = '';
    let count = 0; // Initialize a counter for the number of rows
    data.forEach((row, index) => {
        if (index === 0) return; // Skip header row
        count++; // Increment count for each row
        const tr = document.createElement('tr');
        
        // Define the order of columns we want
        // Name #1,Name #2,Event,Type,Year,Channel,Uploaded,URL,ID,Views,Location,Stadt,Event 2
        const columnOrder = [0, 1, 12, 10, 11, 3, 4, 5, 6, 7, 9];
        
        columnOrder.forEach(cellIndex => {
            const td = document.createElement('td');
            const rawValue = row[cellIndex] == null ? '' : String(row[cellIndex]);
            let cellContent = rawValue;

            if (cellIndex === 9) {
                const parsedViews = parseInt(rawValue, 10);
                cellContent = Number.isNaN(parsedViews) ? rawValue : parsedViews.toLocaleString();
            }

            if (cellIndex === 7) {
                BattleTable.appendLink(td, cellContent, 'Link', true);
            } else {
                BattleTable.highlight(td, cellContent, searchText);
            }

            tr.appendChild(td);
        });

        tableBody.appendChild(tr);
    });
    document.getElementById('search-results').textContent = `Search results: ${count}`;
    //addYouTubeThumbnails(); // Add YouTube thumbnails after populating the table
}

// Function to sort data by uploaded date
function sortDataByUploaded(data) {
    return data.slice(1).sort((a, b) => {
        if (!a[6] || !b[6]) {
            return !a[6] ? 1 : -1;
        }
        const datePattern = /(\d{4}-\d{1,2}-\d{1,2})/;
        const dateStringA = (a[6].match(datePattern) || [])[1];
        const dateStringB = (b[6].match(datePattern) || [])[1];
        const dateA = dateStringA ? new Date(dateStringA) : new Date(0);
        const dateB = dateStringB ? new Date(dateStringB) : new Date(0);
        return dateB - dateA;
    });
}

// Function to sort data by views
function sortDataByViews(data, isAscending) {
    return data.slice(1).sort((a, b) => {
        const viewsA = parseInt(a[9]);
        const viewsB = parseInt(b[9]);

        return isAscending ? viewsA - viewsB : viewsB - viewsA; // For ascending or descending order
    });
}

// Function to search within the table
function searchTable(data, searchText) {
    const filteredData = BattleTable.filterLeague(data, activeLeague).filter((row, index) => {
        if (index === 0) return true;
        return BattleTable.matches(row, searchText, data[0]);
    });
    currentData = filteredData;
    const numResults = filteredData.length - 1;
    document.getElementById('search-results').textContent = `Search results: ${numResults}`;
    populateTable(filteredData, searchText);
}

// Function to get URL parameters
function getUrlParameter(name) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(name);
}

// Function to toggle dark mode
function toggleDarkMode(on) {
    const body = document.body;
    body.classList.toggle("dark-mode", on);
    localStorage.setItem("theme", on ? "dark" : "light");
}

// Function to fetch data from a given URL and populate the table
function fetchData(url, searchText = '') {
    return fetch(url)
        .then(response => {
            if (!response.ok) throw new Error(`Failed to load data (${response.status})`);
            return response.text();
        })
        .then(text => {
            csvData = parseCSV(text);
            currentData = csvData;
            searchTable(csvData, document.getElementById('searchBox').value);
        })
        .catch(error => console.error('Error fetching the CSV file:', error));
}

// Function to fetch the latest Google Sheet data
function fetchOnlineData() {
    return fetchData(googleSheetURL)
        .then(() => {
            console.log('Table updated with latest Google Sheets data.');
        })
        .catch(error => console.error('Failed to load Google Sheets data.', error));
}

document.getElementById('dark-mode-toggle').addEventListener('click', function() {
    const isDarkMode = document.body.classList.toggle('dark-mode');
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
});

// Combined DOMContentLoaded event listener
document.addEventListener('DOMContentLoaded', function() {
    const searchBox = document.getElementById('searchBox');
    BattleTable.bindNavigation();
    const searchText = getUrlParameter('search') || '';
    searchBox.value = searchText;

    document.getElementById('sort-uploaded').addEventListener('click', () => {
        const sortedData = sortDataByUploaded(currentData);
        populateTable([currentData[0], ...sortedData], searchBox.value);
    });

    document.getElementById('sort-views').addEventListener('click', () => {
        const header = document.getElementById('sort-views');
        const isAscending = header.classList.contains('asc');
        
        header.classList.toggle('asc', !isAscending);
        header.classList.toggle('desc', isAscending);

        const sortedData = sortDataByViews(currentData, isAscending);
        populateTable([currentData[0], ...sortedData], searchBox.value);
    });

    searchBox.addEventListener('input', () => {
        searchTable(csvData, searchBox.value);
    });

    // Initial fetch from the local Google Sheet CSV file
    fetchData(localGsheetCSVURL, searchText);

    document.querySelectorAll('.filter-btn[data-filter]').forEach(btn => {
        btn.addEventListener('click', function() {
            applyFilter(this.getAttribute('data-filter'), this.getAttribute('data-filter-column'));
        });
    });

    fetch('info.yml')
        .then(response => response.text())
        .then(yamlText => {
            const yamlData = jsyaml.load(yamlText);
            const lastUpdatedTime = yamlData.last_updated_time;
            const formattedDateTime = lastUpdatedTime.replace(/(\d{4}-\d{2}-\d{2}) (\d{2})-(\d{2})/, '$1 $2:$3');
            document.getElementById('last-updated').textContent += formattedDateTime;
        })
        .catch(error => console.error('Error fetching or parsing the YAML file:', error));

    // Check local storage for theme preference and apply it
    const preferredTheme = localStorage.getItem("theme");
    toggleDarkMode(preferredTheme === "dark");

    // Ensure thumbnails are added after the table is populated
    addYouTubeThumbnails();
});

// Function to add YouTube thumbnails on hover
function addYouTubeThumbnails() {
    BattleTable.addThumbnails(document.getElementById('data-table'));
}

function applyFilter(filter, column) {
    const searchBox = document.getElementById('searchBox');
    if (column === 'Channel') {
        activeLeague = filter;
    } else {
        activeLeague = '';
        searchBox.value = filter;
    }
    searchTable(csvData, searchBox.value);
}
