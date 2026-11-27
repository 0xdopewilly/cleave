# Business

**Rooms pay. Members never pay to ask.**

## What needs privacy, and what doesn't

Four things are private. Everything else is public on purpose.

| | Who can see it | Private? |
|---|---|---|
| Who you sealed for | Only you, unless they seal for you too | Yes. A one-sided ask leaves no trace for its target, the operator or us, each acting alone. |
| That an employed person is looking | Only the companies they sealed for, and only if it's mutual | Yes. This is the hiring case. |
| Who matched with whom | Only the two of them | Yes. Anyone can see that a match happened. |
| Notes, files and messages after a match | Only the pair | Yes. Outsiders see fixed-size ciphertext. |
| A stamp of a file | Only the pair can tell who stamped which file | Partly. Anyone can see that someone in a match stamped something. |
| Handles and profiles | Everyone in the room | No. You need someone to pick. |
| Counts of members, seals and matches | Everyone | No. They show a room works, and we bill on them. |

**In a hiring room** a candidate's profile says what they do, not who they are or where they work: "Rust engineer, 6 years, payments, open to Berlin". The name and résumé go in the sealed note, after a match. A company's seals are private too, so a rival never sees whom it approached, and a candidate never learns which companies passed. The operator knows whom it let in, as a talent network already does. It never sees whom they sealed for.

No server holds a table of who sealed for whom: the contract checks every rule over inputs that never leave the device. Limits, including what a target working with a helper can learn: [THREAT-MODEL.md](THREAT-MODEL.md#deliberately-not-defended-and-limits).

## Who pays, and why

A room is run by an **operator**: a talent network, a conference or hackathon, a builder community. Their value is the introductions that happen. Many never happen, because a candidate can't be seen looking and a founder doesn't want a public no. Today whoever makes the intros sees every ask. In a Cleave room the operator controls who gets in and sees the counts, never who asked whom.

| Room | Who pays | From which budget |
|---|---|---|
| Hiring | An employer, or a VC or accelerator's talent team for its portfolio | Recruiting: the budget for job ads, sourcing tools and agency fees. For a VC, its portfolio-support budget, which already pays for job boards such as Getro. |
| Event | The organiser, or the chain or company sponsoring a hackathon | The networking-app budget that goes to Brella, Swapcard or b2match, or the sponsor's event budget |
| Community | The community | The tools budget that goes to Collab.Land, Luma or Circle |

None of these budgets is confirmed. Each pilot below asks which one would pay.

**Members never pay.** A payment would tie a card or a wallet to a seat, which undoes the privacy the room sells.

**There is no Cleave token.** Operators pay in dollars. We hold NIGHT, which generates the DUST for members' fees.

## Pricing

Operators pay, and the price covers every member's transaction fees. We start charging once sponsored fees work and Cleave is on mainnet. Pilots before that are free. The prices are untested; the pilots test them.

| Plan | Who pays | Price | Compared with |
|---|---|---|---|
| **Trial** | Nobody | One room up to 50 members, fees covered. For trying Cleave out: a room this small leaks through timing ([L4](THREAT-MODEL.md#l4-small-rooms-and-timing)), so it is not for real asks. | [Collab.Land](https://blog.collab.land/introducing-verified-member-pricing-fair-plans-for-crypto-communities/) is free up to 25 members |
| **Community room** | The operator | **$49 a month**, up to 1,024 members (the contract's limit) | Collab.Land $35 up to 1,000 members. [Luma Plus](https://luma.com/pricing) $59 and [Circle](https://circle.so/pricing) from $89 a month, both billed yearly. |
| **Event room** | The organiser | **$299 per event**, up to 1,024 people, open 30 days | Add-on modules in event apps cost $200 to $1,500 per event, b2match starts at €699 per event, and Brella's floor is about $2,000 ([Converve](https://converve.com/event-networking-blog/event-matchmaking-software-pricing-2026), a matchmaking vendor's blog) |
| **Hiring** | The employer or talent network | **$100 per mutual match.** Each operator's first 3 are free, and an operator pays at most $1,000 a month. | Median non-executive cost per hire $1,300 ([SHRM](https://www.shrm.org/topics-tools/research/recruiting-benchmarking/full-data-brief), 2026). Agency fees 15% to 30% of first-year salary ([AIHR](https://aihr.com/hr-glossary/contingency-recruiting)). Wellfound's managed recruiting $500 a month per open role plus a 10% placement fee ([Wellfound](https://wellfound.com/recruit/pricing)). |

- **Not per seat.** At $3 a seat, a 250-member community would pay $750 a month, more than Circle's top self-serve plan ($419). Cleave is one feature inside a community, not its platform, so it is priced near Collab.Land, which is also one feature.
- **An event room is an add-on,** priced at the low end of add-on modules, not against whole event platforms. At 100 matches it is $3 a match, against about $6.67 a meeting in Converve's worked Brella example ($20,000 for 3,000 meetings). Student hackathons get it free.
- **The hiring fee is for a mutual introduction, not a hire.** Both sides said yes. We never learn whether anyone was hired. If one mutual in ten led to a hire, an assumption the hiring pilot checks, that is $1,000 a hire: under the $1,300 median and well under an agency fee.
- **Hiring rooms run in rounds.** Each key has 8 seals that never reset, and nobody can be removed from a room ([L6](THREAT-MODEL.md#l6-operator-trust-and-no-removal)). So a talent network opens a new room each hiring round, for example each quarter. The bill follows mutual matches, not rooms.
- **Anyone can check the bill.** We bill on the public counter `matchCount`, which the operator reads from the chain too, and nobody learns who matched. This needs a closed room with one verified key per person. The counter also counts two candidates matching each other; the free matches and the cap absorb that.

**What fees cost us.** Fees are paid in DUST, which accrues from holding NIGHT, so NIGHT is held, not spent. Measured on Preview with v2 ([EVIDENCE.md](EVIDENCE.md#v2-on-preview)):

| Step | DUST per transaction |
|---|---|
| Open a room (deploy) | 7.32 |
| Join | 0.21 to 0.49 |
| Seal | 0.24 to 0.53 |
| Answer, record a match | 0.23 to 0.33 |
| Note, stamp | 0.26 to 0.65 |

A member who joins, seals twice, matches once and leaves a note uses 1.5 to 2.8 DUST, about 2. Under Midnight's initial parameters, which it may change, 1 NIGHT holds up to 5 DUST and refills in about a week ([source](https://docs.midnight.network/blog/dust-architecture)). So 1,000 members need about 100 NIGHT held if their use is spread over a month, or 400 NIGHT if it all lands in one event week. At $0.048 a NIGHT ([CoinGecko](https://www.coingecko.com/en/coins/midnight-3), 27 Nov 2026) that is $5 to $20 of NIGHT held per 1,000 members, carried by us inside the price. At ten times that price it is still under 20 cents a member. We will recheck on mainnet.

**Scale, plainly.** As an illustration, not a forecast: 20 community rooms, 10 event rooms and 5 talent networks making 10 mutual matches a month each come to about $73,000 a year, $58,500 of it from hiring. It starts small, and hiring decides whether it grows: an operator at the $1,000 cap pays $12,000 a year, so about 20 of them make $240,000. Whether even one will pay is what the hiring pilot tests.

## Market and substitutes

**Who could pay.** Payers number in the hundreds to low thousands:
- 800+ VC, private-equity and professional networks run job boards on Getro ([Findem](https://www.findem.ai/news/findem-acquires-getro-and-launches-the-first-intelligent-job-post)). They would run hiring rooms, the main source of revenue.
- About 88 international crypto conferences in 2025, from a vendor blog with no stated method ([qubit-labs](https://qubit-labs.com/blockchain-and-crypto-conferences/)). Event rooms.
- 1,000+ communities on Guild.xyz ([Guild](https://careers.guild.xyz)). Community rooms.

**Who would use it free, and bring members:** hackathons. 184 MLH hackathons and programs in the 2025 season ([MLH](https://blog.mlh.com/welcome-to-the-2026-hackathon-season-07-08-2025)), 300+ Devfolio hackathons in 2024 ([Devfolio](https://devfolio.co/blog/2024-wrapped/)), 44 AKINDO WaveHack events in 2024 ([AKINDO](https://akindo.substack.com/p/recapwavehack-global-1st-season)). Student events have small budgets, so they get rooms free. Where a chain sponsors the event, the sponsor may pay.

**The need.** 51% of US employees are looking or watching for openings ([Gallup](https://www.gallup.com/workplace/703280/worker-thriving-declines-job-market-pessimism-grows.aspx), Q4 2025). In a 9-country survey, 65% of job seekers worried others would find out they were looking ([Indeed](https://www.indeed.com/lead/job-seeker-privacy-global-survey), 2018).

| Substitute | What it leaks |
|---|---|
| A direct message, or a friend's intro | Free. The person asked sees every ask, and a no is personal. The friend knows too. |
| LinkedIn Open to Work, recruiters only | A broadcast, not three chosen companies. LinkedIn sees everything and "can't guarantee complete privacy" ([LinkedIn](https://www.linkedin.com/help/linkedin/answer/67405)). |
| Blocking your employer on Wellfound or Indeed | Works only if your employer is mapped to the right company ([Wellfound](https://help.wellfound.com/article/761-how-can-i-prevent-a-current-employer-from-seeing-that-i-am-looking-for-a-new-job)). The platform holds the list. |
| Agency recruiters | The candidate tells one recruiter, who holds the list. The employer pays 15% to 30% of first-year salary on a hire ([AIHR](https://aihr.com/hr-glossary/contingency-recruiting)). |
| Event apps such as Brella | The organiser's report shows who sent a meeting request to whom and whether it was accepted ([Brella](https://help-organizers.brella.io/en/articles/185762-meetings-report)). The person asked sees every request, even ones they decline. |
| Organiser intros, forms, spreadsheets | The organiser sees every ask. |
| YC Co-Founder Matching | The person you invite sees it, and only 25% of invites were accepted ([YC](https://www.ycombinator.com/blog/what-do-people-want-in-a-co-founder)). |
| Dating-style mutual likes | The platform sees every swipe. Norway fined Grindr NOK 65M for sharing user data ([Forbrukerrådet](https://www.forbrukerradet.no/side/grindr-hit-with-e-6-2-million-fine-in-response-to-complaint-from-the-norwegian-consumer-council/)). |

The free ones, a DM, Open to Work and YC's matching, are the real competition. Cleave is worth a room only where asking in the open costs something: a job search while employed, a co-founder ask, a "would you sell?". Where a DM is enough, we don't pitch it.

In Cleave a one-sided ask reaches nobody: not the target acting alone, not the operator, not us. A target with a helper can still test a seal ([L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal)).

**First rooms, and who funds them:**
1. **Midnight builders and hackathon team formation.** Builders already have wallets, and the demo room, "Midnight Builders", is set up this way. Funded by the organiser or the chain sponsor.
2. **Hiring networks.** "Tell three portfolio companies you're open." A VC or accelerator talent team runs the room. Employers' recruiting budgets pay, and most revenue would come from here.
3. **Conference hallway intros.** Funded from the organiser's networking-app budget.

## Validation

**Proven, on testnet.** The product works end to end from a browser. The founder joined the v2 room through Lace and sealed for @acme, a cast member run by our script. @acme sealed back, the match landed, notes with sealed files went both ways, and @acme stamped its file on chain ([EVIDENCE.md](EVIDENCE.md#a-human-match-on-v2-with-sealed-files-both-ways)). Nobody outside the project has matched yet.

**Not proven yet.** That operators want rooms, that anyone will pay, and that members will set up a wallet.

**Pilot plan, 27 Nov to 11 Dec 2026.** One pilot for each kind of room. They run in the Sandbox and the open room on Preview, because the app serves one room today and there is no operator console yet:
1. Team formation, with a hackathon or community organiser.
2. Hiring, with a recruiter or hiring manager at a crypto company and 3 to 5 people open to a move. The hiring manager seals for up to 8 profiles, the candidates seal for companies, and we count the mutual matches. Then we ask which budget would pay $100 for each.
3. A standing room, with a community operator.

Everyone starts in the Sandbox. A room this small leaks through timing ([L4](THREAT-MODEL.md#l4-small-rooms-and-timing)), and we tell pilots so. We ask each person:
1. How do people in your group signal interest today, and who sees the asks?
2. Has a one-sided ask ever cost someone, or stopped them from asking?
3. Would you run a Cleave room at your next event or hiring round? What would stop you?
4. Who would pay, from which budget, and does our price for your room seem fair?
5. Is a wallet a deal-breaker for your members? Does the room paying the fees change that?

**Success by 11 Dec:** 2 of the 3 operators name a real event or hiring round they would run a room for, 1 names who would pay, 2 real people match in the open room, and 2 people agree to be quoted. If nobody would pay, that goes here too.

> Pilot feedback: being collected; quotes are added here only with permission.

## The walletless path

**What a member needs today.** The Sandbox needs nothing. A real match on Preview takes about 15 minutes of setup: Lace in desktop Chrome or Edge, test NIGHT from the faucet, DUST generated, and a local proof server. That is too much for a candidate or an event guest, so the plan below removes it.

**No wallet today:** the Sandbox, browsing a room, conversations (off chain, no DUST, no Lace approval) and checking a stamp. A wallet is needed only to write to the chain: join, seal, leave a note, stamp.

**Your member key is not your wallet.** The key that seals is made on your device. Lace only proves and pays the fee. It proves through the proof server it is set to use, and a remote one would see whom you sealed for, so we advise a local one ([THREAT-MODEL.md](THREAT-MODEL.md#8-your-proof-server)).

**The plan:**
1. **The room pays the fees.** With Midnight's DUST sponsorship the sponsor adds the fee and cannot act as the user ([guide](https://docs.midnight.network/guides/dust-sponsorship)). The [FAQ](https://midnight.network/faq) says "a third party such as a DApp operator may generate DUST to an address under your control". Members then need no NIGHT or DUST. Not built yet.
2. **Proofs in the browser,** so there is no proof server to run or trust. This depends on Midnight's tooling, and we haven't tried it.
3. **Then a key made in the app in place of Lace.** Midnight's guide still has the user sign with a wallet before the sponsor adds the fee, so whether an in-app key can do that signing is the open question.

## Next 90 days

1. **December:** the Wave 3 submission, the three pilots, and sponsored fees on Preview.
2. **December to January:** an operator console to open private rooms, admit members, read counts and bill from `matchCount`. Then joining by credential, such as an email domain, for the company side of hiring rooms.
3. **By the end of February:** one hiring room on mainnet with sponsored fees, run by a named operator. If that slips, the reason goes here.
4. **Accelerator.** We intend to apply to Midnight's [Build Club](https://midnight.network/build-club), its 8-week, part-time program for idea-stage projects, for its next cohort, to take Cleave from Preview to a first paying hiring room. It teaches business design and go-to-market, which is where Cleave is weakest. The [Night Sky Accelerator](https://midnight.network/night-sky-accelerator) would come after. It needs at least two founders and a live MVP, so it comes later.

## Where we are, plainly

**Have:** contract v2 on Preview (7 circuits, 26 members, 3 matches); the founder's own match from a browser on v2, with sealed files both ways, and the first on-chain stamp; end-to-end encrypted conversations; a Sandbox with no wallet, and Live with Lace; a threat model, an evidence file and 200+ tests in CI.

**Don't have yet:** a match by anyone outside the project; paying operators, signed partners, finished pilots or a quote from an operator; tested prices; sponsored fees; an operator console; joining by credential instead of by hand; a mainnet deployment; a second founder.

## Main risks

- **Small rooms leak through timing.** A count only hides a name in a big enough room, so pilots and small events are where this bites ([L4](THREAT-MODEL.md#l4-small-rooms-and-timing)).
- **Collusion.** Two members working together can test one-sided interest ([L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal)).
- **Profiles that name people.** In a hiring room, a profile with a name or an employer gives the search away. Hiring rooms need profiles without them, and the operator has to hold members to that.
- **Setup.** Today a member needs Lace and a proof server they trust. Sponsored fees and in-browser proving are the fix.
- **A small market, and extra process.** Payers number in the hundreds to low thousands, and for an employer a room is one more inbox. It earns its place only if it finds people who would never apply in public. If employers won't pay per introduction, Cleave stays a small tool. The hiring pilot tests this first.
- **One founder.** Everything so far was built by one person.
