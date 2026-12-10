Rules for a run. The city they happen in is the [[Get Money Map]]. The pitch is in [[Get Money Game Summary]].

The point of the game is to make the best decisions you can, make as much money as possible, and be lucky enough not to get caught.

## Play loop

1. A round starts on the 6x6 city. You are the white circle, on foot. Cops are the red and blue flashing rectangles on the streets. The car is a white square, someone in that vehicle. Non-hostile NPCs are green circles, and they meander around the city. Hostile civilians are orange: a circle on foot, or a square in a vehicle.
2. You do not steer the circle. It takes the most efficient route to wherever the choice sends it. [[Get Money Prompts|Action prompts]] offer the moves you can take. Meth or heroin makes that route sporadic, so you are less likely to arrive at the right place. Weed does not do this.
3. Each prompt shows its chances to **work**, **backfire**, or **gain and lose nothing**. Nothing means the move does not work, or it does not profit anything. No money is gained and no money is lost.
4. You pick the prompt. The circle tries it, and you watch.
5. A prompt that works can bring in [[#Round money|round money]]. A backfire goes against you. A nothing result leaves your money where it was.
6. [[Get Money Items|Items]] can change the choice. Smoking a baggie of weed makes dumb prompts more likely to appear, and raises the chance those maneuvers work. Once you have **$350**, a prompt asks if you want to go buy a car. Yes sends you to a civilian. There you choose **Buy** or **Nevermind**.
7. You win the round by extracting. A small circular **Extract** button sits on the right, below the prompt options, with a running-man symbol. Clicking it switches the prompts to [[Get Money Prompts|escape options]]. Some of those options stay locked until you have what they require. A successful escape keeps the round's money.
8. You lose the round, and the money from it, if the cops **BUST** you, or if you are killed. A lost round is not added to the [[#Offshore account|offshore account]], and that lost money does not update the [[#Best-round leaderboard|best-round leaderboard]].

What a backfire does, besides going against you, is not decided yet.

## Winning the round

The **Extract** button is how you choose to leave. It is a small circle on the right side of the screen, under the action prompts, marked with a running man.

Beside it is a purple circle of the same size, marked with a weed leaf. Clicking it opens the [[Get Money Prompts|East Dealer and West Dealer]]. If drugs are in the player inventory or the vehicle inventory, **Sell drugs** is always available.

Clicking it does not leave by itself. The prompts change to escape options:

- **Fly out in a helicopter** can be selected only if you have access to a helicopter.
- **Take the train** can be selected only if you have the [[Get Money Items|train ticket]].
- **Drive out** can be selected only if you have the matching [[Get Money Items|key]]: the car key, the SUV key, or the utility van key.
- **Walk out** needs nothing. It has a higher risk of getting **BUSTED**, because you are on foot and slower.

The chances for each escape prompt to work, backfire, or gain and lose nothing are not set yet. Access to a helicopter is not an item yet. The car on the [[Get Money Map]] is a white square.

## Losing the round

The round and its money are lost in any of these cases:

- Someone kills you in self-defense.
- An aggressor kills you.
- The cops kill you because you fought back instead of letting them arrest you.
- The cops **BUST** you.

Fighting the cops can get you killed instead of arrested. Either way the round money is gone.

## Damage

A punch deals **1–2** damage. The low number is a normal hit. The high number in any damage range is the **critical** hit.

Critical damage has a **10%** chance on any damage method. The pistol's **2.5–5.0** range works the same way: 2.5 on a normal hit, 5.0 on a critical hit.

## Round money

Each round is a fresh attempt to get as much money as possible. That amount is the score for the run.

## Best-round leaderboard

Round money is posted to a leaderboard so people can see their best round.

The listed score is the highest round that player has ever played. When a new round earns more than that number, the leaderboard updates to the new high. A lower round leaves the listed best unchanged.

Whether a **BUSTED** round can still set this high score is not decided yet. The offshore account below only keeps runs that were not busted.

## Offshore account

The offshore account is the money you have successfully won across the whole game. It is the collection of rounds you extracted without getting **BUSTED** or killed.

A busted or fatal run does not add to the offshore account.

The [[Get Money Start Screen]] currently shows a single top-right counter at **$0**. Which number that counter should display, this round or the offshore total, is not decided yet.

## Cops and BUSTED

Cops are red and blue flashing rectangles on the streets of the [[Get Money Map|6x6 grid]]. They do not always know where you are.

Each cop has a **vision cone**: light grey and mostly transparent. Buildings block it. A civilian walking in front of the cop blocks it too.

**Run**, **Hide**, or **Fight** appears only when you are **Wanted** and a cop comes within range. That cop stops. Those three prompts are the only choices until you get away or the cop is down.

A lost fight takes 20 health. A win damages the cop. Each cop's health bar is half of the player's health, so a player at 100 faces a cop at 50. Failing to run deals 25 damage and brings the same three choices back. Health at zero is **BUSTED**, and the round money is gone.

The size of the radius is not set yet.

**BUSTED** means the cops got you. That run is lost: it does not count toward the offshore account. Getting killed by the cops after fighting an arrest is a separate loss. The round money is gone in both cases.

## Wanted

**Wanted** appears 3 seconds after a robbery or an assault.

Selling an illegal substance does not make you wanted. Weed, meth, and heroin count as illegal substances. If a cop sees that sale while you are not wanted, you become wanted immediately and every cop chases you. A cop sees you when you are inside that cop's vision cone.

Cops who cannot see you do not take the most effective path. They drive toward the place where the wanted status started. If another cop has eyes on you, the rest of the cops know where you are and can go there.

## Related

- [[Get Money Game Summary]]
- [[Get Money Map]]
- [[Get Money Items]]
- [[Get Money Prompts]]
- [[Get Money Start Screen]]
