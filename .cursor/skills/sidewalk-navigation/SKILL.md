---
name: sidewalk-navigation
description: >
  Routes people and vehicles on the Get Money grid. Use when editing player or NPC
  movement, hops, bfsWalk, bfsRoad, sidewalk stands, dealers, cops, cars, facing,
  or a character that walks through the road or gets stuck.
---

# Sidewalk navigation

Movement lives in `game.html`. Positions are grid units, not meters. Read [AGENTS.md](../../../AGENTS.md) first. Change this system only. Do not add a pathfinder, navmesh, or waypoint list.

## Which graph

| Who | Call | Stands on |
| --- | --- | --- |
| On foot (player, dealers, Jerry, citizens, hostiles on foot) | `bfsWalk` | A sidewalk node |
| In a vehicle (cops, cartel, West Dealer van, player driving) | `bfsRoad` | Integer road cell, then curb via `parkedAlong` / `parkSpot` |

`bfs` is `bfsRoad`. Sending a person through `bfs` walks the center of the road.

Sidewalk offset is `SW = 0.182`. Roads are the integers `0..BLOCKS`.

Place and meet on foot with the helpers that already exist:

- `sidewalkAlong(ax, ay, facing)` — mid-block curb line on the sidewalk
- `standInFront(spot, dist)` — conversation spot along facing
- `sidewalkBeside(spot)` — sidewalk next to a parked vehicle
- `pathToDoorMeet(sx, sy, meet)` — walk to a door meet, one corner per junction
- `ensureParked(entity)` — pull a stopped vehicle into `parkSpot`

`keepFace` on `hop` is only for a sideways slide into a curb. Travel facing is `Math.atan2(dy, dx)` inside `hop`. Do not set a second yaw formula.

## Good

```js
var stand = sidewalkAlong(2, 2, Math.PI / 2);
var meet = standInFront(stand);
var path = bfsWalk(player.x, player.y, meet.x, meet.y);
```

```js
var curb = parkedAlong(5, 1, 0);
hop(van, curb.x, curb.y, curb.facing, true);
```

## Bad

```js
var path = bfs(player.x, player.y, dealer.x, dealer.y);
dealer.x = 2;
dealer.y = 2;
```

That path uses the road graph, and the stand is an integer road center.

## Do not "fix" by replacing the graph

These are backlog items. Edit the existing functions when that item is the task. Leave them alone otherwise.

- `buildSidewalkGraph` links all four corner pads (`nw–ne–se–sw`). A turn walks the ring. A later task shortens that to one crosswalk and must not add a link across the asphalt.
- `bfsWalk` snaps start and goal with `nearestSidewalk`. A short sideways hop before the real walk is that snap.
- On-foot spawns still on integer cells belong on a sidewalk node. Vehicles stay on the road and the curb.

## Check

- A foot trip logs "Taking the sidewalks." and the path has no integer road-center steps.
- The character ends on the sidewalk beside the NPC, not in the asphalt while the NPC stands in the lane.
- A parked vehicle nose stays put during the curb slide (`keepFace`).
- Two NPCs still move on their own paths. This skill does not retarget skeletons. For clips, use `threejs-character-walk`.
