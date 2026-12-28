# Yearly Legal & Regulatory Compliance Roadmap

**App Name:** Yearly (Google Chrome™ Extension & Google Workspace™ Calendar Add-on)  
**Target Market:** Global (US, EU/UK, Canada, LATAM, APAC)  
**Key Regulatory Frameworks:** Google API Services User Data Policy, Chrome Web Store Developer Policies, GDPR / UK DPA, CCPA / CPRA, FTC Endorsement Guides (16 CFR Part 255).

---

## 1. Core Compliance Checklist & Status

### A. Google Workspace™ Marketplace & Chrome Web Store Gateways
| Requirement | Status | Action Item |
| :--- | :---: | :--- |
| **Google Limited Use Disclosure** | ✅ Published | Published verbatim Google Limited Use wording on `https://yearly.click/privacy.html`. |
| **OAuth Scope Justification** | ✅ Documented | Prepared least-privilege rationale for active scopes (`calendar.addons.current.event.read/write`, `calendar.addons.execute`, `calendar.events`, `calendar`, `userinfo.email`, `userinfo.profile`, `script.external_request`, `script.scriptapp`). |
| **Chrome Web Store Single Purpose** | ✅ Passed | Extension strictly enhances calendar workflows with gifting cues and links. |
| **Host Permissions Justification** | ✅ Passed | Permissions confined to `calendar.google.com` and `script.google.com`. |
| **Public Support & Contact Email** | ✅ Active | Dedicated support email configured (`support@yearly.click`) and listed on `https://yearly.click/support.html`. |

---

### B. Privacy & Data Protection (GDPR / CCPA)
- **Local / User-Owned Data Paradigm**: Yearly operates predominantly on-device (Chrome MV3) and within the user's private Google Apps Script environment using user-scoped properties (`PropertiesService.getUserProperties()`) with a Zero-Centralized-Database architecture.
- **No Third-Party Data Selling**: Explicitly declare that no calendar data or recipient names are sold, rented, or transferred to third-party data brokers.
- **AI Processing (Gemini API)**: Disclose that if AI greeting personalization is enabled, event titles/recipient names may be sent to Google Generative Language API without using customer data for model training (per Google Cloud terms).

---

### C. Commercial, FTC & Affiliate Disclosures
- **FTC 16 CFR Part 255**: Clear and conspicuous disclosure must be presented wherever affiliate gift links (Amazon, Starbucks, DoorDash, Target, FloristOne) are rendered.
- **Third-Party Trademark Disclaimer**: Must include notice that Google Workspace™, Google Calendar™, and Google Chrome™ are trademarks of Google LLC, and that Amazon, Starbucks, Target, DoorDash, FloristOne, and WhatsApp are trademarks of their respective owners and do not endorse or sponsor Yearly.
- **WhatsApp Direct Deep Links**: Verify that WhatsApp messages are generated client-side via `https://api.whatsapp.com/send` and dispatched solely by user manual confirmation (100% user-initiated).

---

## 2. Immediate Action Plan

1. **Host Legal Documents Publicly**:
   - Hosted live at [Privacy Policy](https://yearly.click/privacy.html) and [Terms of Service](https://yearly.click/terms.html) on the official Yearly domain (`https://yearly.click/`).
2. **Submit to Google Cloud Console OAuth Consent Screen**:
   - Add App Logo, Privacy Policy URL (`https://yearly.click/privacy.html`), Terms of Service URL (`https://yearly.click/terms.html`), and authorized domain (`yearly.click`).
   - Provide the demo video and scope explanations for verification.
3. **Include In-App Links**:
   - Link to `https://yearly.click/privacy.html` and `https://yearly.click/terms.html` inside the Chrome extension `popup.html` / settings drawer and the Google Apps Script Add-on footer.
