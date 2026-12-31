# `@yearly.click` Instagram Reels Caption Registry & Grid Cleanup Runbook

*Authoritative caption registry, multi-part series tracker, and manual archive runbook for `@yearly.click` (Instagram Business Account ID `29356148547383983`). Pair with the mandatory pre-publish checklist in [`marketing-kit/creative-strategy-and-video-scripts.md`](./creative-strategy-and-video-scripts.md).*

---

## 1. Account Baseline & Audit Summary

- **Account:** `@yearly.click` (`https://www.instagram.com/yearly.click/`, Account ID `29356148547383983`)
- **Audit Snapshot (2026-12-28):** 3 followers · 5 followed · 36 published Reels
- **Baseline Performance:** 1 share · 6 saves · 49 likes · **66.25% median 3-second skip rate** · **54% December mean view drop** (108.3 in November → 49.3 in December; 71.0% December mean skip rate)
- **Root Causes Identified:**
  1. **14 redundant verbatim duplicate posts** across 7 repeated caption templates (21 of 36 Reels shared just 7 exact captions, including 6 identical "favorite child" captions).
  2. **34 of 36 Reels** carried Instagram's `is_ai_generated` label.
  3. **2 stray/broken posts** remained live on the public grid: internal test post `"Test Yearly"` (`DfWs6jFtZ5b`) and orphaned `[Part 1/4] "The Standoff"` (`Dgf4BAsvgr7`).
- **Target State:**
  - Public grid reduced from **36 → 20 clean Reels** via **Archive** (never Delete) so historical analytics remain intact.
  - Zero test posts, zero orphaned cliffhangers, and zero verbatim duplicate captions on the public grid.
  - Next 12 published Reels: **< 55% median 3-second skip rate**, **> 108.3 mean views**, and rising shares/saves.

---

## 2. Manual Grid Cleanup Runbook (Archive — Do Not Delete)

> **Important:** Instagram's Graph API is read-only for media archival, so this 16-post sweep must be executed manually in the Instagram mobile app (`Reel → ⋯ Menu → Archive`). **Always choose Archive instead of Delete** so lifetime analytics remain accessible.

### Part A: Stray & Unfinished Posts to Archive (2 Reels)

| Status | Date | Media ID | Permalink | Live Metrics | Reason |
|---|---|---|---|---|---|
| [ ] **ARCHIVE** | 2026-11-05 | `18109888958180951` | https://www.instagram.com/reel/DfWs6jFtZ5b/ | 126 views, 1 like | Internal `"Test Yearly"` test post on public grid |
| [ ] **ARCHIVE** | 2026-12-03 | `18663077206012777` | https://www.instagram.com/reel/Dgf4BAsvgr7/ | 113 views, 1 like, 71.2% skip rate | Orphaned `[Part 1/4] "The Standoff"` (`Series: The Last Slice War`; Parts 2–4 never published) |

### Part B: Verbatim Duplicate Caption Consolidation (7 Templates, 21 Reels → Keep 7, Archive 14)

For each verbatim duplicate template below, **keep only the single highest-performing Reel** (ranked by live lifetime views from `GET_IG_MEDIA_INSIGHTS`) and **Archive** all redundant copies.

#### Template 1 (`DUP-T1` — 6 identical posts): `Sorry bro, favorite child crown secured for 2026 👑💐`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-10-28 | `18200715094378545` | https://www.instagram.com/reel/DfDbDdCKzVE/ | 178 | 1 | 0 | 0 | 0 | 6.36s |
| [ ] **ARCHIVE** | 2026-11-15 | `18138559834637599` | https://www.instagram.com/reel/DfxnGtcSyVa/ | 156 | 2 | 0 | 1 | 0 | 4.57s |
| [ ] **ARCHIVE** | 2026-11-01 | `18126380152898486` | https://www.instagram.com/reel/DfNnMkUzv05/ | 154 | 3 | 0 | 0 | 0 | 4.74s |
| [ ] **ARCHIVE** | 2026-11-13 | `18133902391773848` | https://www.instagram.com/reel/DfshpiMAYKj/ | 130 | 2 | 1 | 0 | 0 | 4.95s |
| [ ] **ARCHIVE** | 2026-11-03 | `18376617133241851` | https://www.instagram.com/reel/DfS_BXQz2oF/ | 119 | 2 | 0 | 0 | 0 | 5.99s |
| [ ] **ARCHIVE** | 2026-11-02 | `18025642886864233` | https://www.instagram.com/reel/DfQCy33N-mM/ | 80 | 1 | 0 | 0 | 0 | 3.96s |

#### Template 2 (`DUP-T2` — 3 identical posts): `10 years together and the spark is brighter than ever 💍✨`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-11-19 | `18244727572316791` | https://www.instagram.com/reel/Df7b6-3x8r5/ | 123 | 2 | 0 | 0 | 0 | 4.02s |
| [ ] **ARCHIVE** | 2026-11-16 | `18099735314112330` | https://www.instagram.com/reel/Df0c-uqyhuH/ | 87 | 1 | 0 | 0 | 0 | 3.34s |
| [ ] **ARCHIVE** | 2026-11-11 | `17910550200657964` | https://www.instagram.com/reel/DfnOsIexcqk/ | 45 | 2 | 0 | 0 | 0 | 4.55s |

#### Template 3 (`DUP-T3` — 3 identical posts): `Florists sell out every single year. Don't be that person. 🌸`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-10-30 | `17914367691520458` | https://www.instagram.com/reel/DfIlg1CgtxR/ | 281 | 5 | 0 | 0 | 0 | 8.63s |
| [ ] **ARCHIVE** | 2026-11-12 | `18636841585007865` | https://www.instagram.com/reel/Dfphx94RNwq/ | 115 | 1 | 0 | 0 | 0 | 3.36s |
| [ ] **ARCHIVE** | 2026-11-21 | `17893060053619744` | https://www.instagram.com/reel/DgBM9WmygHa/ | 56 | 1 | 0 | 0 | 0 | 3.53s |

#### Template 4 (`DUP-T4` — 3 identical posts): `I was 2 seconds away from digging my own grave 😭`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-10-31 | `17918256591526832` | https://www.instagram.com/reel/DfLTqhgTjpV/ | 160 | 1 | 0 | 0 | 0 | 6.70s |
| [ ] **ARCHIVE** | 2026-11-14 | `18108770441362238` | https://www.instagram.com/reel/Dfu8asozSea/ | 117 | 2 | 0 | 0 | 0 | 3.33s |
| [ ] **ARCHIVE** | 2026-12-02 | `18447560365197449` | https://www.instagram.com/reel/DgdUuvuTPa3/ | 21 | 0 | 0 | 0 | 0 | 2.82s |

#### Template 5 (`DUP-T5` — 2 identical posts): `14 back-to-back client calls. 0 missed anniversaries. 💼💐`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-10-29 | `18138320311731878` | https://www.instagram.com/reel/DfF4-mJgrJD/ | 39 | 1 | 0 | 0 | 0 | 4.17s |
| [ ] **ARCHIVE** | 2026-12-05 | `18098152505192388` | https://www.instagram.com/reel/Dgk6ofuTTks/ | 3 | 0 | 0 | 0 | 0 | 6.74s |

#### Template 6 (`DUP-T6` — 2 identical posts): `Different time zones. Zero missed moments. ✈️💐`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-11-06 | `17922001359241646` | https://www.instagram.com/reel/DfZalH-tp0P/ | 62 | 1 | 0 | 0 | 0 | 4.43s |
| [ ] **ARCHIVE** | 2026-12-15 | `18224488114345336` | https://www.instagram.com/reel/Dg-1qG4PKJW/ | 29 | 0 | 0 | 0 | 0 | 2.91s |

#### Template 7 (`DUP-T7` — 2 identical posts): `Zero forms. Zero stress. 100% of the emotional credit. 🚀`

| Action | Date | Media ID | Permalink | Views | Likes | Comments | Saves | Shares | Avg Watch |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **KEEP** (Top) | 2026-12-18 | `18137368357835227` | https://www.instagram.com/reel/DhGnfyLgXbv/ | 85 | 2 | 0 | 0 | 0 | 3.07s |
| [ ] **ARCHIVE** | 2026-11-07 | `18039358724892700` | https://www.instagram.com/reel/Dfc4zX0zwv-/ | 49 | 1 | 0 | 0 | 0 | 5.32s |

### Part C: Optional Near-Duplicate Awareness Notes (Not Verbatim Duplicates)

Two additional historical posts share the same opening line as another post with minor body/footer edits:
- `18099959000552532` (2026-10-27, https://www.instagram.com/reel/DfAdLuAKcDT/): Shorter earlier variant of `DUP-T7` (`"Zero forms. Zero stress..."`).
- `18117608473819167` (2026-10-26, https://www.instagram.com/reel/De994cIsqBx/): Earlier copy of `"I was ready to pack my bags..."` carrying an explicit `#AIVideo #GenerativeAI #AIContent` footer (paired with `17969719149198181`, 2026-11-06, https://www.instagram.com/reel/DfYSMMMNKYE/).

Consider archiving these two near-duplicates if you want an even tighter grid after completing Parts A and B.

---

## 3. Multi-Part Series Registry

> **Series Guardrail:** Do **not** publish a `[Part 1/N]` cliffhanger unless all subsequent parts (`2..N`) are already edited, exported, and scheduled. Standard `@yearly.click` Reels should be **standalone single-part stories (18–26s)**.

| Series Name | Planned Parts | Published Parts | Status | Action / Notes |
|---|---:|---|---|---|
| **The Receipt Trap** | 3 | Part 1 (`DgGnDglvQEg`, 2026-11-23), Part 2 (`DgIu_RST7ve`, 2026-11-24), Part 3 (`DgaBo50PQuF`, 2026-12-01) | Complete (3/3) | Keep on grid; note that all 3 parts reused the same body copy below the episode header — avoid repeating body copy in any future series. |
| **The Last Slice War** | 4 | Part 1 (`Dgf4BAsvgr7`, 2026-12-03) only | **Orphaned (1/4)** | **ARCHIVE** `Dgf4BAsvgr7` (Parts 2–4 were never published; 71.2% skip rate). |

---

## 4. Complete Historical Caption Log (All 36 Reels)

Before publishing any new Reel, search (`Cmd+F` / `grep`) this table and the verbatim caption index below to guarantee **zero verbatim caption reuse**.

| # | Date | Media ID | Permalink | Group / Tag | Grid Action | Opening Line |
|---:|---|---|---|---|---|---|
| 1 | 2026-12-18 | `18137368357835227` | https://www.instagram.com/reel/DhGnfyLgXbv/ | `DUP-T7` | **KEEP** | Zero forms. Zero stress. 100% of the emotional credit. 🚀 |
| 2 | 2026-12-15 | `18224488114345336` | https://www.instagram.com/reel/Dg-1qG4PKJW/ | `DUP-T6` | **ARCHIVE** | Different time zones. Zero missed moments. ✈️💐 |
| 3 | 2026-12-05 | `18098152505192388` | https://www.instagram.com/reel/Dgk6ofuTTks/ | `DUP-T5` | **ARCHIVE** | 14 back-to-back client calls. 0 missed anniversaries. 💼💐 |
| 4 | 2026-12-03 | `18663077206012777` | https://www.instagram.com/reel/Dgf4BAsvgr7/ | `STRAY` | **ARCHIVE** | 🎬 [Part 1/4] "The Standoff" |
| 5 | 2026-12-02 | `18447560365197449` | https://www.instagram.com/reel/DgdUuvuTPa3/ | `DUP-T4` | **ARCHIVE** | I was 2 seconds away from digging my own grave 😭 |
| 6 | 2026-12-01 | `18155309845551736` | https://www.instagram.com/reel/DgaBo50PQuF/ | `SERIES` | **KEEP** | 🎬 [Part 3/3] "The Twist" |
| 7 | 2026-11-24 | `18121777145015336` | https://www.instagram.com/reel/DgIu_RST7ve/ | `SERIES` | **KEEP** | 🎬 [Part 2/3] "The Alibi Fail" |
| 8 | 2026-11-23 | `18119131466029008` | https://www.instagram.com/reel/DgGnDglvQEg/ | `SERIES` | **KEEP** | 🎬 [Part 1/3] "The Torn Edge" |
| 9 | 2026-11-21 | `17893060053619744` | https://www.instagram.com/reel/DgBM9WmygHa/ | `DUP-T3` | **ARCHIVE** | Florists sell out every single year. Don't be that person. 🌸 |
| 10 | 2026-11-19 | `18244727572316791` | https://www.instagram.com/reel/Df7b6-3x8r5/ | `DUP-T2` | **KEEP** | 10 years together and the spark is brighter than ever 💍✨ |
| 11 | 2026-11-17 | `18115355887882155` | https://www.instagram.com/reel/Df2ig5Ryv9i/ | `UNIQUE` | **KEEP** | Bro code: Never let your roommate get dumped on an anniversary 💀💐 |
| 12 | 2026-11-16 | `18099735314112330` | https://www.instagram.com/reel/Df0c-uqyhuH/ | `DUP-T2` | **ARCHIVE** | 10 years together and the spark is brighter than ever 💍✨ |
| 13 | 2026-11-15 | `18138559834637599` | https://www.instagram.com/reel/DfxnGtcSyVa/ | `DUP-T1` | **ARCHIVE** | Sorry bro, favorite child crown secured for 2026 👑💐 |
| 14 | 2026-11-14 | `18108770441362238` | https://www.instagram.com/reel/Dfu8asozSea/ | `DUP-T4` | **ARCHIVE** | I was 2 seconds away from digging my own grave 😭 |
| 15 | 2026-11-13 | `18133902391773848` | https://www.instagram.com/reel/DfshpiMAYKj/ | `DUP-T1` | **ARCHIVE** | Sorry bro, favorite child crown secured for 2026 👑💐 |
| 16 | 2026-11-12 | `18636841585007865` | https://www.instagram.com/reel/Dfphx94RNwq/ | `DUP-T3` | **ARCHIVE** | Florists sell out every single year. Don't be that person. 🌸 |
| 17 | 2026-11-11 | `17910550200657964` | https://www.instagram.com/reel/DfnOsIexcqk/ | `DUP-T2` | **ARCHIVE** | 10 years together and the spark is brighter than ever 💍✨ |
| 18 | 2026-11-09 | `17978096199172723` | https://www.instagram.com/reel/Dfh-WAavER2/ | `UNIQUE` | **KEEP** | Never fail the in-laws' test again 👑💐 |
| 19 | 2026-11-07 | `18039358724892700` | https://www.instagram.com/reel/Dfc4zX0zwv-/ | `DUP-T7` | **ARCHIVE** | Zero forms. Zero stress. 100% of the emotional credit. 🚀 |
| 20 | 2026-11-06 | `17922001359241646` | https://www.instagram.com/reel/DfZalH-tp0P/ | `DUP-T6` | **KEEP** | Different time zones. Zero missed moments. ✈️💐 |
| 21 | 2026-11-06 | `17969719149198181` | https://www.instagram.com/reel/DfYSMMMNKYE/ | `UNIQUE` | **KEEP** | I was ready to pack my bags until the doorbell rang this morning 😭💐 |
| 22 | 2026-11-05 | `18109888958180951` | https://www.instagram.com/reel/DfWs6jFtZ5b/ | `STRAY` | **ARCHIVE** | Test Yearly |
| 23 | 2026-11-03 | `18376617133241851` | https://www.instagram.com/reel/DfS_BXQz2oF/ | `DUP-T1` | **ARCHIVE** | Sorry bro, favorite child crown secured for 2026 👑💐 |
| 24 | 2026-11-02 | `18025642886864233` | https://www.instagram.com/reel/DfQCy33N-mM/ | `DUP-T1` | **ARCHIVE** | Sorry bro, favorite child crown secured for 2026 👑💐 |
| 25 | 2026-11-01 | `18126380152898486` | https://www.instagram.com/reel/DfNnMkUzv05/ | `DUP-T1` | **ARCHIVE** | Sorry bro, favorite child crown secured for 2026 👑💐 |
| 26 | 2026-10-31 | `17918256591526832` | https://www.instagram.com/reel/DfLTqhgTjpV/ | `DUP-T4` | **KEEP** | I was 2 seconds away from digging my own grave 😭 |
| 27 | 2026-10-30 | `17914367691520458` | https://www.instagram.com/reel/DfIlg1CgtxR/ | `DUP-T3` | **KEEP** | Florists sell out every single year. Don't be that person. 🌸 |
| 28 | 2026-10-29 | `18138320311731878` | https://www.instagram.com/reel/DfF4-mJgrJD/ | `DUP-T5` | **KEEP** | 14 back-to-back client calls. 0 missed anniversaries. 💼💐 |
| 29 | 2026-10-28 | `18200715094378545` | https://www.instagram.com/reel/DfDbDdCKzVE/ | `DUP-T1` | **KEEP** | Sorry bro, favorite child crown secured for 2026 👑💐 |
| 30 | 2026-10-27 | `18099959000552532` | https://www.instagram.com/reel/DfAdLuAKcDT/ | `UNIQUE` | **KEEP** | Zero forms. Zero stress. 100% of the emotional credit. 🚀 |
| 31 | 2026-10-26 | `18117608473819167` | https://www.instagram.com/reel/De994cIsqBx/ | `UNIQUE` | **KEEP** | I was ready to pack my bags until the doorbell rang this morning 😭💐 |
| 32 | 2026-10-23 | `18077029052746203` | https://www.instagram.com/reel/De2DYVDtfjt/ | `UNIQUE` | **KEEP** | When she thinks you spent weeks planning an elaborate surprise... 💀 |
| 33 | 2026-10-21 | `17874056646649746` | https://www.instagram.com/reel/Deww7I4xwfg/ | `UNIQUE` | **KEEP** | Maintaining full eye contact with the webcam while ordering 50 roses in 1 click 😭 Yearly integrates with Google Calendar so you don't even have to leave your browser to save your relationship. |
| 34 | 2026-10-19 | `18118708267997409` | https://www.instagram.com/reel/DerZnFGtKHv/ | `UNIQUE` | **KEEP** | Saved from sleeping on the couch with this life hack! |
| 35 | 2026-10-13 | `17967258075191734` | https://www.instagram.com/reel/Deb4fllOaJN/ | `UNIQUE` | **KEEP** | 💀 Ever miss an anniversary? 💀 |
| 36 | 2026-10-08 | `18057484847569008` | https://www.instagram.com/reel/DePj6Jfsmz6/ | `UNIQUE` | **KEEP** | When the family chat blows up about a milestone, I just tap Yearly and the flowers are on their way. No stress, no last‑minute runs – just love delivered on time. 🎉 Tap the link, save your spot as the hero! #FamilyFirst #Anniversary #GiftHack #OneClick #Yearly #FlowerDelivery #dontforget |

### Full Verbatim Captions (All 36 Historical Posts Indexed)

Every distinct historical caption text used across the 36 Reels is recorded verbatim below with its associated Media IDs so operators can check full draft copy before posting.

#### Caption 1 (`DUP-T7` · 2 posts)
- **Posts:** `18137368357835227` (2026-12-18, KEEP), `18039358724892700` (2026-11-07, ARCHIVE)

```text
Zero forms. Zero stress. 100% of the emotional credit. 🚀

Yearly lives in your Google Calendar and handles fresh bouquets in 1 click before you even have to think about it.

Tap the link in bio or visit yearly.click to add it to your calendar ✨
.
#lifehack #productivityhack #googlecalendar #giftideas #yearly #couples
```

#### Caption 2 (`DUP-T6` · 2 posts)
- **Posts:** `18224488114345336` (2026-12-15, ARCHIVE), `17922001359241646` (2026-11-06, KEEP)

```text
Different time zones. Zero missed moments. ✈️💐

Yearly sends fresh local blooms to their doorstep straight from your Google Calendar, no matter how many miles apart.

Bridge the distance at yearly.click ❤️
.
#longdistancelove #ldr #relationshipgoals #lifehack #yearly
```

#### Caption 3 (`DUP-T5` · 2 posts)
- **Posts:** `18098152505192388` (2026-12-05, ARCHIVE), `18138320311731878` (2026-10-29, KEEP)

```text
14 back-to-back client calls. 0 missed anniversaries. 💼💐

Yearly embeds directly into Google Calendar so you can order fresh bouquets between Zoom calls in under 5 seconds.

Keep your relationship thriving without losing focus: yearly.click ✨
.
#corporatelife #productivityhack #googlecalendar #worklifebalance #yearly
```

#### Caption 4 (`STRAY` · 1 post)
- **Posts:** `18663077206012777` (2026-12-03, ARCHIVE)

```text
🎬 [Part 1/4] "The Standoff"
Series: The Last Slice War

Sorry bro, favorite child crown secured for 2026 👑💐

While the family group chat was fighting over who buys Mom flowers, Yearly delivered luxury lilies straight from Google Calendar in 1 click.

Become the favorite child at yearly.click (link in bio) ✨
.
#familyhumor #siblingrivalry #favoritechild #mothersday #lifehack #yearly
#miniseries #series
```

#### Caption 5 (`DUP-T4` · 3 posts)
- **Posts:** `18447560365197449` (2026-12-02, ARCHIVE), `18108770441362238` (2026-11-14, ARCHIVE), `17918256591526832` (2026-10-31, KEEP)

```text
I was 2 seconds away from digging my own grave 😭

Yearly lives right inside your Google Calendar and sends fresh bouquets before disaster strikes.

Link in bio or go to yearly.click to install it on your calendar ❤️
.
#relationshipgoals #anniversarygift #lifehack #couplescomedy #productivityhack #yearly
```

#### Caption 6 (`SERIES` · 1 post)
- **Posts:** `18155309845551736` (2026-12-01, KEEP)

```text
🎬 [Part 3/3] "The Twist"
Series: The Receipt Trap

I was ready to pack my bags until the doorbell rang this morning 😭💐

Turns out his Google Calendar automatically orders anniversary flowers so he never forgets.

Ladies, install Yearly on his calendar right now 👉 yearly.click (link in bio) ❤️
.
#relationshipgoals #anniversarygift #coupleshumor #lifehack #yearly #relationshipadvice
#miniseries #series
```

#### Caption 7 (`SERIES` · 1 post)
- **Posts:** `18121777145015336` (2026-11-24, KEEP)

```text
🎬 [Part 2/3] "The Alibi Fail"
Series: The Receipt Trap

I was ready to pack my bags until the doorbell rang this morning 😭💐

Turns out his Google Calendar automatically orders anniversary flowers so he never forgets.

Ladies, install Yearly on his calendar right now 👉 yearly.click (link in bio) ❤️
.
#relationshipgoals #anniversarygift #coupleshumor #lifehack #yearly #relationshipadvice
#miniseries #series
```

#### Caption 8 (`SERIES` · 1 post)
- **Posts:** `18119131466029008` (2026-11-23, KEEP)

```text
🎬 [Part 1/3] "The Torn Edge"
Series: The Receipt Trap

I was ready to pack my bags until the doorbell rang this morning 😭💐

Turns out his Google Calendar automatically orders anniversary flowers so he never forgets.

Ladies, install Yearly on his calendar right now 👉 yearly.click (link in bio) ❤️
.
#relationshipgoals #anniversarygift #coupleshumor #lifehack #yearly #relationshipadvice
#miniseries #series
```

#### Caption 9 (`DUP-T3` · 3 posts)
- **Posts:** `17893060053619744` (2026-11-21, ARCHIVE), `18636841585007865` (2026-11-12, ARCHIVE), `17914367691520458` (2026-10-30, KEEP)

```text
Florists sell out every single year. Don't be that person. 🌸

Yearly alerts you 14 days in advance and books fresh luxury floral arrangements straight from Google Calendar.

Lock in peace of mind at yearly.click (link in bio) ❤️
.
#holidayprep #mothersdaygift #googlecalendar #lifehack #yearly
```

#### Caption 10 (`DUP-T2` · 3 posts)
- **Posts:** `18244727572316791` (2026-11-19, KEEP), `18099735314112330` (2026-11-16, ARCHIVE), `17910550200657964` (2026-11-11, ARCHIVE)

```text
10 years together and the spark is brighter than ever 💍✨

Yearly tracks milestones in Google Calendar and sends curated floral surprises before routine takes over.

Never let love go on autopilot 👉 yearly.click (link in bio) ❤️
.
#marriagelifegoals #anniversarysurprise #relationshipgoals #yearly
```

#### Caption 11 (`UNIQUE` · 1 post)
- **Posts:** `18115355887882155` (2026-11-17, KEEP)

```text
Bro code: Never let your roommate get dumped on an anniversary 💀💐

I tapped Yearly on his Google Calendar and fresh luxury roses arrived before his date even rang the bell.

Install Yearly on your boy's calendar right now 👉 yearly.click ✨
.
#brocode #roommatehumor #relationshipadvice #lifehack #yearly
```

#### Caption 12 (`DUP-T1` · 6 posts)
- **Posts:** `18138559834637599` (2026-11-15, ARCHIVE), `18133902391773848` (2026-11-13, ARCHIVE), `18376617133241851` (2026-11-03, ARCHIVE), `18025642886864233` (2026-11-02, ARCHIVE), `18126380152898486` (2026-11-01, ARCHIVE), `18200715094378545` (2026-10-28, KEEP)

```text
Sorry bro, favorite child crown secured for 2026 👑💐

While the family group chat was fighting over who buys Mom flowers, Yearly delivered luxury lilies straight from Google Calendar in 1 click.

Become the favorite child at yearly.click (link in bio) ✨
.
#familyhumor #siblingrivalry #favoritechild #mothersday #lifehack #yearly
```

#### Caption 13 (`UNIQUE` · 1 post)
- **Posts:** `17978096199172723` (2026-11-09, KEEP)

```text
Never fail the in-laws' test again 👑💐

Yearly alerts you to in-laws' anniversaries and birthdays inside Google Calendar with 1-click doorstep flower delivery.

Get on their good side at yearly.click (link in bio) ✨
.
#familyhumor #inlaws #relationshipgoals #googlecalendar #yearly
```

#### Caption 14 (`UNIQUE` · 1 post)
- **Posts:** `17969719149198181` (2026-11-06, KEEP)

```text
I was ready to pack my bags until the doorbell rang this morning 😭💐

Turns out his Google Calendar automatically orders anniversary flowers so he never forgets.

Ladies, install Yearly on his calendar right now 👉 yearly.click (link in bio) ❤️
.
#relationshipgoals #anniversarygift #coupleshumor #lifehack #yearly #relationshipadvice
```

#### Caption 15 (`STRAY` · 1 post)
- **Posts:** `18109888958180951` (2026-11-05, ARCHIVE)

```text
Test Yearly
```

#### Caption 16 (`UNIQUE` · 1 post)
- **Posts:** `18099959000552532` (2026-10-27, KEEP)

```text
Zero forms. Zero stress. 100% of the emotional credit. 🚀

Yearly lives in your Google Calendar and handles fresh bouquets in 1 click.

Tap the link in bio or visit yearly.click ✨
.
#lifehack #productivityhack #googlecalendar #giftideas #yearly #couples
```

#### Caption 17 (`UNIQUE` · 1 post)
- **Posts:** `18117608473819167` (2026-10-26, KEEP)

```text
I was ready to pack my bags until the doorbell rang this morning 😭💐

Turns out his Google Calendar automatically orders anniversary flowers so he never forgets.

Ladies, install Yearly on his calendar right now 👉 yearly.click (link in bio) ❤️
.
#relationshipgoals #anniversarygift #coupleshumor #lifehack #yearly #relationshipadvice
.
🤖 Created with AI • Digitally generated visuals & voiceover
#AIVideo #GenerativeAI #AIContent
```

#### Caption 18 (`UNIQUE` · 1 post)
- **Posts:** `18077029052746203` (2026-10-23, KEEP)

```text
When she thinks you spent weeks planning an elaborate surprise... 💀

She thinks I'm a romance mastermind... Yearly is my dirty little secret 😭 Tapped one button on Google Calendar 7 days ago and forgot about it. Sunset roses delivered on time, favorite partner status unlocked.

👉 Get Yearly for free at yearly.click #yearly #relationshipproblems #anniversarygift #boyfriendhack #googlecalendar #florist
```

#### Caption 19 (`UNIQUE` · 1 post)
- **Posts:** `17874056646649746` (2026-10-21, KEEP)

```text
Maintaining full eye contact with the webcam while ordering 50 roses in 1 click 😭 Yearly integrates with Google Calendar so you don't even have to leave your browser to save your relationship.

👉 Install Yearly free at yearly.click #yearly #corporatehumor #wfhproblems #zoomcall #anniversarysurprise #husbandhack #googlecalendar
```

#### Caption 20 (`UNIQUE` · 1 post)
- **Posts:** `18118708267997409` (2026-10-19, KEEP)

```text
Saved from sleeping on the couch with this life hack!

Saved at the buzzer 🚀 Never get caught empty-handed again. Yearly integrates directly with Google Calendar so when the milestone pops up, you send fresh flowers in 1 click.

👉 Add Yearly to your Calendar for free at yearly.click! #yearly #relationshipgoals #anniversarysurprise #lastminutegift #couplehumor #lifehack
```

#### Caption 21 (`UNIQUE` · 1 post)
- **Posts:** `17967258075191734` (2026-10-13, KEEP)

```text
💀 Ever miss an anniversary? 💀
😭 Watch the panic unfold 😭
 🚀 1‑Click fix with Yearly 🚀

Feeling the Tuesday trap? 😅 Let Yearly turn your calendar into a gift‑sending superhero! 👉 Install the extension and never miss a date again. #YearlyClick #NeverMiss #GiftAutomation #CalendarMagic #LoveHack #FlowerPower #lifesimplified
```

#### Caption 22 (`UNIQUE` · 1 post)
- **Posts:** `18057484847569008` (2026-10-08, KEEP)

```text
When the family chat blows up about a milestone, I just tap Yearly and the flowers are on their way. No stress, no last‑minute runs – just love delivered on time. 🎉 Tap the link, save your spot as the hero! #FamilyFirst #Anniversary #GiftHack #OneClick #Yearly #FlowerDelivery #dontforget
```

---

## 5. New Reels Publishing Log (Next 6+ Guardrail-Compliant Reels)

Log every new Reel here immediately after passing `npm run validate:instagram:draft` and the 6-point checklist in [`marketing-kit/creative-strategy-and-video-scripts.md`](./creative-strategy-and-video-scripts.md). Target for the next 6–12 Reels: **unique caption**, **standalone 18–26s**, **no `is_ai_generated` flag**, **< 55% 3-second skip rate**, and **> 108.3 mean views**.

| # | Publish Date | Permalink | Format (`POV iMessage` / `Dramatic Twist`) | Duration (18–26s) | Visual Source (Native iOS capture / local studio export + Pexels/Mixkit) | `is_ai_generated` | Unique Caption Verified | Share/Save CTA | Opening Line (Verbatim) | 3s Skip Rate | Views | Shares | Saves |
|---:|---|---|---|---|---|---|---|---|---|---:|---:|---:|---:|
| 1 | 2026-12-29 | https://www.instagram.com/reel/DhjGnRExVQy/ | AI Reel (`18064843673799503`, Guardrail Audit: 4/6 Failed) | — | AI-generated (unapproved) | Yes | [x] Yes | Missing (no Share/Save CTA; no HTTPS `/quiz/` UTM) | Letting the sibling group chat fight over a gift card is honestly my favorite sport. | 55.9% | 75 | 0 | 1 |
| 2 | 2026-12-31 | https://www.instagram.com/reel/DhoECsDROTh/ | AI Reel (`18493914244113816`, Guardrail Audit: 4/6 Failed) | — | AI-generated (unapproved) | Yes | [x] Yes | Missing (no Share/Save CTA; no HTTPS `/quiz/` UTM) | 14 Zoom calls deep and Ava still got her roses and peruvian lilies on time. 🌹 | 68.2% | 23 | 0 | 0 |
| 3 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _Native iOS capture / local studio export + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |
| 4 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _Native iOS capture / local studio export + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |
| 5 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _Native iOS capture / local studio export + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |
| 6 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _Native iOS capture / local studio export + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |
| 7 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _Native iOS capture / local studio export + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |
| 8 | _YYYY-MM-DD_ | _pending_ | _POV iMessage / Dramatic Twist_ | _18–26s_ | _Native iOS capture / local studio export + Pexels/Mixkit_ | _No_ | _[ ] Yes_ | _Share / Save + yearly.click_ | _TBD_ | _—_ | _—_ | _—_ | _—_ |

---

## 6. Bio Website HTTPS UTM Update & Reel Caption UTM Templates

*See also [`internal-docs/product-marketing-context.md`](../internal-docs/product-marketing-context.md#instagram-bio-link--reel-caption-https-utm-templates) for full attribution details.*

### Profile Bio Website Update (Manual — Graph API is Read-Only)
- **Replace:** `http://Yearly.click`
- **With:** `https://yearly.click/quiz/?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel`
- [ ] Updated `@yearly.click` bio website in the Instagram app to the HTTPS UTM quiz URL above.
- [ ] Verified mobile bio tap opens `https://yearly.click/quiz/` over HTTPS with UTMs stored in `sessionStorage` and attached to `quiz_start` / store CTA `gtag` events.

### Standard Reel UTM Template
- **Quiz link:** `https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>` (optional `&utm_content=<variant>`)
- **Homepage link (shows mobile quiz handoff banner on viewports `< 640px`):** `https://yearly.click/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>`
- [ ] Every new Reel caption, Story link sticker, or DM auto-reply uses `https://` and includes `utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>`.

---

## 7. Daily CI Live Verification & GitHub Secrets Provisioning

Scheduled (`0 14 * * *` UTC) and manually dispatched (`workflow_dispatch`) runs of `.github/workflows/instagram-hygiene.yml` invoke `npm run verify:instagram -- --require-live` to fetch **100% of public `@yearly.click` Reels** via Instagram Graph API cursor pagination and enforce all 8 live guardrails (`live_website`, `live_media_count`, `live_dormancy`, `live_unique_caption`, `live_ai_generated`, `live_share_save_cta`, `live_quiz_utm`, and `live_registry_logged`). Pull request runs remain static-only via `--pr-gate` so branch and fork PRs never require secrets.

### Required GitHub Actions Repository Secrets

Configure both secrets in **GitHub → `shahakz11/yearly-app` → Settings → Secrets and variables → Actions → New repository secret**:

| Secret Name | Value / Scope | Rotation & Notes |
|---|---|---|
| `IG_ACCESS_TOKEN` | Long-lived **read-only** Instagram Graph API access token scoped to `@yearly.click` (`instagram_basic`, `instagram_manage_insights`) | Valid for **60 days**; refresh and update the secret before expiration so daily CI does not fail with HTTP 401/190. |
| `IG_ACCOUNT_ID` | `29356148547383983` | Static Instagram Business Account ID for `@yearly.click`. |

### Step-by-Step Provisioning Procedure

1. **Generate a short-lived read-only token** in the Meta Developers App linked to `@yearly.click` (Graph API Explorer or Instagram Business Login) with read-only permissions (`instagram_basic`, `instagram_manage_insights`). Do **not** grant publishing/write scopes.
2. **Exchange for a 60-day long-lived token** via Meta's token exchange endpoint (`GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=<APP_SECRET>&access_token=<SHORT_LIVED_TOKEN>` or Facebook Graph `oauth/access_token` with `grant_type=fb_exchange_token`).
3. **Store both repository secrets** in GitHub Actions:
   - `IG_ACCESS_TOKEN` = `<long-lived token>`
   - `IG_ACCOUNT_ID` = `29356148547383983`
4. **Verify locally (without committing or printing the token):**
   ```bash
   IG_ACCESS_TOKEN="<token>" IG_ACCOUNT_ID="29356148547383983" npm run verify:instagram -- --require-live
   ```
5. **Verify in GitHub Actions:** Trigger **Actions → Instagram Hygiene Check → Run workflow** (`workflow_dispatch`) and confirm the step summary reports all 8 live Graph API checks executing across all public Reels.

### Security Guardrails
- **Never commit** `IG_ACCESS_TOKEN` to git, `.env`, or workflow files.
- **Never echo or log** `IG_ACCESS_TOKEN` values in GitHub Actions stdout, stderr, or `$GITHUB_STEP_SUMMARY`.
- **Keep PR gates secret-free:** `.github/workflows/instagram-hygiene.yml` passes empty `IG_*` env vars and runs `--pr-gate` on `pull_request` events.


