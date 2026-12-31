# Yearly (Auto-gifter) — Creative Strategy, Video Scripts & AI Toolchain

*A complete execution playbook for high-converting short-form video ads (TikTok, Reels, YouTube Shorts).*

---

## 1. Marketing Psychology & Mental Models (Scored via PLFS)

```
Formula: PLFS = (Leverage + Fit + Speed + Ethics) − Implementation Cost  [Range: -5 to +15]
```

### Model 1: Loss Aversion & Regret Minimization
- **PLFS:** `+14` (High-confidence lever — Apply immediately)
- **Why it works:** The psychological pain of forgetting an anniversary or looking like an uncaring partner is 2.5x more intense than the pleasure of buying flowers. "Saving yourself from disaster" drives instant impulsive downloads.
- **Behavior targeted:** Immediate app installation and calendar permission grant.
- **Where to apply:** Hook & opening scene tension (the moment of near-disaster).
- **Ethical guardrail:** Keep the tone humorous and relatable, not toxic or manipulative.

### Model 2: Friction Elimination & The Default Effect
- **PLFS:** `+13` (High-confidence lever — Apply immediately)
- **Why it works:** Forgetfulness ("שכחנות") and low-effort procrastination ("עצלנות") cause people to delay until it's too late. When the solution is reduced from a 15-minute search chore to a Yearly Google Calendar reminder (across the Chrome extension and the live Google Workspace Add-on at `https://workspace.google.com/marketplace/app/yearly/729862306327`, with 5 reminder lead times—`14d`, `7d`, `3d`, `1d`, and `Same day`—Alert Time defaulting to `11:00 AM`, and `Popup`, `Email`, or `Both` delivery channels) that opens a curated FloristOne cart (99 bouquets from `$79.95` to `$269.95` with `US/CA` vs `Global` and budget filters), resistance drops dramatically.
- **Behavior targeted:** Click reminder → open curated FloristOne cart and complete bouquet checkout.
- **Where to apply:** Mid-video product demo transition (Chrome extension / Google Workspace Add-on calendar alert → "Open FloristOne Cart" → Checkout complete).

### Model 3: Tension-and-Relief Comic Reversal (Twist Ending)
- **PLFS:** `+12` (High-confidence lever)
- **Why it works:** Brain dopamine spikes when a stressful social situation abruptly resolves into romantic delight. The contrast creates high watch time, comments, and shares.
- **Behavior targeted:** Viral engagement, social sharing, and high ad retention.
- **Where to apply:** The "Derek is cheating" storyline.

---

## 2. Growth & Marketing Ideas (Scored via MFS)

```
Formula: MFS = (Impact + Fit + Speed) − (Effort + Cost)  [Range: -7 to +13]
```

| Strategy / Format | Impact | Fit | Speed | Effort | Cost | MFS | Priority |
|---|---|---|---|---|---|---|---|
| **1. POV iMessage / Chat Replay Ads** | 5 | 5 | 5 | 2 | 1 | **+12** | **Do Now** |
| **2. Dramatic Storytime / Plot Twist Ads** | 5 | 5 | 4 | 2 | 1 | **+11** | **Do Now** |
| **3. Split-Screen "Panic vs Yearly Hero"** | 4 | 5 | 4 | 2 | 1 | **+10** | **Prioritize** |
| **4. Micro-Influencer / UGC Couple Re-enactments** | 4 | 4 | 3 | 3 | 2 | **+6** | **Phase 2** |

---

## 3. Non-AI Native Visual & Stock B-Roll Production Toolchain

> **Anti-AI-Label Guardrail:** 34 of the first 36 `@yearly.click` Reels carried Instagram's `is_ai_generated` label, which suppresses organic distribution. Standard Reels **must not** include AI-generated video clips (Kling AI, Runway, Luma, etc.) unless a deliberate creative test is explicitly logged in [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md).

You can produce authentic, non-AI 9:16 vertical Reels in **under 30 minutes** without hiring actors or triggering `is_ai_generated` flags by chaining these tools:

```
┌───────────────────────────┐     ┌────────────────────────┐     ┌──────────────────────────┐
│  1. Native Chat Capture   │     │  2. Voice & Sound FX   │     │  3. Real Stock B-Roll    │
│  - Native iOS capture     │     │  - Human VO (preferred)│     │  - Pexels Video (free)   │
│  - imessage-format-spec   │     │  - Apple iOS SFX pack  │     │  - Mixkit (free)         │
│  - Local studio export    │     │  - Doorbell / Bass SFX │     │  - Real flower delivery  │
└─────────────┬─────────────┘     └───────────┬────────────┘     └────────────┬─────────────┘
              │                               │                               │
              └───────────────────────►───────┴───────◄───────────────────────┘
                                              │
                               ┌──────────────▼─────────────┐
                               │  4. Video Assembly         │
                               │  - CapCut Desktop / Mobile │
                               │  - Auto Dynamic Captions   │
                               │  - Sound Sync & Fast Cuts  │
                               └──────────────┬─────────────┘
                                              ▼
                               ┌────────────────────────────┐
                               │  Export: 1080x1920 (9:16)  │
                               │  18–26s Standalone Reel    │
                               └────────────────────────────┘
```

### Tool Recommendations:
1. **Primary Visuals — Native iOS Capture or Local Studio Export (Required for Chat Replays):**
   - **Native iOS Screen Capture or Local Studio Export**: Record a real 9:16 native iOS Messages screen capture, or export a clean chat replay from an optional local (gitignored) studio build to avoid AI video artifacts.
   - **Visual Token Compliance:** Follow the exact native iOS visual tokens in [`marketing-kit/imessage-format-spec.md`](./imessage-format-spec.md) (`L7–L22`: `#000000` OLED canvas, `#26252a` / `#2b2a2f` received gray bubble, `#007aff` / `#0b84fe` sent iMessage blue, `#ffffff` primary text, `#8e8e93` meta text, `rgba(20, 20, 24, 0.85)` frosted bars, and `#bf5af2` / `#ff9f0a` / `#30d158` / `#ff375f` group sender colors).
2. **Real Stock B-Roll Repositories (Primary B-Roll — Non-AI):**
   - **Pexels Video / Mixkit**: Search `holding flowers`, `couple texting`, `happy surprise door`, `stressed at desk`, `flower delivery doorstep`. Real camera footage avoids `is_ai_generated` detection while keeping production fast and free.
3. **Voiceover & Sound Design:**
   - **Human Voiceover (Preferred for Reels)** or native silent text-with-SFX pacing (iOS keyboard clicks, `ios_sent.mp3`, `pop_notification.mp3`, `doorbell_chime.mp3`). Avoid synthetic AI video+voice bundles that trigger platform AI labels.
4. **Editing & Dynamic Subtitles:**
   - **CapCut (Desktop or Mobile)**: Auto-captions with bold yellow/white highlight animation, crisp 0–2s hook framing, and native SFX (`vine_boom.mp3`, `ios_sent.mp3`, `pop_notification.mp3`).
5. **AI Video Generators (Logged Creative Tests Only — Disabled for Standard Reels):**
   - Tools like Kling AI, Runway Gen-3, or Luma Dream Machine are **excluded from standard Reels** because they trigger Instagram's `is_ai_generated` flag. Only use them if a deliberate A/B creative test is logged in [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md) with a clear hypothesis and test tag.

---

## 4. Production-Ready Storyboards & Scripts

> **Standalone Reels Standard:** Every new `@yearly.click` Reel must be a **standalone, single-part story of 18–26 seconds** using one of the top-priority formats above (**POV iMessage / Chat Replay**, MFS `+12`, or **Dramatic Storytime / Plot Twist**, MFS `+11`). Every script must open with immediate tension in the **first 2 seconds** (`0:00–0:02`) and close with an **explicit share or save CTA tied to `yearly.click`**. Never publish a `[Part 1/N]` cliffhanger unless all subsequent parts are already edited and scheduled.

### Video 1: "The Tuesday Trap" (Husband Saved at the Buzzer)
- **Format:** POV iMessage / Chat Replay (MFS `+12`) — Standalone single-part
- **Concept:** Wife drops passive-aggressive bait; notification saves husband from catastrophic honest answer.
- **Target Audience:** Husbands, boyfriends, distracted partners.
- **Duration:** 18–22 seconds | **Ratio:** 9:16 Vertical

```
[0:00 - 0:02] THE 2-SECOND TENSION HOOK
Visual: Full-screen native iMessage conversation (native iOS capture or local studio export).
Audio: iOS receive ding (immediate frame-1 pop).
Wife: "I really don't feel like celebrating this Tuesday."

[0:02 - 0:04] THE NEAR-DISASTER
Visual: Gray typing bubble appears from Husband.
Husband types letter by letter: "what's on Tuesd..."

[0:04 - 0:08] THE INTERVENTION (The Pivot)
Audio: Loud distinct Notification Ding + subtle bass whoosh.
Visual: Yearly Google Calendar reminder slides in (works across Chrome and the live Google Workspace Add-on; 5 lead times—14d, 7d, 3d, 1d, Same day—with 7d & 3d defaults, 11:00 AM default Alert Time, and Popup, Email, or Both channels):
┌────────────────────────────────────────────────────────────────┐
│ 📅 GOOGLE CALENDAR • YEARLY (CHROME & WORKSPACE ADD-ON)        │
│ 💍 Wifey's 3rd Anniversary is in 3 Days (Tuesday)!             │
│ [ 💐 Open FloristOne Cart — True Romance Roses ($99.95) ]      │
└────────────────────────────────────────────────────────────────┘
Husband Voiceover (Whisper panic): "Oh sh*t... thank god."

[0:08 - 0:13] THE FLORISTONE CART RESCUE
Visual: Clicks [ Open FloristOne Cart — True Romance Roses ($99.95) ] to jump straight into FloristOne checkout and place the order.
Visual: Confirmation screen: "✅ FloristOne delivery scheduled for Tuesday morning".
Visual: Husband rapidly backspaces "what's on Tuesd..."
Visual: Husband types and sends: "Don't worry babe, I got you covered ❤️"

[0:13 - 0:20] THE PAYOFF & SHARE/SAVE CTA
Visual: Quick cut to real Pexels/Mixkit B-roll of wife opening door to a gorgeous bouquet, beaming with joy.
Voiceover: "Save this before your next anniversary—or send it to a friend who always forgets. Test your date memory at yearly.click/quiz and set up Yearly on Chrome or the Google Workspace Add-on."
On-Screen Graphic & CTA: "💾 Save this / 📤 Send to someone who forgets → yearly.click/quiz"
```

---

### Video 2: "The Sibling Savior" (Family Group Chat MVP)
- **Format:** POV iMessage / Chat Replay (MFS `+12`) — Standalone single-part
- **Concept:** Siblings scrambling in panic over parents' anniversary; brother completes the gift in 5 seconds without leaving bed.
- **Target Audience:** Adult children (22–45), siblings.
- **Duration:** 20–25 seconds | **Ratio:** 9:16 Vertical

```
[0:00 - 0:02] THE 2-SECOND TENSION HOOK (Group Panic)
Visual: Native iMessage group chat (native iOS capture or local studio export) titled "Sibling Survival Squad 👨‍👩‍👧‍👦".
Sister 1 (frame 1 pop): "Guys... mom and dad's 30th anniversary is TOMORROW."

[0:02 - 0:05] THE SCRAMBLE
Sister 2: "OMG I have 4 meetings back-to-back, I literally don't have time to order anything!"
Brother A: "I'm travelling today someone please handle it 🙏"

[0:05 - 0:11] THE CALENDAR REMINDER HERO
Visual: Real Pexels/Mixkit B-roll of Brother B at his laptop with coffee, cutting to the Yearly Google Calendar reminder across Chrome and the live Google Workspace Add-on (5 lead times: 14d, 7d, 3d, 1d, Same day; 11:00 AM default Alert Time; Popup, Email, or Both channels):
"🎉 Parents 30th Anniversary Soon • Curated High Style Bouquet ($99.95) ready on FloristOne"
Visual: Screen-recording shows clicking "Open FloristOne Cart" and completing checkout in under a minute.
Visual: FloristOne order confirmed for doorstep delivery.

[0:11 - 0:17] THE CHAT MIC-DROP
Visual: Cut back to the group chat.
Brother B types: "It's done. Fresh flowers arriving at their door tomorrow 10 AM. You each owe me $33."
Sister 1: "Wait how??? You're the best brother ever 😭"

[0:17 - 0:22] VALUE PROP & SHARE/SAVE CTA
Voiceover: "Send this to your sibling group chat right now—take the 60-second Milestone Memory Quiz at yearly.click/quiz and claim the favorite-child crown with Chrome or the Google Workspace Add-on."
CTA Button: "📤 Share with your sibling group chat • Take the quiz → yearly.click/quiz"
```

---

### Video 3: "Derek's Secret Charge" (The Romantic Plot Twist)
- **Format:** Dramatic Storytime / Plot Twist (MFS `+11`) — Standalone single-part
- **Concept:** Suspenseful drama format — wife thinks boyfriend is cheating over a flower shop charge until the twist reveal.
- **Target Audience:** Broad viral TikTok / Reels audience (high retention, gossip format).
- **Duration:** 22–26 seconds | **Ratio:** 9:16 Vertical

```
[0:00 - 0:02] THE 2-SECOND DRAMA HOOK (High Curiosity)
Visual: Split screen — Top: Real stock/selfie reaction clip / Bottom: Native iMessage bank alert & chat (native iOS capture or local studio export).
Audio / Voiceover (Emotional, fast-paced):
"I literally thought Derek was cheating on me when I saw a $99.95 flower shop charge..."

[0:02 - 0:06] THE ESCALATION
Voiceover: "...and I hadn't received a single flower all week."

[0:06 - 0:11] THE CONFRONTATION
Visual: Native iMessage text exchange with bestie.
Bestie: "Girl confront him right now he's so dead."
Voiceover: "I confronted him and he looked totally confused."
Text on screen: "I was literally packing my bags..."

[0:11 - 0:19] THE TWIST & REVEAL
Audio: Loud doorbell ring (`doorbell_chime.mp3`).
Visual: Real Pexels/Mixkit B-roll opening front door to a delivery person handing over a stunning bouquet of red roses with card.
Card reads: "Happy Anniversary my love. Best 4 years of my life."
Voiceover (Laughing & embarrassed): "Turns out Yearly reminded him in Google Calendar—across Chrome and the live Google Workspace Add-on—with customizable lead times and delivery channels, and linked him straight to a curated FloristOne cart so he never forgets."

[0:19 - 0:25] THE RECOMMENDATION & SHARE/SAVE CTA
Voiceover: "Send this to your partner right now—or save it before you end up in the doghouse. Take the Milestone Memory Quiz at yearly.click/quiz."
On-Screen Text: "Yearly: Google Calendar reminders (Chrome & live Google Workspace Add-on; 14d, 7d, 3d, 1d, Same day; 11:00 AM default Alert Time; Popup, Email, or Both) + 99 curated FloristOne bouquets ($79.95–$269.95) with US/CA vs Global & budget filters."
Bottom Sticky CTA: "📤 Send to your partner / 💾 Save for later → yearly.click/quiz"
```

---

## 5. Visual Asset Specifications & B-Roll Cue Sheet

| Asset Type | Specifications | Visual Style | Approved Non-AI Source |
|---|---|---|---|
| **Native iMessage Chat & Notification Overlay** | 9:16 `1080x1920`, OLED `#000000` canvas | Exact native iOS tokens from [`marketing-kit/imessage-format-spec.md`](./imessage-format-spec.md) (`L7–L22`) | Native iOS screen capture or local studio export |
| **Bouquet Unboxing & Delivery B-Roll** | 9:16 1080p, 30–60fps | Warm, authentic doorstep flower delivery & reaction shots | **Pexels Video** / **Mixkit** (`flower delivery surprise`, `holding flowers`, `couple texting`) |
| **Audio & SFX** | Clear stereo AAC | iOS keyboard clicks, notification dings, doorbell, light lo-fi bed | Freesound.org / CapCut sound library / human voiceover |

---

## 6. Pre-Publish Reels Guardrails Checklist (Mandatory Gate)

Every Reel published to `@yearly.click` **must pass all 6 checks below** (run `npm run validate:instagram:draft -- --duration <18-26> --visual-source "<source>" --caption "<caption text>"` locally first) before tapping **Share**. Maintain the companion registry in [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md) so historical captions and series state stay accurate.

- [ ] **1. Unique Caption Verified (Zero Verbatim Reuse):** Search [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md) for the draft's opening line and body. Confirm the caption is **100% unique** (never reuse any of the 36 historical captions verbatim, and vary both the opening hook and hashtag block).
- [ ] **2. Non-AI Visual Sourcing (No `is_ai_generated` Trigger):** Confirm primary visuals come from native iOS screen capture or a local studio export (adhering to [`marketing-kit/imessage-format-spec.md`](./imessage-format-spec.md) `L7–L22`) and are paired only with real stock B-roll from **Pexels** or **Mixkit** (or real camera footage). Do **not** include AI-generated video segments unless a deliberate creative test is logged in the registry. Confirm Instagram's "AI info" / `is_ai_generated` flag is **not** triggered.
- [ ] **3. First-2-Second Tension & 3-Second Skip Review:** Scrub `0:00–0:03` muted and with audio. Confirm frame 1 opens immediately on relational tension or a relatable chat hook (no slow fades, no logos, no filler intros). Target: **< 55% 3-second skip rate** (down from the 66.25% baseline).
- [ ] **4. Standalone Story Completion (18–26 Seconds):** Confirm runtime is **18–26 seconds**, follows a top-priority format (**POV iMessage Chat Replay** or **Dramatic Twist Storytime**), and resolves its complete narrative arc in **one single post**. **Hard guardrail:** Do **not** publish a `[Part 1/N]` cliffhanger unless every subsequent part is already edited and scheduled.
- [ ] **5. Explicit Share or Save CTA Tied to `yearly.click`:** Confirm both the ending visual/voiceover and caption include a concrete **share** ("Send this to your partner / sibling group chat") or **save** ("Save this before your next anniversary") prompt tied directly to `yearly.click`.
- [ ] **6. Post-Publish Registry Logging & Grid Hygiene:** Immediately after publishing, append the Reel's date, permalink, format, duration, visual source, and full caption to [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md). Never publish internal test posts (e.g., `"Test Yearly"`) to the public `@yearly.click` grid; if an error occurs, **Archive** (do not delete) the post immediately so analytics remain intact.

---

## 7. Next Steps & Execution Checklist
- [x] Product Marketing Context formulated and saved to `internal-docs/product-marketing-context.md`.
- [x] Scored psychological models and video growth strategies.
- [x] 3 standalone 18–26s viral script storyboards aligned with first-2s hooks and share/save CTAs.
- [x] Documented pre-publish Reels guardrails and logged all 36 historical `@yearly.click` captions in [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md).
- [ ] Execute the 16-Reel **Archive** sweep on `@yearly.click` in the Instagram app (2 stray posts + 14 redundant verbatim duplicate copies) using the runbook in [`marketing-kit/instagram-reels-caption-registry.md`](./instagram-reels-caption-registry.md).
- [ ] Publish the next 6 standalone non-AI Reels using native iOS capture or local studio export + Pexels/Mixkit B-roll and log their 3-second skip rate, views, shares, and saves in the registry.
