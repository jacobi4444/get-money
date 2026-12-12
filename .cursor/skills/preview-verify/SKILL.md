---
name: preview-verify
description: >
  Checks a Get Money city or movement change in the browser before calling it
  done, and updates the Get Money Issues vault note. Use after editing game.html
  or assets/city.js, when bumping the city.js cache query, or when a census,
  sidewalk path, door height, or ground clip needs proof.
---

# Preview verify

Run this before saying a city or movement change is done. Read [AGENTS.md](../../../AGENTS.md) for which system you were allowed to touch. One system per change. Do not start the next backlog item in the same pass.

## Cache

`game.html` loads `assets/city.js?v=...`. Any edit to `assets/city.js` gets a new `v` value. A stale query makes a hard refresh lie. Record the new tag in the reply.

## In the browser

Open the live preview (`game.html` on the local server, currently port 8794 when that server is the one running). Hard-refresh after the query bump.

Exercise the path you changed:

- Foot trip (dig, dealer, Jerry): status text is "Taking the sidewalks." The path has no integer road-center steps such as `(2,2)`.
- The walker ends on the sidewalk beside the NPC, not in the asphalt.
- A vehicle parks on the curb with `keepFace` and does not spin the nose on the way in.

Look at the meshes you changed:

- Feet and ordinary prop bottoms meet the sidewalk or road top. A bench, bus, or bin is not buried and not floating.
- The subway pit, if that was the change: brown shell below grade, railings and arch above, stairs into a hole in the slab.
- Buildings: non-park blocks are not bare pads. Doors are taller than the player (door ≥ `2.2`). Park grid `(1,4)` is still a park.

## Census when buildings changed

From the running page, count placed block buildings. Every cell `0..5` except `(1,4)` has at least one. Spot-check the shortest door, not the average.

## Issues note

Open `Get Money Issues.md` before you stop.

- Append every issue this pass actually hit. One bullet. Include file, function, what you tried, and **Next run** (the single cheapest step for the following agent).
- If you carried out a **Next run** that was already on the list, move that bullet to **Done** only after the browser check passed.
- If the efficient step is now clear and this pass did not finish it, leave the bullet under **Open** with **Next run** filled in.

## Reply

Include the new `?v=` tag, the checks you actually ran, and which issue bullets you added or updated. If a check failed, say which one. Do not report the backlog item done on code inspection alone.

Character clips and skeleton clones are not this skill. Use `threejs-character-walk` and `threejs-gltf-loading`.
