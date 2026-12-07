'use strict';
/* ===== Airport registry =====
   Every airport the sim can load is listed here. The facility-select screen is
   built from this list. To add an airport:
     1. copy js/airports/ktpa.js to js/airports/<icao>.js and replace its data
     2. add an entry below with ready: true
     3. add a <script> tag for the new file in index.html
   See docs/ADDING_AN_AIRPORT.md for the full checklist. */
const AIRPORTS = {
  list: [
    { id: 'KTPA', name: 'Tampa International', artcc: 'ZMA', facility: 'D12 Tampa ATCT', meta: 'Class B · Runways 1L/19R, 1R/19L, 10/28', ready: true },
    { id: 'KMCO', name: 'Orlando International', artcc: 'ZJX', facility: 'F11 Orlando ATCT', meta: 'Class B · coming soon', ready: false },
    { id: 'KMIA', name: 'Miami International', artcc: 'ZMA', facility: 'MIA ATCT', meta: 'Class B · coming soon', ready: false },
  ],
  get: id => AIRPORTS.list.find(a => a.id === id),
};
