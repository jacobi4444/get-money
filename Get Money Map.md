The play space is a **6x6 grid of city blocks**, shown as a low-poly city. The camera follows the player from a close, over-the-shoulder third-person view, staying behind the player and looking forward. People and cars face the direction they are going. On-foot people play Idle when stopped and Walk while they slide. The city sits on a square concrete base with raised sides, and the background is a starry night sky. Roads run along the lines between the blocks. Each block holds buildings, and the same building model is used only once or twice. Buildings keep matching proportions, sized from their doors so the player stays shorter than every doorway, and a building that does not fit its block is left out. The player appears as a tropical-shirt tourist in sunglasses. The arms dealer is a sharp suit pit-boss type. People are drawn at 0.42× their earlier height with feet planted on the ground. Roads follow City4CFD-style surface imprint: non-overlapping lots, asphalt carriageways, sidewalks between junctions, curbs, dashed center lines, and crosswalks. Parcels use street-fronting setbacks by zone (commercial build-to line, residential yards, industrial paved lots). The blocks are grouped into commercial, residential, and industrial zones, so like buildings generally sit in the same zone. Most of the taller buildings sit toward the back of the map, so they block less of the blocks behind them. One block is a park with a fountain, trees, benches, and playground pieces. The streets have lamps, trees, parked vehicles, and street props. People and vehicles on the roads slide along the roads instead of popping from corner to corner. Player and NPC slides take ten times longer than the earlier pace. The models come from Polyfork.

A small pin sits above the player, the cops, the parked cars, the dealers, Jerry, the cartel, the citizens, and the hostiles, so each one stays easy to tell apart. Hovering a model still shows its name.

## Who is on the map

Circles are people on foot. Squares are people in a vehicle.

- The player is a **ski mask**, a black circle a little larger than the old white dot, with two white eye slits. In the city, the player appears as a masked criminal. It moves along the route chosen from a [[Get Money Prompts|randomized prompt]]. The player watches it go. They do not drag or steer it in real time. When the player is in the car, the white square sits underneath the ski mask.
- Cops are **red and blue flashing rectangles** on the streets. Getting caught by them is **BUSTED**. A busted run is not added to the offshore account. See [[Get Money Game Systems]].
- Each cop has a vision cone. It is light grey and mostly transparent. Buildings block it. A civilian walking in front of the cop blocks it too. Cops do not always know where the player is. While the player is [[Get Money Game Systems|Wanted]], a cop with the player inside that cone tells the other cops where the player is. Cops who cannot see the player drive toward the spot where Wanted started.
- The car is a **white square**, someone in that vehicle. Driving it out requires the [[Get Money Items|car key]]. Once the player is in it, that square is drawn under the ski mask, the car inventory opens, and **Drive out in the car** unlocks on [[Get Money Prompts|Extract]].
- Non-hostile NPCs are **green circles**. They meander around the city. They do not attack.
- Hostile civilians are **orange**. An orange circle is on foot. An orange square is in a vehicle.
- The **East Dealer** is a stationary purple circle, on foot. The **West Dealer** is a stationary purple square, in a vehicle. Open them from the purple weed-leaf button beside **Extract**. See [[Get Money Prompts]].
- The **Arms Dealer** is a stationary gold circle. The button beside the weed leaf is the same size and shows a small AK-47. That dealer sells the [[Get Money Items|pistol, AK-47, armor vest, and bandages]].
- **Jerry** is a stationary yellow circle. The house button next to the dealer button walks you to him when you do not own an apartment. He sells the apartment for **$1500**. Inside, the street is hidden and the prompts are the stash and the plants. See [[Get Money Prompts|Apartment]].
- Each cop has **50** health. When one dies, another spawns on the opposite side of the map from the player.
- The **cartel** is a red square on the roads. It moves to a new random spot every 3 minutes. **Sell to cartel** walks you to wherever that square is. If a jump's **Run** fails, that icon becomes a red circle and follows you. See [[Get Money Prompts|Sell drugs]].

## Block chart (A1–F6)

Columns **A–F** run left to right. Rows **1–6** run top to bottom. That matches the top-down city view: **A1** is the top-left block, **F6** is the bottom-right.

![[assets/vault/city-blocks-A1-F6.png]]

### Grid

|   | A | B | C | D | E | F |
| --- | --- | --- | --- | --- | --- | --- |
| **1** | Glass office tower (commercial) | Petrol station (commercial) | Supermarket (commercial) | Mixed-use infill (commercial) | Light industrial shed | Light industrial shed |
| **2** | Mixed-use corner (commercial) | Glass office tower (commercial) | Petrol station (commercial) | Supermarket (commercial) | Open-deck car park (industrial) | Open-deck car park (industrial) |
| **3** | Covered market hall (commercial) | Mixed-use corner (commercial) | Office block (commercial) | Classical bank (commercial) | Shop row (commercial) | Mixed-use infill (commercial) |
| **4** | Mid-rise apartments (residential) | Apartment tower (residential) | Farmhouse (residential) | Auto repair / car dealership (commercial) | House terrace (residential) | Small detached house (residential) |
| **5** | Small detached house (residential) | **Neighborhood park** | Low apartment block (residential) | Mid-rise apartments (residential) | Apartment tower (residential) | Farmhouse (residential) |
| **6** | Low apartment block (residential) | School block (residential) | House terrace (residential) | Larger detached house (residential) | Larger detached house (residential) | Mid-rise apartments (residential) |

### Zones

- **Commercial:** rows **1–3**, columns **A–D**, plus the rest of row **3**, plus **D4** (car dealership).
- **Industrial:** **E1**, **F1**, **E2**, **F2**.
- **Residential:** rows **4–6**, except the park and **D4**.
- **Park:** **B5** — plaza paving, trees, benches, playground people. No building lot.

### Fixed landmarks (by nearest block)

These sit on roads or curb parking next to the block, not inside the building mesh.

| Landmark | Block |
| --- | --- |
| East Dealer | **C2** |
| West Dealer | **E2** |
| Jerry | **F2** |
| Arms Dealer | **A5** |
| Buyable car | **E3** |
| Convenience stores (rob prompt) | **C1**, **D2** |
| Car dealership (buy vehicle keys) | **D4** |
| Other parked cars (start) | **C6**, **F2**, **B5** |
| Cartel (start; moves every 3 minutes) | near **E2** |

Cops, citizens, and hostiles meander, so their pins are not fixed to one cell.

## Related

- [[Get Money Game Summary]]
- [[Get Money Game Systems]]
- [[Get Money Items]]
- [[Get Money Prompts]]
- [[Get Money Start Screen]]
