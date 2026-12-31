# Yearly: Google Ads Production Campaign Kit ($15/Week Budget)

> **Product:** Yearly ("Yearly - Google Calendar Assistant")  
> **Website:** [yearly.click](https://yearly.click)  
> **Target Audience:** Desktop/Laptop Google Calendar users in the United States and Canada  
> **Budget Allocation:** $15.00/week ($2.15/day)  
> **Core Objective:** Frictionless user acquisition for the Yearly Chrome Extension & Google Workspace Add-on, plus curated floral gifting via FloristOne.

---

## 1. Campaign Architecture & Exact Settings

Operating Google Ads on a hyper-lean budget of **$2.15/day** ($15.00/week) requires a strict "air-tight" defense. A single accidental click on a mobile game or display banner can waste 50% of your daily spend. Every setting below has been calibrated to eliminate wasted spend.

### Campaign Specification Sheet

| Setting | Value | Strategic Rationale |
|:---|:---|:---|
| **Campaign Name** | `Yearly - Search - Desktop US CA` | Consistent naming convention (`Product_Channel_Device_Geo`) |
| **Campaign Type** | **Search** (Expert Mode) | Captures high-intent active demand without passive display burn |
| **Daily Budget** | **$2.15 / day** ($15.05 / week) | Strict adherence to the $15/week testing budget |
| **Bidding Strategy** | **Maximize Clicks** | Gathers click volume & algorithmic baseline data without restrictive tCPA caps that stall low budgets |
| **Maximum CPC Bid Limit** | **$0.85** | Protects the $2.15/day budget from single-click spikes under Maximize Clicks while allowing natural clearing prices ($0.35–$0.70) |
| **Networks** | **Google Search Network ONLY** | **CRITICAL:** Uncheck *Include Google search partners* AND uncheck *Include Google Display Network* |
| **Locations** | **United States**, **Canada** | Primary high-purchasing power desktop Google Calendar markets |
| **Location Options** | **Presence: People in or regularly in your targeted locations** | **CRITICAL:** Do NOT select "Presence or interest" (which wastes budget on international clicks) |
| **Languages** | **English** | Prevents non-English traffic misclicks |
| **Devices** | **Desktop / Computers Only** | Mobile phones: **-100%**, Tablets: **-100%**, Computers: **+0%** (Chrome Extension target) |
| **Ad Rotation** | **Optimize: Prefer best performing ads** | Allows Google machine learning to test headline/description RSA combinations |
| **Final URL suffix** | `utm_source=google&utm_medium=cpc&utm_campaign=yearly_search_desktop_us_ca&utm_content={adgroupid}&utm_term={keyword}` | Preserves GA4 UTM attribution and ValueTrack parameters across all ads and sitelinks (matches `marketing-kit/google-ads-import.csv`) |
| **Conversion Tracking** | `AW-18531225974/JaYtCLP6lKYdEPaisIRF` | Verified Google Ads conversion action fired by `docs/assets/analytics.js` on outbound Chrome Web Store & Workspace Marketplace CTA clicks |
| **Initial Status / Start** | **Paused on import** (Enable after QA) | Import paused so you can verify device exclusions (-100% mobile/tablet), networks, negatives, UTM suffix, and conversion tracking before spending |
| **Ad Schedule** | **All days, 24 hours** (or 6:00 AM – 11:00 PM EST) | Keeps pacing steady across 7 days |

---

## 2. Ad Group 1: "Birthday & Anniversary Reminders"

### Strategic Positioning
Targeting users who suffer from milestone forgetfulness, cognitive overload, or are proactively searching for ways to automate birthday and anniversary notifications in Google Calendar.

* **Landing Page:** `https://yearly.click/google-calendar-birthday-reminders/`
* **Secondary Guide (Emotional Trigger Queries):** `https://yearly.click/how-to-never-forget-birthdays/`
* **Display Path 1:** `Calendar` (8/15 chars)
* **Display Path 2:** `Reminders` (9/15 chars)

### Keywords Portfolio

#### Exact Match Keywords (`[keyword]`)
*Intent: Direct, laser-focused search queries looking for calendar milestone tools.*
```text
[google calendar birthday reminders]
[birthday reminder google calendar]
[google calendar anniversary reminder]
[anniversary reminder google calendar]
[google calendar birthday assistant]
[birthday reminders chrome extension]
[calendar birthday reminder tool]
[google calendar milestone alerts]
[birthday reminder add on google calendar]
[remember birthdays and anniversaries]
```

#### Phrase Match Keywords (`"keyword"`)
*Intent: High-relevance variations without Exact-match duplication.*
```text
"chrome extension birthday reminder"
"google calendar birthday alert"
"google calendar birthday extension"
"birthday reminder for google calendar"
"anniversary reminder chrome"
"google workspace birthday reminder"
"app to remember birthdays and anniversaries"
```

---

### Responsive Search Ad (RSA 1)

Every headline and description below has been strictly validated to be **≤ 30 characters** (headlines) and **≤ 90 characters** (descriptions).

#### 15 Unique Headlines

| # | Headline Text | Character Count | Category / Angle |
|:--|:---|:---:|:---|
| 1 | `Never Miss a Birthday` | 21 / 30 | Benefit |
| 2 | `Google Calendar Assistant` | 25 / 30 | Keyword-Focused |
| 3 | `Anniversary Reminder Chrome` | 27 / 30 | Keyword-Focused |
| 4 | `Never Forget Anniversaries` | 26 / 30 | Benefit |
| 5 | `Free Chrome Extension` | 21 / 30 | Offer / Low Friction |
| 6 | `14, 7, 3 & 1-Day Alerts` | 23 / 30 | Specific Feature |
| 7 | `Syncs With Google Calendar` | 26 / 30 | Keyword / Integration |
| 8 | `Missed Another Birthday?` | 24 / 30 | Emotional Hook / Problem |
| 9 | `Auto Milestone Reminders` | 24 / 30 | Feature |
| 10 | `Quick Google Calendar Setup` | 27 / 30 | CTA |
| 11 | `Free Google Calendar Add-On` | 27 / 30 | Offer / Integration |
| 12 | `Smart Milestone Alerts` | 22 / 30 | Benefit |
| 13 | `Relationship Lifesaver` | 22 / 30 | Social Proof / Emotional |
| 14 | `Add to Google Calendar Free` | 27 / 30 | CTA |
| 15 | `Birthday Tracker for Chrome` | 27 / 30 | Keyword-Focused |

#### 4 Descriptions

| # | Description Text | Character Count | Strategy |
|:--|:---|:---:|:---|
| 1 | `7 & 3-day default alerts in Google Calendar, plus 14d, 1d & same-day reminder options.` | 86 / 90 | Benefit & Problem Solution |
| 2 | `Detects birthdays & milestones in your calendar. Free Chrome extension & Workspace add-on.` | 90 / 90 | Feature Clarity & Surfaces |
| 3 | `Stop stressing over forgotten dates. Gentle milestone reminders directly in your calendar.` | 90 / 90 | Emotional Relief & Peace of Mind |
| 4 | `Install the free Chrome extension or Google Workspace Add-on. Add Yearly free today!` | 84 / 90 | Low-Friction Call-to-Action |

---

## 3. Ad Group 2: "Gifting From Calendar"

### Strategic Positioning
Targeting high-commercial-intent desktop users who want to browse curated flowers, roses, and plants directly from Google Calendar and open a pre-loaded FloristOne cart for local US and Canada florist delivery.

* **Landing Page:** `https://yearly.click/send-flowers-from-google-calendar/`
* **Display Path 1:** `Calendar` (8/15 chars)
* **Display Path 2:** `Gifting` (7/15 chars)

### Keywords Portfolio

#### Exact Match Keywords (`[keyword]`)
```text
[send flowers from google calendar]
[google calendar flower delivery]
[send gifts from google calendar]
[calendar gifting extension]
[google calendar gift delivery]
[send birthday flowers from calendar]
[order flowers google calendar]
[calendar flower delivery]
[1 click flower delivery google calendar]
```

#### Phrase Match Keywords (`"keyword"`)
```text
"send flowers from calendar"
"order flowers from calendar"
"google calendar gifting"
"chrome extension send flowers"
"birthday flowers google calendar"
"anniversary flowers google calendar"
```

---

### Responsive Search Ad (RSA 2)

#### 15 Unique Headlines

| # | Headline Text | Character Count | Category / Angle |
|:--|:---|:---:|:---|
| 1 | `Send Flowers From Calendar` | 26 / 30 | Keyword-Focused |
| 2 | `1-Click Calendar Gifting` | 24 / 30 | Benefit / Speed |
| 3 | `Google Calendar Flower Gift` | 27 / 30 | Keyword-Focused |
| 4 | `Fresh Florist Delivery US/CA` | 28 / 30 | Trust / Geo Relevance |
| 5 | `Pre-Loaded FloristOne Cart` | 26 / 30 | Benefit / Pre-Loaded Flow |
| 6 | `Curated Bouquets & Plants` | 25 / 30 | Product Offering |
| 7 | `Never Forget to Send Flowers` | 28 / 30 | Emotional / Relief |
| 8 | `Direct FloristOne Checkout` | 26 / 30 | Transparent Checkout Flow |
| 9 | `Last Minute Flower Delivery` | 27 / 30 | Urgency / Rescue |
| 10 | `Add Yearly to Chrome Free` | 25 / 30 | CTA |
| 11 | `Fresh Local Florist Delivery` | 28 / 30 | Trust / Quality |
| 12 | `1-Click Milestone Delivery` | 26 / 30 | Benefit |
| 13 | `Fresh Anniversary Flowers` | 25 / 30 | Keyword / Milestone |
| 14 | `Curated FloristOne Bouquets` | 27 / 30 | Verified Product Offering |
| 15 | `Send Gifts From Your Schedule` | 29 / 30 | CTA / Benefit |

#### 4 Descriptions

| # | Description Text | Character Count | Strategy |
|:--|:--|:---:|:---|
| 1 | `Browse curated floral bouquets right in Google Calendar. Local US & CA florist delivery.` | 88 / 90 | Curated Catalog & Geo Relevance |
| 2 | `Detect birthdays & open a pre-loaded FloristOne cart. Add address & card note at checkout.` | 90 / 90 | Accurate Pre-Loaded Cart Flow |
| 3 | `Handcrafted bouquets by local US & Canadian florists. Same-day delivery available.` | 82 / 90 | Local Network & Delivery Reliability |
| 4 | `Free Chrome extension & Workspace app. Turn calendar events into thoughtful gifts today.` | 88 / 90 | CTA & Product Identity |

---

## 4. Master Negative Keywords List

> **Why Negative Keywords Are Mandatory on $2.15/Day:**  
> If an untargeted user clicks an ad searching for a free coloring page or an iPhone mobile app, that single click (\$0.70 – \$1.20) consumes 30% to 55% of the daily budget with zero chance of installing a desktop Chrome Extension.

### Categorized Defense Breakdown

1. **Mobile Devices & Operating Systems (Strict Desktop Gatekeeping):**  
   `android`, `android app`, `apk`, `iphone`, `iphone app`, `ios`, `ios app`, `ipad`, `mobile app`, `play store`, `google play`, `app store`, `samsung`, `cell phone`, `phone download`, `apk download`, `smartphone`, `smartwatch`, `apple watch`
2. **Free, DIY & Non-Commercial Intent:**  
   `free flowers`, `free bouquet`, `free flower delivery`, `free gifts`, `diy flowers`, `diy gifts`, `homemade gifts`, `homemade card`, `free printable`, `printable calendar`, `printable card`, `drawing`, `flower drawing`, `how to draw`, `coloring page`, `coloring sheets`, `clipart`, `flower clipart`, `vector`, `png`, `wallpaper`, `background`, `free download songs`, `lyrics`, `quotes for free`
3. **Generic Wishes, WhatsApp & E-Cards (Yearly supports 1-tap WhatsApp greeting links; these terms are blocked only to filter out non-calendar messaging spam and generic e-cards):**  
   `whatsapp`, `whatsapp status`, `whatsapp wishes`, `sms wishes`, `text messages`, `ecards`, `e-cards`, `free ecards`, `123greetings`, `blue mountain`, `greeting card messages`, `birthday poems`, `anniversary poems`, `funny memes`, `birthday meme`, `anniversary meme`, `gif`, `birthday gif`
4. **Food & Baking:**  
   `cake recipe`, `birthday cake recipes`, `how to bake`, `cupcake recipe`, `party snacks`, `dinner recipes`, `cocktail recipes`
5. **Party Supplies & Entertainment:**  
   `party ideas`, `party games`, `party decorations`, `decoration ideas`, `costume`, `party themes`, `venue rental`, `hire clown`, `magician`
6. **Irrelevant Gift Categories (Yearly focuses on FloristOne floral bouquets & plants):**  
   `gift card`, `amazon gift card`, `visa gift card`, `itunes gift card`, `starbucks card`, `perfume`, `cologne`, `jewelry`, `diamond ring`, `necklace`, `watch`, `t-shirt`, `mug`, `personalized mug`, `alcohol delivery`, `wine delivery`, `beer delivery`, `liquor store`
7. **Gardening, Botany & Wholesale Supply:**  
   `wholesale flowers`, `bulk flowers`, `flower seeds`, `how to plant`, `gardening`, `flower care`, `plant care`, `botanical garden`, `flower classification`, `species`, `fertilizer`, `soil`
8. **Employment & Jobs:**  
   `jobs`, `careers`, `florist salary`, `hiring`, `driver job`, `delivery driver job`, `internship`, `employment`
9. **Non-Google Calendar Platforms & Spreadsheets:**  
   `outlook plugin`, `yahoo calendar`, `paper calendar`, `wall calendar`, `desk calendar`, `excel calendar template`, `printable pdf calendar`, `apple calendar`, `icloud`, `mac calendar`, `outlook`, `microsoft calendar`, `notion`, `samsung calendar`, `teams`
10. **Unsupported Browsers & Mobile Terms:**  
    `safari`, `firefox`, `mobile`
11. **Non-US & Non-Canada Regions:**  
    `uk`, `london`, `australia`, `india`, `europe`, `germany`, `france`, `israel`
12. **Competing Florists & Retailers:**  
    `1800flowers`, `ftd`, `teleflora`, `proflowers`, `bouqs`, `costco`, `trader joes`, `walmart`, `etsy`, `amazon`
13. **Informational, Template & Code Terms:**  
    `python`, `github`, `api`, `script`, `apps script`, `spreadsheet`, `google sheets`, `csv`, `ics`, `ical`, `tutorial`, `youtube`, `reddit`, `how to add birthday in google calendar`

---

### Copy-Paste Negative Keywords Block
*Paste this block directly into Google Ads > Tools & Settings > Shared Library > Negative Keyword Lists (or Campaign Negative Keywords):*

```text
android
android app
apk
iphone
iphone app
ios
ios app
ipad
mobile app
play store
google play
app store
samsung
cell phone
phone download
apk download
smartphone
smartwatch
apple watch
free flowers
free bouquet
free flower delivery
free gifts
diy flowers
diy gifts
homemade gifts
homemade card
free printable
printable calendar
printable card
drawing
flower drawing
how to draw
coloring page
coloring sheets
clipart
flower clipart
vector
png
wallpaper
background
free download songs
lyrics
quotes for free
whatsapp
whatsapp status
whatsapp wishes
sms wishes
text messages
ecards
e-cards
free ecards
123greetings
blue mountain
greeting card messages
birthday poems
anniversary poems
funny memes
birthday meme
anniversary meme
gif
birthday gif
cake recipe
birthday cake recipes
how to bake
cupcake recipe
party snacks
dinner recipes
cocktail recipes
party ideas
party games
party decorations
decoration ideas
costume
party themes
venue rental
hire clown
magician
gift card
amazon gift card
visa gift card
itunes gift card
starbucks card
perfume
cologne
jewelry
diamond ring
necklace
watch
t-shirt
mug
personalized mug
alcohol delivery
wine delivery
beer delivery
liquor store
wholesale flowers
bulk flowers
flower seeds
how to plant
gardening
flower care
plant care
botanical garden
flower classification
species
fertilizer
soil
jobs
careers
florist salary
hiring
driver job
delivery driver job
internship
employment
outlook plugin
yahoo calendar
paper calendar
wall calendar
desk calendar
excel calendar template
printable pdf calendar
apple calendar
icloud
mac calendar
outlook
microsoft calendar
notion
samsung calendar
teams
safari
firefox
mobile
uk
london
australia
india
europe
germany
france
israel
1800flowers
ftd
teleflora
proflowers
bouqs
costco
trader joes
walmart
etsy
amazon
python
github
api
script
apps script
spreadsheet
google sheets
csv
ics
ical
tutorial
youtube
reddit
how to add birthday in google calendar
```

---

## 5. Ad Assets (Extensions) Configuration

Ad assets dramatically improve ad real estate on desktop search results, increasing Quality Score and CTR while lowering average CPC.

### Sitelink Assets (5 Complete Sitelinks)

All sitelinks strictly conform to:
* **Headline:** ≤ 25 characters
* **Description Line 1:** ≤ 35 characters
* **Description Line 2:** ≤ 35 characters

#### Sitelink 1: Birthday Reminder Alerts
* **Link Text:** `Birthday Reminder Alerts` (24 / 25 chars)
* **Description Line 1:** `14, 7, 3, 1-day & same-day alerts.` (34 / 35 chars)
* **Description Line 2:** `Free Chrome & Workspace add-on.` (31 / 35 chars)
* **Final URL:** `https://yearly.click/google-calendar-birthday-reminders/`

#### Sitelink 2: 1-Click Flower Gifting
* **Link Text:** `1-Click Flower Gifting` (22 / 25 chars)
* **Description Line 1:** `Curated bouquets from Calendar.` (31 / 35 chars)
* **Description Line 2:** `Local US & CA florist delivery.` (31 / 35 chars)
* **Final URL:** `https://yearly.click/send-flowers-from-google-calendar/`

#### Sitelink 3: Never Forget Birthdays
* **Link Text:** `Never Forget Birthdays` (22 / 25 chars)
* **Description Line 1:** `Simple system for busy schedules.` (33 / 35 chars)
* **Description Line 2:** `Stop missing key family dates.` (30 / 35 chars)
* **Final URL:** `https://yearly.click/how-to-never-forget-birthdays/`

#### Sitelink 4: Compare Yearly vs Others
* **Link Text:** `Compare Yearly vs Others` (24 / 25 chars)
* **Description Line 1:** `See how Yearly beats basic alerts.` (34 / 35 chars)
* **Description Line 2:** `Curated bouquets in your calendar.` (34 / 35 chars)
* **Final URL:** `https://yearly.click/yearly-vs-calendar-reminders-and-florists/`

#### Sitelink 5: Milestone Memory Quiz
* **Link Text:** `Milestone Memory Quiz` (21 / 25 chars)
* **Description Line 1:** `Test how well you remember dates.` (33 / 35 chars)
* **Description Line 2:** `Take the free 60-second quiz.` (29 / 35 chars)
* **Final URL:** `https://yearly.click/quiz/`

---

### Callout Assets (8 Callouts — Max 25 chars each)

1. `Free Chrome Extension` (21 / 25 chars)
2. `Google Calendar Native` (22 / 25 chars)
3. `Pre-Loaded Florist Cart` (23 / 25 chars)
4. `7 & 3-Day Default Alerts` (24 / 25 chars)
5. `Local US & CA Florists` (22 / 25 chars)
6. `Zero Spam or Ads` (16 / 25 chars)
7. `Free Workspace Add-On` (21 / 25 chars)
8. `Daily 24h Calendar Sync` (23 / 25 chars)

---

### Structured Snippets

* **Header:** `Services`
* **Values (Max 25 chars each):**
  1. `Birthday Reminders` (18 / 25 chars)
  2. `Anniversary Alerts` (18 / 25 chars)
  3. `Fresh Flower Gifting` (20 / 25 chars)
  4. `Curated Bouquets` (16 / 25 chars)
  5. `Fresh Roses & Plants` (20 / 25 chars)
  6. `Calendar Auto-Scan` (18 / 25 chars)

---

## 6. Step-by-Step Google Ads Setup Walkthrough (Bypassing Google's Traps)

Google's onboarding interface is designed to push advertisers into automated "Smart" modes and "Performance Max" campaigns that bleed small budgets on low-intent mobile gaming apps and display banners. Follow this exact walkthrough to guarantee a pristine, desktop-only Search campaign.

### Step 1: Switch to "Expert Mode" Immediately
1. Navigate to [ads.google.com](https://ads.google.com).
2. If Google prompts you with "What's your main advertising goal?" or attempts to set up a simplified campaign, scroll to the bottom or click the link that says:  
   **"Switch to Expert Mode"** (or "Are you a professional marketer? Switch to Expert Mode").
3. When prompted to create an account, select **"Create an account without a campaign"** first if you want to configure billing cleanly, or proceed to Step 2.

### Step 2: Choose Campaign Objective
1. Click **+ New Campaign**.
2. When asked to "Select the objective for your campaign", click the tile labeled:  
   **"Create a campaign without a goal's guidance"** *(Trap avoidance: Do NOT select "Brand awareness" or "Leads", which force Smart/PMax recommendations)*.
3. For campaign type, select **Search**.
4. Under "Select the results you want to get from this campaign", check **Website visits** and enter `https://yearly.click`.
5. Enter Campaign Name: `Yearly - Search - Desktop US CA`.
6. Click **Continue**.

### Step 3: Decline "Performance Max" & Bidding Setup
1. If Google shows a modal asking to "Upgrade to Performance Max" or "Try Performance Max", click **Decline / Keep Search**.
2. **Bidding:**
   * "What do you want to focus on?" -> Select **Clicks**.
   * Under "Set a maximum cost per click limit": Check the box and enter **$0.85** (matching the CSV import guardrail). This caps outlier clicks while letting exact/phrase matches clear naturally around \$0.40–\$0.70.
   * Customer Acquisition: Leave unchecked.
   * Click **Next**.

### Step 4: Disarm the Networks Traps (CRITICAL)
1. **Networks Section:** Google pre-checks both expansion networks. You MUST uncheck them:
   * ❌ **UNCHECK: "Include Google search partners"** *(Wastes money on low-intent partner portals)*.
   * ❌ **UNCHECK: "Include Google Display Network"** *(High burn rate on non-intent display banners)*.
   * Only **Google Search** should remain active!

### Step 5: Location Targeting & The "Presence" Trap
1. Select **"Enter another location"**.
2. Type and add:
   * **United States** (Country)
   * **Canada** (Country)
3. Click **Location options** (the dropdown below locations).
4. Under **Target:**
   * ❌ *Default (Danger):* "Presence or interest: People in, regularly in, or who've shown interest in your targeted locations"
   * ✅ **SELECT:** **"Presence: People in or regularly in your targeted locations"**  
   *(Prevents users outside US/Canada who search about US from consuming your clicks).*
5. **Languages:** English.
6. Click **Next**.

### Step 6: Enter Keywords & Build Responsive Search Ads
1. Copy the keywords for **Ad Group 1: Birthday & Anniversary Reminders** from Section 2 into the keyword box.
2. Enter Final URL: `https://yearly.click/google-calendar-birthday-reminders/`.
3. Display paths: `Calendar` / `Reminders`.
4. Paste the 15 Headlines and 4 Descriptions for RSA 1 from Section 2.
5. Create **Ad Group 2: Gifting From Calendar**, enter Final URL `https://yearly.click/send-flowers-from-google-calendar/`, paste its keywords, display paths (`Calendar` / `Gifting`), and RSA 2 copy.
6. Click **Next**.

### Step 7: Attach Ad Assets
1. Under **Assets**, add:
   * 5 Sitelinks (from Section 5)
   * 8 Callouts (from Section 5)
   * Structured Snippets (Services: Birthday Reminders, Anniversary Alerts, etc.)
2. Click **Next**.

### Step 8: Set the Daily Budget
1. Google will suggest budgets like \$20/day or \$50/day. Ignore all suggestions.
2. Select **"Set custom budget"**.
3. Enter: **$2.15**.
4. Note that Google will warn: *"Your budget is lower than recommended"*. This is normal for a targeted niche test. Proceed.
5. Click **Next** to review.
6. Click **Publish Campaign**, then immediately **Pause** the campaign (or import `marketing-kit/google-ads-import.csv`, which sets `Campaign Status` to `Paused`) until Steps 9–13 are verified.

---

### Step 9: The Device Exclusion Gate (-100% Mobile & Tablet Adjustment)
*Immediately after publishing, do NOT skip this step!*

1. In the left navigation menu, click **Campaigns** > select `Yearly - Search - Desktop US CA`.
2. Expand the left sub-menu and click **Devices** (under *Audiences & Demographics* or *More details*).
3. In the Devices table, locate:
   * **Mobile phones** -> Click the pencil icon in the *Bid adj.* column -> Select **Decrease** -> Enter **100%**.
   * **Tablets** -> Click the pencil icon in the *Bid adj.* column -> Select **Decrease** -> Enter **100%**.
   * **Computers** -> Keep at **0%** (or "--").
4. Click **Save**.  
   *Outcome: You are now 100% desktop-only. Not a single cent will be spent on phone searches.*

---

### Step 10: Turn OFF Auto-Applied Recommendations (The Stealth Google Trap)
*Google quietly opts new accounts into "Auto-apply recommendations", which allows Google's bot to broaden your match types, raise your budgets, or switch your bidding strategy.*

1. In the left menu, click **Recommendations**.
2. In the top right corner of the screen, click the **Auto-apply** icon (looks like a wand with a gear or sparkles).
3. Review the tabs: **Maintain your ads** and **Grow your business**.
4. **UNCHECK ALL BOXES**, specifically:
   * ❌ *Upgrade your keywords to broad match* (Must be OFF)
   * ❌ *Expand your reach with Google Search partners* (Must be OFF)
   * ❌ *Adjust your budgets* (Must be OFF)
   * ❌ *Use optimized targeting* (Must be OFF)
5. Click **Save**.

---

### Step 11: Add the Master Negative Keyword List
1. In the top toolbar, click **Tools & Settings** > **Shared Library** > **Negative keyword lists**.
2. Click the blue **+** button.
3. List Name: `Yearly Master Search Negatives`.
4. Copy the entire 166-term negative keywords list from **Section 4** and paste it directly into the box.
5. Click **Save**.
6. Select the checkbox next to `Yearly Master Search Negatives` > click **Apply to campaigns** > select `Yearly - Search - Desktop US CA` > click **Apply**.

---

### Step 12: Configure Campaign Final URL Suffix (GA4 UTM Attribution)
*Do not leave Final URLs bare during manual setup—configure the campaign-level suffix so GA4 and `docs/assets/analytics.js` capture every ad click's attribution.*

1. In the left navigation menu, click **Campaigns** > select `Yearly - Search - Desktop US CA` > click **Settings**.
2. Expand **Additional settings** > **Campaign URL options**.
3. In the **Final URL suffix** field, paste the exact value from `marketing-kit/google-ads-import.csv`:
   `utm_source=google&utm_medium=cpc&utm_campaign=yearly_search_desktop_us_ca&utm_content={adgroupid}&utm_term={keyword}`
4. Click **Test** to verify landing pages resolve cleanly with the UTM query parameters appended, then click **Save**.

---

### Step 13: Verify Google Ads Conversion Tracking Before Enabling Spend
*Confirm live conversion attribution end-to-end before turning on spend.*

1. In Google Ads, navigate to **Goals** > **Conversions** > **Summary** and verify that the conversion action `AW-18531225974/JaYtCLP6lKYdEPaisIRF` is active and included in the campaign's conversion goals.
2. Open a campaign landing page (for example, `https://yearly.click/google-calendar-birthday-reminders/?utm_source=google&utm_medium=cpc&utm_campaign=yearly_search_desktop_us_ca&utm_content=test&utm_term=test`) with Google Tag Assistant or Chrome DevTools Network tab open.
3. Click an outbound **Add to Chrome** or **Google Workspace Marketplace** CTA and verify that `docs/assets/analytics.js` fires a test conversion beacon to `AW-18531225974/JaYtCLP6lKYdEPaisIRF` with the inbound UTM parameters preserved.
4. Once Steps 9–13 are all verified, change the campaign status from **Paused** to **Enabled**.

---

## 7. Weekly Maintenance Playbook for a $15/Week Account

With a daily budget of \$2.15, managing the campaign takes **5 minutes twice a week**.

### Routine Schedule

| Day | Action | Steps |
|:---|:---|:---|
| **Wednesday** | **Search Terms Audit** | Go to **Keywords** > **Search terms**. Look at the actual queries triggered. If any irrelevant query slipped through (e.g., "birthday cake delivery nearby"), check the box and click **Add as negative keyword**. |
| **Sunday** | **Weekly Performance Review** | Check total spend for the week (target: \$15.00 ± \$0.50). Review CTR (healthy target: > 3.5%). Check impressions in Ad Group 1 vs. Ad Group 2. |

### Diagnostic Troubleshooting

* **Issue: 0 Impressions after 48 hours.**  
  *Cause:* Your Maximize Clicks bidding is calibrating, or search volume on exact keywords is temporarily low.  
  *Fix:* Verify that the campaign status is "Eligible" and the desktop bid adjustment is active. Ensure the phrase match keywords are active.
* **Issue: Daily budget spent too quickly (< 10:00 AM).**  
  *Cause:* A popular query is matching aggressively.  
  *Fix:* Review **Search terms**, add any broad terms as exact negative keywords, or set a temporary CPC bid limit of \$0.65 in Campaign Settings > Bidding.
* **Issue: High CTR but low extension installs.**  
  *Cause:* Landing page friction or messaging mismatch.  
  *Fix:* Ensure the landing page hero clearly highlights the "Add to Chrome" button and mentions "Desktop Google Calendar".

---

*Google Ads Campaign Pack generated and verified for Yearly (yearly.click).*
