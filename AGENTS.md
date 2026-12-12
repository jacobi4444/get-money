# Get Money — read this before editing

This file is the map. Read it, then [[Get Money Issues]], then the one skill that matches the task, then the function you will call. Do not start a city or movement edit from `QA-FIX-NOW.md`. That file is an open ticket. It does not override this handbook, and it is not permission to change movement and buildings in the same pass.

Fix the backlog at the bottom in order. Stop after one item.

## Issues

The vault note is [[Get Money Issues]] (`Get Money Issues.md`). It is how later agents get faster. A lesson that stays in chat is lost.

Every task starts by reading that list.

- If an open bullet already has **Next run**, this run does that step when it is the system you are allowed to touch. That plan was written so this run would skip the dead ends.
- Look over the whole open list and pick the highest-leverage issue you can advance in one system. Write or refresh **Next run** on it: the single cheapest step, the file, and the function to call.
- While you work, append every issue you hit: a wrong file, a function that did not do what you assumed, a failed check, a repeated mistake, a missing constant. Use the bullet shape in the note. Update the old bullet when it is the same issue.
- Before you finish, move a bullet to **Done** only after its next-run step was verified. If you found the efficient step and could not finish it, leave it under **Open** with **Next run** filled in for the following agent.

## File ownership

| File | Owns |
| --- | --- |
| [game.html](game.html) | Prompts, path graphs, hops, entity positions in **grid** units |
| [assets/city.js](assets/city.js) | Meshes, scale, ground seating, sidewalk slabs. `addStatic` takes **grid** coords |
| [assets/city-models.js](assets/city-models.js) | GLB catalog. Do not hand-edit |
| [Get Money Map.md](Get%20Money%20Map.md) | Which block is which. Park is B5, grid `(1,4)` |
| [Get Money Issues.md](Get%20Money%20Issues.md) | Agent issue list. Read at the start of every task. Append during the task |

Personal skills already on this machine, do not copy them into the repo: `threejs-gltf-loading`, `threejs-character-walk`.

## Two spaces

Do not mix them.

**Grid** (`game.html`). Blocks `0..5`. Roads sit on integers. Sidewalk offset is `SW = 0.182`. A person at `{x, y}` is in grid units.

**World** (`assets/city.js`). `STEP = 18` meters. World XZ is grid times `STEP`. Sidewalk top is `WALK_TOP = 0.11`. Road top is `ROAD_TOP = 0.045`. `addStatic(id, gx, gy, target, mode, rot, lift)` multiplies `gx` and `gy` by `STEP`.

Feet and wheels move by sliding in a straight line between graph nodes (`hop`, `tickSlide`). Facing for travel is `Math.atan2(dy, dx)` in grid space.

## Navigation

Only in `game.html`. Do not add a second pathfinder, navmesh, or waypoint list.

On foot, use `bfsWalk`, `sidewalkAlong`, `standInFront`, `sidewalkBeside`, `pathToDoorMeet`. The goal stands on a sidewalk node. `bfs` is `bfsRoad`. Do not send a person through `bfs` or `bfsRoad`.

In a vehicle, use `bfsRoad`, `parkedAlong`, `parkSpot`, `ensureParked`. `keepFace` is only for sliding into a curb without spinning the nose.

Known strangeness, fixed later from the backlog, not by inventing a new graph:

- `buildSidewalkGraph` links all four corner pads at each junction, so a turn walks the whole crosswalk ring.
- `bfsWalk` snaps the start and the goal to the nearest sidewalk node, which yanks a character sideways before the walk.
- Some on-foot spawns are still integer road cells. Dealers already use `sidewalkAlong`.

Skill: [.cursor/skills/sidewalk-navigation/SKILL.md](.cursor/skills/sidewalk-navigation/SKILL.md)

## Props and buildings

Only in `assets/city.js`. Scale with `instance(id, target, mode)`. Place with `addStatic`.

| Mode | Target means | Use |
| --- | --- | --- |
| `"height"` | Bounding-box height in meters | People via `personHeight` (`PEOPLE_SCALE = 0.42`). Bins via `binSize` (`BIN_HEIGHT = 0.62`) |
| `"span"` | Longer of width and depth | Vehicles via `vehicleSize` (`VEHICLE_SPAN = 0.72`). Street furniture |
| `"building"` | Door height `2.9` | Block buildings through `fitBuildingToLot` |

`instance` plants `box.min.y` at local 0. `addStatic` calls `groundHeightAt` only when `mode === "height"`, and that mode ignores a custom lift. `"span"` defaults to lift `0`, which puts the mesh through the sidewalk slab. Ordinary props sit on `groundHeightAt(gx, gy)`: `WALK_TOP` on sidewalk and lots, `ROAD_TOP` on asphalt. A negative lift is only for a pit whose rim must meet the sidewalk (the subway entrance).

A building that cannot keep door height at least `2.2` and still fill the lot is the wrong catalog id. Do not span-squash it. `shrinkBuilding` can already drop a door to about `1.35`; that is not success. Park block `(1,4)` stays a park.

Street props stay off the walk centerline the graph uses (`±SW` and the mid-block links). Outer curb only.

Characters: one mixer per clone. Use `cloneSkinned`, `setupLocomotion`, `setLocomotion`. Idle when stopped, walk while sliding.

Skills: [.cursor/skills/prop-grounding/SKILL.md](.cursor/skills/prop-grounding/SKILL.md), [.cursor/skills/building-lots/SKILL.md](.cursor/skills/building-lots/SKILL.md)

## Before you say it is done

After any `assets/city.js` edit, bump the `city.js?v=` query in `game.html` (the tag at the time of this handbook is `curb-step1`). Then follow [.cursor/skills/preview-verify/SKILL.md](.cursor/skills/preview-verify/SKILL.md).

Append every issue from this pass to [[Get Money Issues]]. Refresh **Next run** on anything still open.

## Skill index

| Skill | Open it when |
| --- | --- |
| `sidewalk-navigation` | Paths, stuck walks, dealers, cops, cars, facing, hops |
| `prop-grounding` | GLB size, weird spots, clipping into the ground or sidewalk, subway pit |
| `building-lots` | Empty blocks, door height, lot fill |
| `preview-verify` | Any city or movement change, before claiming it is done. Includes updating [[Get Money Issues]] |
| `threejs-gltf-loading` | A model is invisible, tiny, or clones share one skeleton |
| `threejs-character-walk` | Idle, walk, T-pose, Mixamo clips |

## Backlog

One item per change. Do not combine them.

1. Seat ordinary `"span"` props on `groundHeightAt` instead of world `y = 0`. Sink only pits.
2. Stop `fitBuildingToLot` from replacing a door-scaled building with a span fill that drops the door under `2.2`. Swap the catalog id instead.
3. Move clutter off the sidewalk centerline (bollards, benches, hatches, bins) to the outer curb.
4. Put every on-foot spawn and meet point on a sidewalk node. Leave vehicles on the road and curb.
5. Shorten junction walks so a turn takes one crosswalk, not the whole four-pad ring, without adding links across the asphalt.
