'use strict';
/* ===== Facility list (drives the facility-select screen) ===== */
const AIRPORTS = {
  list: [
    { id: 'KTPA', name: 'Tampa International', artcc: 'ZMA', facility: 'D12 Tampa ATCT', meta: 'Class B · Runways 1L/19R, 1R/19L, 10/28', ready: true },
  ],
  get: id => AIRPORTS.list.find(a => a.id === id),
};
