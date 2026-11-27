# Business

**Rooms pay. Members never pay to ask.**

## Who pays, and why

A room is run by an **operator**. This is a group that already makes introductions for its members:
- builder communities
- accelerators
- conferences and hackathons
- recruiting networks
- investor networks

Their value is the introductions that happen. Many of the best ones never happen, because asking first costs something:
- A candidate can't be seen looking.
- A founder doesn't want a public no.
- An investor doesn't want to signal interest too early.

Today these groups make intros by hand, through forms, spreadsheets, or one organiser who knows everyone. Whoever runs that process sees every ask.

A Cleave room lets members ask with no downside. If the interest is mutual, both people find out. If it isn't, nobody does. The organiser doesn't learn it either.

The operator still controls who gets in. It can also see how many matches the room has made, as proof that the room works. It never sees who asked whom, and that is why members can trust the room.

## How money comes in

| # | What we charge | Who pays | Measured by | Price |
|---|---|---|---|---|
| 1 | **Room subscription**, for standing rooms | The operator | Seats per month. A room holds up to 1,024 members today, which is the contract's limit. | [[tiers and prices — to be set by the founder]] |
| 2 | **Event rooms**, for a conference, hackathon or demo day | The organiser | A flat fee per event. The room opens before the event and closes after it. | [[price — to be set by the founder]] |
| 3 | **Success fee** in hiring and investing rooms | The operator | Each recorded match | [[price — to be set by the founder]] |
| 4 | **Sponsored fees**, so members never need tokens | The operator, through 1 or 2 | The room's transactions | Passed through inside the subscription |

**The success fee is where Midnight matters.** Every room keeps a public counter of recorded matches, `matchCount`. The operator and we read the same number from the chain, so the bill can be checked by anyone. Nobody, including us, learns who matched.

This only works in a closed room that admits one verified key per person. In an open room, anyone can add keys and inflate the count.

A recorded match is a mutual introduction, not a hire or an investment, and the fee should be priced that way.

**Sponsored fees.** Midnight fees are paid in DUST, which an account generates by holding NIGHT. We measured these fees per transaction on Preview, with contract v1:

| Step | DUST per transaction |
|---|---|
| Join | about 0.48 |
| Seal | 0.23 to 0.27 |
| Answer | about 0.25 |
| Record a match | 0.23 to 0.40 |

A match takes at least three transactions. The source is [EVIDENCE.md](EVIDENCE.md). Testnet fees may not match mainnet.

**Not built yet:** today each member pays their own fees through Lace. We have not yet tested sponsored fees on Preview.

## Why Midnight, and why now

Cleave needs three things in one place, and Midnight's contracts give all three:
1. **Private inputs that are proven, not trusted.** Whom you sealed for never leaves your device. The contract still checks every rule: membership, 8 seals per key, one seal per person, and a match only when both people sealed.
2. **A shared ledger that no company runs.** There is no table of "who likes whom" on our servers to leak, sell or hand over, because there is no such table at all.
3. **Public counts over private facts.** A room can prove how many matches it made, and bill for them, without anyone learning who the pairs are.

**Why now:** the asks that matter most, like leaving a job, pitching a co-founder, or signalling interest to an investor, are the ones people avoid making on platforms that see everything. Midnight now has the pieces to build this as a contract instead of a promise: a live Preview network, Lace, and a working proof server.

## First rooms

1. **Midnight's own builder community.** Co-founder, hiring and "build together" intros among builders. The open demo room is already set up this way, as "Midnight Builders". Partner: [[NAMED COMMUNITY / PERSON — to be filled by the founder]]
2. **Hackathon co-founder matching.** An event room for team-formation day: seal for the people you'd team with, and only mutual pairs find out. Partner: [[NAMED COMMUNITY / PERSON — to be filled by the founder]]
3. **Conference hallway intros.** An event room for attendees, open for the days of the event. Partner: [[NAMED COMMUNITY / PERSON — to be filled by the founder]]

## Where we are, plainly

**Have:**
- The contract.
- A browser Sandbox with no wallet.
- A live room on Preview.
- A real human match on chain (with v1).
- A written threat model.

**Don't have yet:**
- Paying operators or signed partners.
- Tested prices.
- Sponsored fees.
- A console for operators to admit members.
- Joining with a credential, such as an email domain, instead of being admitted by hand.

**Main risks.** Each one is written out in [THREAT-MODEL.md](THREAT-MODEL.md):
- **Small rooms leak through timing.** A count only hides a name when the room is big enough.
- **Collusion.** Two members working together can test one-sided interest.
- **Setup.** Today a member needs Lace and a local proof server. In-browser proving would remove the biggest setup step.
