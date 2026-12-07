# TOWER//SIM — VATSIM-style Tower Controller Simulator

**Play it:** https://cameronginder6509-art.github.io/tpa-tower-sim/

A browser game for working tower positions the way you would on the VATSIM network, styled after the **CRC** client and played like **vice**. You sign on to a tower position, then clear IFR arrivals to land, release departures, sequence VFR traffic and coordinate with Ground. You can do all of it by keyboard or by voice.

The sim is built to hold **many airports**. Each one is a single data file with its runways, taxiways, frequencies, departure procedures, airlines and SOP rules, and the shared engine handles the aircraft, pilots, phraseology, displays, weather and voice.

## Airports

| Airport | Facility | Status |
|---|---|---|
| **KTPA** Tampa International | ZMA · D12 Tampa ATCT · TPA_TWR (LC1 119.500) | ✅ Playable |
| **KMCO** Orlando International | ZJX · F11 Orlando ATCT | 🔜 Coming soon |
| **KMIA** Miami International | ZMA · MIA ATCT | 🔜 Coming soon |

Want to add one? See [docs/ADDING_AN_AIRPORT.md](docs/ADDING_AN_AIRPORT.md).

It runs as static HTML/JS with no build step and no dependencies, so it can be hosted on GitHub Pages as-is.

## Project layout

```
index.html              loading screens + CRC window
css/style.css
js/core.js              math + FAA JO 7110.65 phraseology (numbers, runways, altitudes, frequencies)
js/airports/index.js    airport registry (drives the facility-select screen)
js/airports/ktpa.js     Tampa: runways, taxiways, exits, holds, frequencies, airlines, video maps
js/sim.js               aircraft performance, pilots, radio, spawning, separation rules, scoring
js/commands.js          command entry (vice-style) -> phraseology + readbacks
js/voice.js             push-to-talk speech recognition, spoken-phraseology parser, pilot TTS
js/wx.js                live METAR + radar (WX1-6)
js/stars.js / said.js   STARS TDW scope and SAID (Saab) surface display
js/ui.js                menus, windows, flight plans, audio settings, main loop
```

## Run it

* **Locally:** open `index.html` in Chrome or Edge, or serve the folder with any static server.
* **GitHub Pages:** already deployed from `main` (link above). Any push to `main` updates the live site within a minute or two.

## What's inside

| | |
|---|---|
| **Loading flow** | Title → choose facility → choose position → session setup (flow, traffic, VFR, RWY 10/28, voices) → CRC "connecting" sequence → position relief briefing |
| **STARS TDW** | TDW scope with a DCB (RANGE, PLACE CNTR, RR, MAPS 1–6, BRITE, LDR DIR/LDR, CHAR SIZE, PREF icons, SSA FILTER). It has range rings, a compass rose, the video maps (NORTH_H, SOUTH_H, SAT, FINAL_1, EMERGCY, CLASBC1), full and limited data blocks, history trails, and the SSA, TPA TOWER, FLIGHT PLAN, VFR, LA/CA/MCI and CRDA lists |
| **SAID (Saab)** | Surface display traced from the real SAID layout, with a Saab-style DCB (RANGE, MAP RPOS, UNDO, ROTATE, DEFAULT, DAY/NITE, VECTOR, DB ON/OFF, LDR LNG, CHAR SIZE). It shows runway occupancy and surface plus short-final targets with data blocks |
| **Split view** | Both scopes side by side |
| **CRC windows** | Draggable, resizable Messages, Controllers, Voice Switch (TX lights while you transmit) and Flight Plan Editor windows. Open or close them and reset the layout from the ≡ menu |
| **Comms** | A text log of every transmission, optional pilot text-to-speech, a pending-calls list, a GC coordination panel with APPROVE, and a CRC-style flight plan editor |

## Voice, audio and weather

* **Voice control:** hold push-to-talk (default Left Ctrl; you can rebind it to any key or mouse button 4/5 under 🎧) and speak normal phraseology, e.g. "Southwest twenty-eight fifty-seven, fly heading three four zero, runway one right, cleared for takeoff." It uses the browser's built-in speech recognition, so it needs Chrome or Edge over https (GitHub Pages) or localhost, not file://. Pilots answer "say again" when they can't make out the call.
* **Audio settings:** microphone choice with a level meter, output device for radio clicks, volume, and pilot voices on or off. Pilot text-to-speech always plays on the system default output (a browser limitation).
* **Voice reliability:** listening continues for as long as you hold the key, with a short tail after release so the last word isn't clipped. The mic uses noise suppression and echo cancellation, and up to five recognizer alternatives are checked against corrections for common mishearings ("clear to land", "line up and weight"). If the callsign only matches approximately, or a clearance was heard with low confidence, the command is held for you to confirm (Enter) or cancel (Esc) instead of being sent. Invalid runways and taxi instructions (Ground's job) are rejected.
* **Aircraft speed:** PACE Slow (0.4×), Normal (0.6×, default) or Fast (real time), set on the session screen or with the PACE button. Pilots read back after 1.5–3 s and start the maneuver 1–3 s later.
* **One transmission at a time:** pilots wait for the frequency, including spoken audio and your PTT, to be clear before they talk.
* **Live weather:** the airport's real METAR comes from the Iowa Environmental Mesonet and drives the wind, altimeter, ATIS and AUTO runway flow. WX1–WX6 come from live RainViewer composite radar mapped to STARS precipitation levels (an approximation of NWS VIP levels).
* **Controls:** Alt+click a target for its flight plan, drag data blocks to move them, CM ("contact me") brings an aircraft on final or taxiing over to your frequency, and ⏭ skips time ahead.

## KTPA procedures (ZMA D12 Tampa ATCT SOP, TPA 7110.65E/3)

* **North ops:** land 1L (jets; props may land 1R), depart 1R. **South ops:** land 19L, jets depart 19R (noise abatement, SOP 2-5A).
* **Departure headings and altitudes (Table 3-1):** jets H005 / H205 (19R) / H215 (19L) at 6,000. Props H340/H025 at 3,000 or H310/H060 at 1,600. RWY 28: H270 / H310. RWY 10: H090 / H060.
* **Frequencies:** LC1 119.5, LC2 119.05, GC 121.7, CD 133.6, Final 118.5, P 125.3, L 120.475, D 118.8, B 135.5, G 134.25.
* **LUAW:** traffic advisory for the closest inbound inside 6 NM to the same runway (SOP 3-4A).
* **Go-arounds:** runway heading, maintain 2,000, then coordinate with and transfer to Approach (SOP 3-7).
* **Runway crossings:** GC asks "Cross runway 1R at J with a FedEx 757" and closes the loop with "crossing complete" (SOP 2-3).
* **Bridge transitions** over 10/28 at 2,500 eastbound and 3,500 westbound are shown as P/L-owned traffic.

## Command reference (press **F1** or type `?` in game)

Type a callsign (or a unique suffix), then one or more commands: `SWA2857 H340 CTO`, `890 CTL`, `34X ERD 1R`. You can also type the command first and then click the target.

`CTL` `TG` `OPT` `LA` · `CTO` `LUAW` `HS` · `GA` · `H###` `L###` `R###` `RH` · `A##` `C##` `D##` · `FC` · `ELD` `ERD` `ELB` `ERB` `SI` · `LCT` `RCT` `EXT` `B` `360L` `360R` · `TFC <acid>` `FOL <acid>` · `CONT` `ROG` · `XR` · `SQ####` `ID` · `X` · `P`, `RATE n`

Pilots read back in 7110.65 phraseology, including group-form flight numbers ("Delta Eighty-Eight Ninety") and "niner".

## Scoring

**Points earned:**
* +10 for each arrival handed off to Ground.
* +10 for each departure transferred while established on its heading.
* +5 for each VFR arrival, +2 for each touch-and-go.

**Points lost:**
* Landing without a clearance: −25.
* Runway incursion or loss of runway separation: −50.
* Airborne loss of separation: −50.
* Departing inside 2 minutes behind a heavy or B757 (wake turbulence): −20.
* Smaller deductions for late frequency changes, slow responses, and unanswered crossing requests.

---
For simulation and entertainment only. It is not affiliated with VATSIM, VATUSA, any ARTCC, the FAA, CRC, vice, or Saab.
