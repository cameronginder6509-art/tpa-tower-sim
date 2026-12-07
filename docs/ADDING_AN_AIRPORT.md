# Adding an airport

Each airport lives in one file under `js/airports/`, and the engine (`sim.js`, `commands.js`, `voice.js`, the displays) reads everything airport-specific from it. Use `js/airports/ktpa.js` as the template.

## 1. Gather the source material

- **The facility SOP** from the ARTCC's website: runway configurations, departure headings and altitudes, frequencies, LUAW rules, go-around altitude, and runway-crossing rules.
- **A SAID/ASDE or airport-diagram screenshot**, which you trace for the geometry.
- **Field elevation and magnetic variation**, plus the airport reference point (latitude/longitude).
- **The airlines and fleets** that serve the airport, and their usual destinations.

## 2. Create `js/airports/<icao>.js`

Copy `ktpa.js` and replace each section. Before you start, know these two conventions:

- **Geometry is in feet**, with +x east and +y north.
- **`D.P(px, py)` converts screenshot pixels to feet**, so you can trace runways and taxiways straight from a SAID picture. Set `D.PXFT` to the picture's feet per pixel: measure a runway of known length and divide.

| Section | What to set |
|---|---|
| `D.ELEV`, `D.MAGVAR`, `D.ARP` | Field elevation, magnetic variation, and reference point |
| Runways | `[id, opposite, x1, y1, x2, y2, strip]`, traced from threshold to threshold |
| `D.INTERSECT` | Where runways cross, for occupancy checks |
| `NODES_PX` / `D.EDGES` | Taxiway network. Mark each edge that crosses a runway with that runway's strip id, so Ground requests a crossing |
| `D.DEP_HOLDS`, `D.HOLD_NAME` | Departure hold-short points per runway, and the taxiway names pilots say |
| `EXIT_DEF` | Runway exits, as a node on the parallel taxiway plus its name |
| `D.GATES` | Terminal, cargo and FBO parking spots |
| `D.FREQ`, `D.SECTOR_NAME` | Tower, ground, clearance, and approach/departure sectors |
| `D.AIRLINES`, `D.DEST_BRG`, `D.depRoute`, `D.ARR_ROUTE` | Traffic mix and routes |
| `D.VFR_PTS` | Local VFR reporting points |
| `D.COAST`, `D.SATS`, `D.NAVAIDS` | Video map lines, satellite airports and navaids |

**Rules that live in `sim.js` today** are Tampa-specific: the runway flows in `SIM.ops`, the departure heading table in `SIM.depAssign`, and the pattern sides in `D.PAT_SIDE`. When you add the second airport, move these into the airport file as `D.OPS`, `D.depAssign` and `D.PAT_SIDE`, and have `sim.js` read them from `D`.

## 3. Register it

Two places need the new airport:

1. **`js/airports/index.js`:** add or update its entry with `ready: true`.
2. **`index.html`:** add `<script src="js/airports/<icao>.js"></script>`.

Only one airport's data should be active at a time. When the second airport goes in, wrap each file's contents in `AIRPORTS.load.<ICAO> = () => { ... }`, and have the session start call the loader for the airport the player picked.

## 4. Test

- **Headless:** run the headless soak test (an auto-controller for 45 simulated minutes) and check two things. The run must finish with no errors, and arrivals must stay spaced at least the CWT minimum.
- **In the browser:** check that every departure reaches a hold-short point, every arrival finds an exit, and both scopes draw the airport correctly.

## 5. Ship it

Push to `main`. GitHub Pages redeploys within a minute or two.
