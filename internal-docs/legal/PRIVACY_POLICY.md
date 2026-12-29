# Privacy Policy for Yearly

**Last Updated:** December 28, 2026  
**Effective Date:** December 28, 2026

---

## 1. Introduction

Yearly ("we", "our", or "us") provides a dual-surface celebration assistant consisting of a Google Workspace™ Calendar Add-on, a Chrome™ Extension, and our public informational website at `https://yearly.click` (collectively, the "Service"). We respect your privacy and are committed to protecting personal data.

This Privacy Policy explains what information we collect, how we process and protect it, and your rights under data protection laws including the General Data Protection Regulation (GDPR), the California Consumer Privacy Act / California Privacy Rights Act (CCPA/CPRA), and the Google API Services™ User Data Policy.

---

## 2. Google API Services™ User Data Policy Compliance (Limited Use Disclosure)

Yearly's use and transfer to any other app of information received from Google™ APIs will adhere to the **[Google API Services™ User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)**, including the Limited Use requirements.

- We only access Google Calendar™ data necessary to identify upcoming celebrations (such as birthdays, anniversaries, and milestones) and apply user-configured reminders.
- We do not transfer, sell, or disclose your Google Calendar™ data to third parties, except as strictly necessary to provide the user-facing functionality of the Service or comply with applicable law.
- We do not use Google™ user data for serving advertisements, including personalized, re-targeted, or interest-based advertising.
- We do not use Google™ user data to train, retrain, or fine-tune generalized AI or machine learning models.
- We do not allow humans to read your Google Calendar™ data unless we have obtained your affirmative agreement for specific messages (e.g., technical support), it is necessary for security purposes (such as investigating abuse), to comply with applicable law, or for the Service's internal operations where the data has been aggregated and anonymized.

---

## 3. Information We Process

### A. Information Processed Locally or In Your Workspace
- **Calendar Event Metadata**: Event titles (e.g., "Sarah's Birthday"), dates, and times to extract recipient names and milestone categories.
- **Extension Preferences & Local Diagnostics**: Preferences (such as default floral budget tier, UI dismissals, or demo mode) are stored via `chrome.storage.sync` or `localStorage`. Extension diagnostic logs are stored strictly locally in `chrome.storage.local` for manual JSON export only and are never automatically transmitted to external servers.
- **User-Scoped Workspace Properties & Cloud Logging**: Add-on reminder preferences (14d, 7d, 3d, 1d; defaulting to 7d and 3d) are stored in your private Google Account™ via `PropertiesService.getUserProperties()`. Runtime diagnostic logs are recorded solely in Google Cloud Logging (Stackdriver) within your Google Apps Script™ execution environment, with zero external webhook or email alert dispatches.

### B. Information We Do NOT Collect
- We do **not** collect passwords, payment card details, bank credentials, or government IDs.
- We do **not** operate centralized surveillance databases tracking your personal calendar schedules.
- We do **not** load third-party tracking pixels, advertising tags, or analytics scripts inside the Chrome™ Extension or Google Workspace™ Add-on, and we never send Google Calendar™ data to website analytics.

---

## 4. How We Use Information

We process information solely to:
1. Detect celebration milestones (birthdays, anniversaries, holidays) in your schedule and display curated FloristOne flower bouquet recommendations.
2. Build 1-tap WhatsApp HTTPS deep links (`https://api.whatsapp.com/send?text=...`) containing warm, locally generated template greetings for you to review and send manually.
3. Set customizable calendar reminder notifications (14d, 7d, 3d, and 1d before celebrations; defaulting to 7d and 3d), refreshed via a weekly 30-day calendar sync, and optionally enrich celebration descriptions with encrypted HTTPS FloristOne flower delivery links.
4. Format personalized greeting suggestions locally using built-in templates without sending calendar data to external generative AI APIs.

---

## 5. Data Sharing and Third-Party Services

We do not sell your personal data. We interact with the following third-party service providers solely to perform requested features:
- **Google Workspace™ & Google Cloud™**: Executes Google Apps Script™ code in Google's™ secure cloud container to inspect calendar items, update reminder alerts, and record structured runtime diagnostics in Google Cloud Logging (Stackdriver).
- **FloristOne**: When you click an HTTPS bouquet or cart link (`https://www.floristone.com`), you are directed to FloristOne's encrypted checkout gateway. FloristOne handles payment processing, fulfillment, and delivery across local florist networks. Yearly may receive an affiliate commission or referral fee at no extra cost to you (FTC 16 CFR Part 255).
- **Meta / WhatsApp**: When you click the WhatsApp share button, a client-side HTTPS deep link opens WhatsApp with pre-composed greeting text for your manual review and approval.
- **Google Ads & Google Analytics 4 with Consent Mode v2 (`gtag.js` / `AW-18531225974` / `G-2KK154DBE3`)**: Our public `yearly.click` web pages load `assets/analytics.js`, which initializes Google Consent Mode v2 defaults (`ad_storage`, `ad_user_data`, `ad_personalization`, and `analytics_storage`) to `denied` before loading `gtag.js` and provides an opt-in consent banner and preference toggle (persisted in `localStorage`) to measure aggregate page views, quiz interactions, and outbound store install clicks. This measurement runs exclusively on public `yearly.click` web pages — it never runs inside the Chrome™ Extension or Google Workspace™ Add-on and never receives Google Calendar™ or Workspace user data.

---

## 6. Data Retention and Storage

- **Local & User-Controlled Storage**: All calendar metadata and diagnostic logs processed by the Chrome™ Extension stay in your local browser session (`chrome.storage.local` / `chrome.storage.sync` / `localStorage`).
- **User-Scoped Google Workspace™ Storage**: Add-on preferences reside solely within your personal Google Account™ ecosystem via user-scoped Properties, and runtime diagnostics remain in Google Cloud Logging. You can reset these settings or uninstall the Add-on at any time.

---

## 7. Your Rights (GDPR & CCPA/CPRA)

Depending on your jurisdiction, you have the right to:
- **Access & Portability**: Inspect and export your local extension diagnostics or review your Google Calendar™ events directly.
- **Correction & Erasure**: Clear your local browser/extension storage and reset or uninstall the Add-on at will.
- **Revoke Permissions**: Revoke Yearly's Google Account™ permissions at any time via [Google Account Security Settings](https://myaccount.google.com/permissions).
- **Opt-Out of Sale / Sharing**: We do not sell or share personal data for cross-context behavioral advertising.

---

## 8. Security

We implement technical and organizational security controls:
- All communication between your client and external services, including all outbound FloristOne links, occurs exclusively over TLS 1.3 encrypted HTTPS.
- OAuth 2.0 least-privilege scoping is enforced.
- Execution logic runs in sandboxed browser content scripts and Google Apps Script™ V8 runtimes.
- Zero third-party tracking pixels, advertising tags, or analytics scripts run inside the Chrome™ Extension or Google Workspace™ Add-on. Separately, our public `yearly.click` web pages use opt-in Google Consent Mode v2 analytics (`G-2KK154DBE3` and `AW-18531225974` via `gtag.js`, defaulting to `denied` until accepted) strictly for aggregate website and campaign measurement, completely isolated from Google Calendar™ data and personal information.
- Diagnostic logs stay strictly local (`chrome.storage.local` or Google Cloud Logging) with zero automatic external error POSTs, webhook dispatches, or email alerts.

---

## 9. Contact Us

If you have questions, privacy concerns, or requests regarding this Privacy Policy:
- **Email:** `support@yearly.click`
- **Website:** `https://yearly.click`
