---
name: building-lots
description: >
  Fits Get Money block buildings to their lots without shrinking doors below
  human scale. Use when a block looks empty, a doorway is tiny, or when editing
  fitBuildingToLot, shrinkBuilding, fitBuildingSpan, or catalog building choice.
---

# Building lots

Buildings live in `assets/city.js`. Read [AGENTS.md](../../../AGENTS.md) first. Block truth is [Get Money Map.md](../../../Get%20Money%20Map.md). Park is B5, grid `(1,4)`. That cell stays a park: paving, trees, benches, playground. No lot building.

## Door wins over fill

`instance(id, 1, "building")` scales so the door is `2.9` and stores that on `userData.door`.

`fitBuildingToLot(id, maxW, maxD)` must keep that door. `shrinkBuilding` may scale down only while the door stays at least `2.2`. Its current `minFactor` (`1.35 / door`) can leave a door near `1.35`. That is too short. Treat door `< 2.2` as failure.

If the door-scaled mesh is still a needle (min footprint under about 60% of the lot) or it cannot fit at door ≥ `2.2`, **pick another catalog id**. Do not call `fitBuildingSpan` to force the pad. Span fill is what drops doors to `0.67`.

`fitBuildingSpan` is for parking structures only (`isParkingGarage`: open-deck, parking-garage, multi-storey car park), where decks stay car-scale.

`cellLimit` sizes the pad from the zone. Pass that width and depth into `fitBuildingToLot`. Anchor with `parcelAnchor`. Do not place the mesh at raw block-center world coordinates.

## Good

```js
var built = fitBuildingToLot(id, limit.w, limit.d);
if (!built || (built.userData.door || 0) < 2.2) {
  built = fitBuildingToLot(widerId, limit.w, limit.d);
}
```

Prefer a wide shophouse, walk-up, or mixed-use filler that keeps the door. Tint a near-black facade so the lot still reads as a building at night.

## Bad

```js
var built = instance(id, 1, "building");
if (Math.min(fp.w, fp.d) < lot * 0.62) built = fitBuildingSpan(id, maxW, maxD, 0.92);
built.scale.multiplyScalar(0.4);
```

The span fallback and the extra multiply both squash the door. `userData.door` on a fresh `"building"` instance is `2.9` even after a later squash unless you multiply it too, so a stored `2.9` is not proof. Re-measure with `doorHeight` after the final scale, or keep `userData.door` in sync on every factor.

## Check

- Every non-park block `0..5` has at least one street-readable building.
- After placement, every block building has door ≥ `2.2`.
- The footprint still reads as filling the lot (about 60% of the pad on the short axis) without a needle silhouette.
- Park `(1,4)` has no lot building.
- Bump `city.js?v=` and follow `preview-verify`.
