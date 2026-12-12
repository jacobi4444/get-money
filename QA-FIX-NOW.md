# QA FAIL — Fix now (from QA agent)

Read this entire file and **start fixing immediately**. Do not claim done until every Acceptance Check below passes in a hard-refreshed browser on the live preview.

## Original prompt (critical requirements)

> add buildings to the missing blocks. Make sure they are the right scale. then make it so the pathways followed for the player character, follow the sidewalks, not the center of the roads. ensure the sidewalks all have clear walkable paths so your player doesn't get stuck

Plus follow-up: **“a bunch of blocks are still empty.”**

### Critical aspects (must all pass)

| # | Requirement | QA verdict | Evidence |
|---|-------------|------------|----------|
| 1 | Every **non-park** block has a clearly visible building (not a bare pad) | **PARTIAL FAIL** | Live census: 35 buildings; park `(1,4)` correctly empty. User still saw empty lots — dark/span-squashed fills read as vacant; denser/brighter street-facing mass needed. |
| 2 | Buildings at **right scale** (door ~human, player shorter than doorways) | **FAIL** | Live `userData.door`: 11/35 buildings have door **&lt; 1.6** (worst **0.67** at block `0,0`). Cause: `fitBuildingToLot` span fallback + `capBuildingHeight` uniform door shrink. |
| 3 | Player paths follow **sidewalks**, not road centers | **PASS (code)** | `bfsWalk` + SW graph; dig log shows “Taking the sidewalks.” Sample path has **0** integer road-center steps. Graph **144/144** connected. |
| 4 | Sidewalks have **clear, connected** walkable paths (no stuck) | **PARTIAL FAIL** | Graph is connected (no pathfinding dead-ends). Sidewalk strip is **cluttered** with trees/benches/bollards/hydrant/hatch props on the walk band — not “clear.” Dealers/NPCs still sit on **road-center integers**; player only reaches nearest sidewalk (~0.26 away). |

### Process / delivery FAIL

- `game.html` still loads `assets/city.js?v=view1` while you claimed `fill8`. Bump the cache query **every** city.js change or hard-refresh will lie.
- You reported fill fixed after the user said blocks were still empty — do not close the loop without a **per-block census** + screenshot proof.

---

## Required fixes (do in this order)

### A. Right scale (hard blocker)

1. Stop treating span-fit as success if door drops below **~2.2** (prefer **≥ 2.5**, target **~2.9**).
2. Change `fitBuildingToLot` / fill / skinny-replace so lot fill **never** wins over door scale. If a model cannot fill the pad **and** keep door ≥ floor, **pick another catalog building**, do not squash the door.
3. `capBuildingHeight` must not destroy door scale (height-only squash already helps; verify door stays ≥ floor after cap).
4. After place, assert every block building: `door >= 2.2` and footprint still reads as filling the lot (≥ ~60% of `LOT_W` on min axis).

### B. No empty-looking blocks

1. Keep park at `(1,4)` as park only.
2. For every other block `0..5`, ensure ≥1 **street-readable** building (not a dark needle, not a pad-only look).
3. Prefer wide shophouse / walk-up / mixed-use fillers that keep door scale.
4. Tint/lift facades that disappear at night (near-black still reads empty).
5. Prove with runtime census: `counts[x+','+y] >= 1` for all non-park cells.

### C. Sidewalks clear + goals on sidewalks

1. Keep player on `bfsWalk` / sidewalk graph (already good).
2. Move **player-facing goals** onto sidewalk nodes: dealers, jerry, civs, hostiles, parked-car approach points — not integer road centers. At minimum snap spawn coords with the same `SW` offset used by the graph.
3. Thin sidewalk props: keep walk-center lane (`±SW` corridors / mid-block links) free of trees, benches, bollards, hatches, hydrants. Props on outer curb only.
4. Do not put blocking props on mid-block sidewalk edges the BFS uses.

### D. Verify before you say done

Hard-refresh `http://127.0.0.1:8794/game.html` (or current preview) after bumping `city.js?v=...`.

Acceptance checks:

1. [ ] Non-park block census: **0 empty**
2. [ ] All block buildings: **door ≥ 2.2** (spot-check worst doors)
3. [ ] Dig / dealer walk: status “Taking the sidewalks.”; path never through `(n,n)` road centers
4. [ ] Walk to East Dealer / Jerry: player ends on sidewalk beside them, not stranded mid-asphalt while NPC stands in road center
5. [ ] Sidewalk mid-lane visually clear enough that a walk does not look like clipping through furniture every block
6. [ ] `game.html` script tag cache-bust updated

---

## Files to touch

- `assets/city.js` — scale/fill/props
- `game.html` — entity sidewalk coords + `city.js?v=` bump
- `Get Money Map.md` — only if scale/sidewalk rules need a one-line truth update

Start with **A + B**, then **C**, then run **D**. Reply with the census numbers and the new `?v=` tag when done.

---

## E. Subway entrance — sink into sidewalk (NEW, do now)

**Bug:** `subway-entrance-9ccc8b` is sitting **on top of** the sidewalk like a prop box. The brown concrete stairwell shell is fully above ground. A real subway entrance has that pit **in** the pavement; only green railings + arch should stick up.

**Current call** (`assets/city.js` ~1219):

```js
addStatic("subway-entrance-9ccc8b", 2.22, 2.78, 2.2, "span", Math.PI / 2);
```

`instance()` seats `box.min.y` at local 0, and `addStatic` uses `lift || 0`, so the whole model rests on the ground plane. That is wrong for this asset.

### Fix requirements

1. **Sink on Y** — pass a **negative `lift`** (7th arg to `addStatic`) so the brown foundation / stair pit goes **below** the sidewalk plane (`y ≈ 0`). Keep green railings + Metro arch above grade.
2. **Flush rim** — after place, the top rim of the entrance opening (where stairs start down) must be **flush with the sidewalk surface**, not floating with a visible gap under the brown wedge.
3. **Opening in pavement** — burying alone is not enough if a solid sidewalk slab still covers the stairs. Cut or cover a hole in the sidewalk under the entrance footprint (dark recess / missing sidewalk patch / thin black hole mesh slightly below walk height) so the stairs read as going underground.
4. **Keep on the sidewalk band** — stay curb-side; do not shove the whole entrance into the asphalt carriageway. Nudge `gx/gy` if needed so the arch faces the walk and the pit sits in the walk strip.
5. **Scale** — keep human-readable size (~current span ~2.2 is fine); do not scale it up to “fill” a lot like a building.
6. **Bump** `city.js?v=` in `game.html` after the change.

### How to find the right lift

After `addStatic` / place:

- Measure world bbox of the placed entrance.
- Find the Y of the **entrance deck / rim** (top of brown pit / walk-in plane), not `box.min.y`.
- Set `lift = -rimY` (plus tiny epsilon) so that rim sits at sidewalk height (~0.05–0.1 if sidewalks are slightly raised).
- Iterate until screenshot matches: brown shell mostly hidden, railings above, stairs visible into a hole.

### Acceptance

- [ ] Brown stairwell shell is **not** sitting as a big box on the sidewalk
- [ ] Only railings + arch read above grade
- [ ] Stairs visibly descend into a pavement opening (not a solid lid)
- [ ] Hard-refresh confirms with bumped `?v=`
