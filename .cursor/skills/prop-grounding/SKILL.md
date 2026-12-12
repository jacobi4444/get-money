---
name: prop-grounding
description: >
  Places and scales Get Money street props so they sit on the sidewalk or road
  and match people and cars. Use when a GLB is too big or small, sits in a weird
  spot, clips into the ground, or when editing addStatic, instance, groundHeightAt,
  or the subway entrance.
---

# Prop grounding

Placement lives in `assets/city.js`. Read [AGENTS.md](../../../AGENTS.md) first. `addStatic` takes **grid** coordinates and multiplies by `STEP` (18). Do not pass world meters as `gx` / `gy`. Do not add a second placer.

## Seat and scale

`instance(id, target, mode)` centers XZ and plants `box.min.y` at local 0, then scales.

| Mode | `target` | Who |
| --- | --- | --- |
| `"height"` | Height in meters | People: `personHeight(fullSize)` (`PEOPLE_SCALE` 0.42). Bins: `binSize(heightMeters)` (`BIN_HEIGHT` 0.62) |
| `"span"` | Longer horizontal side | Vehicles: `vehicleSize(spanMeters)` (`VEHICLE_SPAN` 0.72). Benches, shelters, farm bits |
| `"building"` | Door becomes 2.9 | Block buildings only. Use the `building-lots` skill |

`groundHeightAt(gx, gy)` returns `WALK_TOP` (0.11) on sidewalk and lots, `ROAD_TOP` (0.045) on asphalt.

`addStatic` calls `groundHeightAt` only for `"height"`, and that branch **ignores** a custom lift. `"span"` with lift omitted uses world `y = 0`, so the mesh sticks through the sidewalk slab (top 0.11) and the road deck.

Ordinary props, including `"span"`, use `groundHeightAt`. A negative lift is only for a pit whose rim must meet the walk. Do not bury a bench, bin, tree, or vehicle.

Street props stay off the walk centerline (`±SW` from `game.html`, and the mid-block links `bfsWalk` uses). Outer curb only. Moving that clutter is its own backlog item. Do not mix it into a grounding change.

## Good

```js
addStatic("slatted-park-bench-24b90b", gx, gy, 1.4, "span", Math.PI / 2, groundHeightAt(gx, gy));
addStatic("street-litter-bin-005526", gx, gy, binSize(0.85), "height", 0.2);
addStatic("delivery-van-84f155", gx, gy, vehicleSize(3.6), "span", 0, groundHeightAt(gx, gy));
```

## Bad

```js
addStatic("bus-stop-shelter-3355c2", 2.5, 3.18, 2.0, "span", 0);
addStatic("schoolkid-da94c1", gx, gy, 1.7, "height", -0.4);
item.scale.setScalar(0.15);
```

The shelter is left at lift 0 and clips the slab. The height-mode lift is discarded, and a negative lift on a person buries the feet. A raw `scale.setScalar` skips `instance`.

## Subway pit

`subway-entrance-9ccc8b` is the exception. The brown stair shell goes below the sidewalk. Railings and the arch stay above. The rim of the opening sits on the walk (about `WALK_TOP`), not on `box.min.y`.

```js
addStatic("subway-entrance-9ccc8b", gx, gy, 2.2, "span", Math.PI / 2, -rimY);
```

Set `rimY` from the placed mesh: world Y of the entrance deck, then `lift = -rimY` plus a small epsilon so the rim meets the sidewalk. A solid slab still covering the stairs needs a hole (missing patch or a thin dark recess just under walk height) the size of the pit. Keep it on the sidewalk band. Do not scale it up to fill a lot.

## Check

- Feet and prop bottoms meet `groundHeightAt` for that cell. No gap, no buried base, except the subway shell.
- A person is shorter than a doorway. A bin is shorter than a person. A car is not kit-meter huge (`vehicleSize`).
- The prop is not standing in the middle of a `bfsWalk` link.
- Bump `city.js?v=` and follow `preview-verify`.
