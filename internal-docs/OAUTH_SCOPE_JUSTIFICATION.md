# Google OAuth Scopes Justification & Verification Document

**Google Cloud Project**: `yearly-app-prod-23354`  
**Project Number**: `729862306327`  
**Application Name**: Yearly  
**App Website**: https://yearly.click  
**Privacy Policy**: https://yearly.click/privacy.html  
**Terms of Service**: https://yearly.click/terms.html  

---

## 1. Executive Summary & Least-Privilege Commitment
Yearly is an intelligent celebration assistant and Google Workspace™ Calendar Add-on. It helps users never forget birthdays, anniversaries, and personal milestones by scanning upcoming calendar events, providing timely reminder notifications, and suggesting curated floral arrangements via FloristOne.

Yearly operates under a strict **Zero-Centralized-Database architecture**. No user calendar entries, personal notes, or email metadata are ever harvested, transferred, or stored on external databases. All user settings are saved exclusively in user-scoped properties (`PropertiesService.getUserProperties()`).

---

## 2. Granular OAuth Scopes Justification Table

| # | Requested OAuth Scope | Type | User-Facing Feature | Justification (Why Narrower Scopes Are Not Viable) |
|---|---|---|---|---|
| 1 | `https://www.googleapis.com/auth/calendar.addons.current.event.read` | Sensitive / Workspace Add-on | **Contextual Celebration Detection** | Required when a user opens an individual event in Google Calendar. The Add-on (`onCalendarEventOpen` in `gas/AddOn.js`) inspects the title and timestamp of that specific event to identify milestone keywords (e.g., "Sarah's Birthday", "Wedding Anniversary"). A narrower scope does not exist for reading the active event within a Workspace Add-on context. |
| 2 | `https://www.googleapis.com/auth/calendar.addons.current.event.write` | Sensitive / Workspace Add-on | **1-Click Celebration Enrichment** | When the user opens or enriches a celebration event, this permission allows the Add-on to update the event description with curated FloristOne bouquet recommendations (served from the bundled static catalog in `shared/CoreEngine.js` consumed by `gas/AddOn.js` and opened via `CardService.newOpenLink()`) and configure popup reminders. Narrower read-only scopes cannot write event descriptions or reminders. |
| 3 | `https://www.googleapis.com/auth/calendar.addons.execute` | Core / Workspace Add-on | **Workspace Add-on Execution & Sidebar UI** | Required by the Google Workspace Add-on runtime infrastructure to render contextual UI cards in the right sidebar of Google Calendar (`onCalendarHomepage` and `onCalendarEventOpen`). The Add-on cannot render or execute without this fundamental structural permission. |
| 4 | `https://www.googleapis.com/auth/calendar.events` | Sensitive / Calendar API | **Calendar Events Sync & Proactive Celebration Scanner** | Required by the Calendar Advanced Service (`Calendar.Events`) in `gas/AddOn.js` to scan upcoming calendar events across a 365-day Workspace scan window, enrich celebration descriptions, configure 11:00 AM popup reminders, bridge read-only holiday/observance events to the user's primary calendar, and run the weekly background scan (`autoSyncWeeklyTrigger`). Narrower scopes cannot both read upcoming events and write user-requested reminders or enrichment notes. |
| 5 | `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | Sensitive / Calendar API (Read-only) | **Secondary Calendar Discovery & Timezone Resolution** | Required by `Calendar.CalendarList.list()` (`gas/AddOn.js`) to discover secondary birthday and family calendars, and by `Calendar.CalendarList.get('primary')` (`gas/AddOn.js`, `gas/ReminderHelper.js`) to resolve the user's primary calendar timezone for accurate daytime reminder scheduling. Read-only access cannot modify calendar metadata or subscriptions; runtime diagnostics write exclusively to Google Cloud Logging with zero external network requests. |
| 6 | `https://www.googleapis.com/auth/script.scriptapp` | Non-sensitive / Apps Script | **Background Reminder Trigger Management** | Required by `ensureWeeklyTriggerInstalled()` in `gas/AddOn.js` to programmatically install and maintain the weekly background trigger (`autoSyncWeeklyTrigger`) that refreshes upcoming celebration reminders. |

---

## 3. Limited Use & Policy Compliance Declarations

- **Verbatim Limited Use Statement**: *"The use of raw or derived user data received from Workspace APIs will adhere to the Google User Data Policy, including the Limited Use requirements."*
- **No AI/ML Model Training**: User data and calendar metadata received through Google APIs are **never** used to develop, train, retrain, improve, or fine-tune generalized or foundation AI/ML models.
- **No Third-Party AI Data Transfer**: Google Workspace user data is never transferred to third-party services for AI model training or data broker services.
- **No Prohibited Use Cases**: Yearly does not engage in email sending, cold outreach, surveillance, credit scoring, or ad targeting.
- **Zero Authentication Blockers**: The application has no phone-number verification, paywalls, or gated credentials. Any standard Google user can install and run the Add-on directly within Google Calendar.
