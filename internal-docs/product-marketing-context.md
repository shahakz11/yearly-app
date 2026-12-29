# Product Marketing Context: Yearly (Auto-gifter)

*Last updated: 2026-10-07*

## Product Overview
**One-liner:** Never miss a milestone. Thoughtful gifts and flowers in one click, right from your calendar.
**What it does:** Yearly automatically scans your calendar for upcoming birthdays, anniversaries, and family milestones, detects the event context, and lets you send curated, fresh flowers or gifts instantly with 1-click checkout before panic or forgetfulness sets in.
**Product category:** Automated Gifting / Relationship Management / Calendar Add-on
**Product type:** Google Workspace Add-on / Browser Extension / Gifting Utility
**Business model:** Free user tool with ~15–20% affiliate margin per bouquet/gift delivery via FloristOne.

---

## Target Audience
**Target companies / segments:** B2C consumers, busy professionals, husbands/partners, adult siblings managing family events.
**Decision-makers:** Busy individuals who value their relationships but suffer from cognitive overload, forgetfulness ("שכחנות"), or procrastination ("עצלנות").
**Primary use case:** Zero-friction milestone rescue — sending gifts and flowers in seconds without leaving calendar/chat or stressing over gift shopping.
**Jobs to be done:**
- *JTBD 1:* Protect me from the guilt, embarrassment, and relationship disaster of forgetting a spouse's anniversary or birthday.
- *JTBD 2:* Make me look like a hyper-thoughtful, organized partner/child/sibling with 5 seconds of total effort.
- *JTBD 3:* Relieve the cognitive burden of tracking family dates, selecting floral arrangements, finding reliable delivery shops, and typing addresses.
**Use cases:**
- *Anniversary Lifesaver:* Wife drops a subtle hint; notification triggers 1-click rose delivery before a disastrous "What's on Tuesday?" response is sent.
- *Sibling MVP:* Family chat panics about parents' anniversary; one sibling taps once and replies "It's handled."
- *Surprise Innocence:* Unexpected floral delivery arrives at the doorstep, transforming panic or false suspicion into romantic admiration.

---

## Personas
| Persona | Cares about | Challenge | Value we promise |
|---|---|---|---|
| **The Well-Meaning Forgetful Partner ("Derek")** | Keeping partner happy, peace of mind, avoiding doghouse | ADHD/busy schedule, forgets exact dates, hates tedious checkout | Automatic calendar detection + 1-click rescue to look like a romance legend |
| **The Busy Sibling / Family Coordinator** | Family harmony, sharing the load, quick execution | Zero time to browse flower shops or coordinate group gifts | Instant bouquet dispatch in under 10 seconds |
| **The Low-Effort Romantic** | High relationship ROI, effortless thoughtfulness ("עצלנות חכמה") | Overwhelmed by endless gift choices and multi-step forms | 3 curated high-rated options pre-loaded for same-day/scheduled delivery |

---

## Problems & Pain Points
**Core problem:** People deeply care about their partners and families, but human memory fails ("שכחנות"), schedules get hectic, and the friction of ordering gifts leads to procrastination ("עצלנות") and forgotten milestones.
**Why alternatives fall short:**
- *Standard calendar reminders:* Only tell you it's an anniversary; they don't solve the gift buying, leaving you frantically googling local florists 2 hours before dinner.
- *Traditional flower websites:* Overwhelming 50-page catalogs, surprise \$25 delivery fees at step 5, tedious 10-field address forms.
- *Personal assistants:* Expensive and invasive.
**What it costs them:** Ruined anniversaries, emotional distance, guilt, awkward family chats, emergency \$150 grocery store wilted roses.
**Emotional tension:** Panic ("Oh crap, today is the 12th?!"), guilt, fear of disappointing loved ones, feeling like a bad partner.

---

## Competitive Landscape
- **Direct:** Traditional Florist delivery sites (1-800-Flowers, ProFlowers, Bouqs) — fall short because they require proactive planning, complex search, and tedious checkout friction.
- **Secondary:** Calendar alerts & To-Do apps (Apple Reminders, Todoist, Google Calendar alerts) — fall short because they create a task instead of completing the task.
- **Indirect:** Emergency grocery runs, last-minute gift cards — fall short because they feel impersonal and low-effort.

---

## Differentiation
**Key differentiators:**
- Calendar-native awareness: Detects events right where your schedule lives.
- Frictionless 1-Click checkout: Curated top-performing arrangements pre-loaded.
- "Saved at the buzzer" speed: Zero cognitive fatigue, under 10 seconds from reminder to confirmed order.
**Why customers choose us:** We turn pure forgetfulness/laziness into effortless heroic thoughtfulness.

---

## Customer Language
**How they describe the problem (verbatim):**
- *"I had a mini heart attack when she asked about Tuesday."*
- *"I'm just so bad with dates, I swear I love her but my brain is full."*
- *"Every year my brother and I panic the night before mom's birthday."*
- *"שכחנות ועצלנות - I just want someone to do it for me."*

**How they describe us:**
- *"Lifesaver app."*
- *"The best relationship insurance I ever installed."*
- *"I ordered 50 roses while on a Zoom call without thinking twice."*

**Words to use:** Lifesaver, 1-click, relationship insurance, effortless, saved at the buzzer, zero effort hero, curated, doorstep magic.
**Words to avoid:** Complex, chores, planning ahead, corporate gifting, bulky, manual.

---

## Brand Voice
**Tone:** Witty, self-aware, highly relatable, cheeky, reassuring, modern.
**Style:** Punchy, dialogue-driven, visual storytelling, tension-and-relief pacing.
**Personality:** The savvy best friend who has your back and makes you look like a genius.

---

## Goals
**Business goal:** Rapid user acquisition of the Yearly Calendar Add-on & Chrome Extension via high-CTR viral short-form video ads.
**Conversion action:** Install Yearly Chrome / Google Workspace Add-on / Place 1-Click Gift Order.

---

## Instagram Bio Link & Reel Caption HTTPS UTM Templates

> **Privacy & Attribution Architecture:** All public `yearly.click` pages load `docs/assets/analytics.js`, which captures `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, and `utm_content` in `sessionStorage` only (zero tracking cookies, zero PII), forwards them across internal `yearly.click` navigation (including `/` ↔ `/quiz/`), and attaches them as event parameters on `gtag` calls (`AW-18531225974` / `G-2KK154DBE3`).

### 1. `@yearly.click` Instagram Bio Website Update Checklist
*(Manual execution required in the Instagram app because the Graph API is read-only for profile website updates.)*

- **Previous URL (cleartext, no attribution):** `http://Yearly.click`
- **Canonical HTTPS Bio URL:**
  ```text
  https://yearly.click/quiz/?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel
  ```
- **Verification Checklist:**
  - [ ] Open Instagram app → `@yearly.click` profile → **Edit profile** → **Links** → update external website URL to `https://yearly.click/quiz/?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel`.
  - [ ] Tap the updated bio link from a mobile device and confirm it loads over **HTTPS** directly into the 60-second Birthday Memory Quiz with zero mixed-content warnings.
  - [ ] Verify `sessionStorage.getItem('yearly_attribution_params')` contains `utm_source: "instagram"`, `utm_medium: "bio"`, and `utm_campaign: "quiz_funnel"`.
  - [ ] Confirm starting the quiz fires `quiz_start` with the Instagram UTM parameters attached and that navigating back to `https://yearly.click/` preserves the UTM query string.

### 2. Standard HTTPS UTM Parameter Schema

| Parameter | Bio Link Value | Reel / Campaign Value | Notes |
|---|---|---|---|
| `utm_source` | `instagram` | `instagram` | Always lowercase `instagram` |
| `utm_medium` | `bio` | `reel` | Use `bio` for profile bio, `reel` for Reel-specific links/DMs/Stories |
| `utm_campaign` | `quiz_funnel` | `<hook_slug>` | Lowercase `snake_case` campaign/hook identifier (e.g. `quiz_funnel`, `tuesday_trap`, `favorite_child`, `zoom_roses`) |
| `utm_content` *(optional)* | *(omit or variant)* | `<creative_variant>` | Differentiate A/B hook edits or caption variants (e.g. `v1_imessage`, `v2_twist`) |

### 3. Reusable HTTPS UTM URL Templates

- **Instagram Profile Bio (Default Mobile Conversion Flow):**
  ```text
  https://yearly.click/quiz/?utm_source=instagram&utm_medium=bio&utm_campaign=quiz_funnel
  ```
- **Instagram Reel → Mobile Quiz (Story Sticker / DM Auto-Reply / Pinned Campaign Link):**
  ```text
  https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>&utm_content=<variant>
  ```
- **Instagram Reel → Homepage (Desktop / General Mention with Mobile Handoff Banner):**
  ```text
  https://yearly.click/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>
  ```

### 4. Reusable Instagram Reel Caption CTA Templates

- **Standard Bio-Directed Reel Caption Footer (pairs with the HTTPS UTM bio link):**
  ```text
  Take the 60-second Birthday Memory Quiz at the link in bio (https://yearly.click/quiz/) to see if you're a Milestone Master or a 9 PM Scrambler.
  ```
- **Campaign-Tagged Caption / Pinned Comment / DM Template:**
  ```text
  Think you'd remember in time? Take the 60s Birthday Memory Quiz:
  https://yearly.click/quiz/?utm_source=instagram&utm_medium=reel&utm_campaign=<hook_slug>
  ```
- **Guardrails:**
  - Always use `https://` — never `http://Yearly.click` or bare unencrypted URLs.
  - Keep `<hook_slug>` strictly lowercase alphanumeric + underscores (`[a-z0-9_]+`) so GA4 campaign reports stay clean.
  - Cross-check [`marketing-kit/instagram-reels-caption-registry.md`](../marketing-kit/instagram-reels-caption-registry.md) before publishing to guarantee zero verbatim caption reuse.

