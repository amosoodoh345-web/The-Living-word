# LIFEOS — The Living Word

LIFEOS — The Living Word is a Scripture, devotional, spiritual growth, and community application. The existing project combines a React single-page app, standalone HTML reading pages, local-first personal tools, and optional Supabase-backed community features. The web app can be installed as a Progressive Web App (PWA) on supported browsers.

For the full project report, architecture, data model, security notes, and submission limitations, see [LIFEOS_PROJECT_DOCUMENTATION.md](./LIFEOS_PROJECT_DOCUMENTATION.md).

## Features

- Installable home-screen app experience on supported browsers
- Responsive mobile-first layouts with scrollable small-screen navigation and large touch targets
- Bible reading with KJV, WEB, and BBE selection; the reader does not silently substitute translations
- Seven-session Life in the Spirit formation outline with locally saved progress
- Editable weekly prayer meeting and Bible study reminders, plus a simple personal practice tracker
- Daily devotional prompts, prayer intentions, Holy Spirit novena, Rosary, and Divine Mercy Chaplet guides
- Searchable set of 75 original wisdom reflections linked to Proverbs, Ecclesiastes, and Psalms
- Ministries directory starter and Worship Centre with an in-app player and a rights-attributed hymn recording
- Personal reflection journal, standalone daily reflection page, private testimony drafts, saved verses, and recent reading history
- St Paul preaching artwork in the Bible, seminar, and daily reflection heroes (Wikimedia Commons, public domain)
- Dark mode and offline app shell
- Personal preferences, reminder settings, growth check-ins, and notes saved locally on the device

The welcome page and profile provide community account access. Reading approved testimonies is public, while submitting, commenting, and reporting require a Supabase account. The separate admin route requires moderator authorization.
## Launch readiness and content boundaries

- Seminar and devotional materials in this project are original learning aids and drafts. They have not been reviewed or approved as official Catholic formation. Obtain pastoral review before presenting them as parish or diocesan teaching.
- The prayer pages provide devotional prompts and sequence guides; they do not reproduce complete liturgical prayer texts.
- The song catalogue contains titles and creator metadata only. It does not include lyrics or recordings. Verify rights for each translation, arrangement, recording, and intended distribution before adding media.
- Seminar progress, journal entries, reading history, saved verses, reminders, growth check-ins, and private testimony drafts are stored in the current browser only.
- Community publishing uses Supabase authentication and database migrations. New testimony and comment submissions remain pending until moderator approval; approved content is public.
- Public release still requires an HTTPS deployment target, production configuration, review of Scripture/content licenses, and testing on supported devices and browsers.

## Worship music and read-aloud

- The Worship Centre currently bundles one Ogg recording at `public/music/cc0-on-the-lamb-our-souls-are-resting.ogg`. Its source item metadata lists CC0 1.0; the artist and source link are shown in the app and recorded in `src/data/verifiedMusic.js`. The catalogue also includes hymn references without recordings. It does not yet include a Nigerian gospel catalogue or other licensed artist recordings; add audio only when its distribution rights are documented.
- Read-aloud uses the browser's built-in Web Speech API. Bible narration uses the text returned for the selected book, chapter, and translation; daily Scripture is identified as KJV. Available English voices and playback behavior depend on the user's browser and operating system. LIFEOS does not call a paid TTS provider and requires no voice API key.
- Account-synced playlists, favourites, listening history, and community activity require the matching Supabase migrations, authentication, and verified RLS. Do not treat local UI controls as proof that remote persistence or cross-account isolation works; verify those against the confirmed target project before launch.
## Pages

- `index.html` is the main React app. Its Bible, prayer, seminar, devotional, reminder, growth, ministry, song, testimony, journal, and saved-content views use in-app navigation.
- `church.html` is the daily reflection and Bible navigator page.
- `Bible.html` is the standalone Bible library.
- `genesis-1.html` is the standalone Genesis 1 reading page.
- `Life in the spirit.html` is the standalone devotional guide.
- `reflection.html` is the standalone daily reflection page.
- `privacy.html` is a draft privacy policy (replace the contact placeholder before publishing).

## Android packaging (Capacitor) - preparation

`capacitor.config.json` is prepared with a placeholder appId; set your final package ID before publishing, because it cannot change after release. Remaining steps, on a machine with Android Studio:

1. `npm i @capacitor/core @capacitor/cli @capacitor/android`
2. `npm run build`, then `npx cap add android` and `npx cap sync`
3. Set versionCode/versionName, create an upload keystore (keep it out of git), build an AAB.
4. Before Play submission: host the privacy policy, complete the Data Safety form, provide an account-deletion path for testimony accounts, compress `public/st-paul-preaching-athens.png` and the spirit icons, and obtain pastoral review of seminar and prayer content.

`npm test` runs the Node.js unit tests in `src/lib`.

Vite is configured to include the main React entry and the standalone HTML pages in the production build. The standalone pages are preserved alongside the React app.

### Home dashboard and navigation

The public welcome page introduces the Bible, prayer, devotional, formation, and community sections. Its daily Scripture uses the same KJV passage selection and chapter loader as the home dashboard; a first visit to an uncached passage may require an internet connection.

The home page (`src/HomeDashboard.jsx`) is a mobile-first dashboard: verse of the day (rotating curated KJV passages, loaded from the Bible library), weekly reminder card with countdown, the seven seminar sessions with progress, devotional, shortcuts, and an informational "coming later" premium card. The mobile bottom bar is Home, Bible, Learn (the Explore page), Prayer, and Profile (`src/ProfilePage.jsx`, settings and library). The premium card is informational only; no payment system exists and every feature remains free.

## Run on your computer

Install [Node.js](https://nodejs.org/) first, then open a terminal in this folder and run:

```bash
npm install
npm run dev -- --host 0.0.0.0 --port 4173
```

Open `http://localhost:4173` in your browser. Vite's development server defaults to port `5173`; the command above overrides it to `4173`. To check the production build:

```bash
npm run build
npm run preview -- --host 0.0.0.0 --port 4173
```

The production files are generated in `dist`.

## Install on a phone

To install it on a phone, publish the production build (`dist`) to a static web host that serves the app over HTTPS. Open that HTTPS link on the phone and select **Install app** or **Add to Home Screen** in the browser. A project folder on its own is not a phone installer (APK); this PWA install flow is the downloadable, home-screen version.

After opening the installed app online once, the app shell and bundled content can load offline. Browser storage is device-specific; notes and saved verses do not sync between devices.

## Reminders and future mobile support

The default local schedule is Monday and Saturday at 6:30 PM for Prayer Meeting, and Wednesday at 6:30 PM for Bible Study. Times use the device's local timezone (West Africa Time for devices set to Nigeria). Reminder settings and basic Scripture/prayer/reflection check-ins are stored locally and are not synced.

Browser reminders are best-effort while the website or installed PWA is open. Browsers can throttle background tabs, and JavaScript timers cannot deliver a reminder after the website has closed. Reliable closed-site web reminders would need Web Push and a server-side scheduler. The Android project uses Capacitor but OS-scheduled local notifications have not been implemented.

This release does not implement premium access, payments, or subscriptions. For future Nigeria-first website purchases, Paystack can be evaluated with payment verification performed on a trusted server. Digital purchases in a Play Store Android app must follow Google Play's billing policies; Google Play Billing is the planned Android route. Neither payment route is wired in this project.

### Future Paystack backend boundary

Payments remain disabled: there are no checkout endpoints, webhook handlers, or payment records in this release. Before enabling them, deploy a trusted backend with a server-only `PAYSTACK_SECRET_KEY` and a separate explicit enable flag; never expose that key via `VITE_` variables. The backend must create an authenticated, server-priced payment intent with a unique reference, initialize the transaction with Paystack, and verify the transaction with Paystack server-to-server. It must compare the verified reference, amount, currency, customer, and expected product before granting anything.

Receive webhooks on a server endpoint using the untouched request body, verify Paystack's documented signature in constant time before processing, and independently verify the transaction. Store payment events and transaction references under database uniqueness constraints and apply state transitions transactionally, so retries and duplicate webhooks are idempotent. Persist subscription status and payment history only after verification; never trust a redirect or browser-supplied success. Add authenticated history access, authorization, error handling, secret rotation, and integration tests using Paystack's test environment before any live deployment. Subscription pricing, user identity, data retention, the backend hosting choice, and Play Store billing treatment still require decisions.

## Scripture content note

The reader includes a 73-book catalog and loads chapters on demand from bible-api.com when a passage is not bundled locally. Supported selections are KJV, WEB, and BBE. Each selected translation is requested and cached separately; if the source does not return that version, the reader shows an error instead of substituting KJV. An internet connection is required the first time a chapter is opened; offline availability grows as chapters are read. Translation and source availability can vary by passage.

## Supabase setup

The repository contains 15 ordered Supabase migrations for testimonies, moderation, prayer, worship, community, learning, notifications, payments, AI, administration, private product storage, and account-owned personal libraries. Migration files are source code; their presence does not show that they have been applied to a remote project. Inspect the target project and back it up before applying migrations. Never apply the new personal-library or product-storage migrations to production without reviewing the target project's existing schema and storage state.

Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the local development and hosting environments. Set `VITE_SITE_URL` to the deployed HTTPS origin in hosting environments so confirmation and password-reset emails do not redirect to localhost or a preview URL. The browser uses only the public anon/publishable key. Never put a service-role key in a `VITE_` variable, client code, or committed files.

Apply every file in `supabase/migrations/` in filename order. Then deploy the Edge Functions from `supabase/functions/` and configure their server-side secrets in Supabase. Follow `supabase/ADMIN_PLATFORM_SETUP.md` for the administrator bootstrap and `supabase/functions/paystack-webhook/README.md` for payment setup. The paid-products bucket is private; paid files are delivered by the entitlement-checking `download-product` function using short-lived signed URLs.

Configure the Supabase Auth Site URL and redirect allowlist for the deployed app origin, including the `?auth=confirmed` and `?auth=recovery` callback query values. Localhost redirects work only on the computer running the local server and must not be used from a phone. Email confirmation and password-reset delivery depend on the project's Auth and email settings. Do not enable live payments until provider approval, secrets, webhooks, legal review, and production verification are complete.

Guests keep personal library data on their device. Signed-in accounts sync saved verses, reading history, journal entries, seminar progress, private testimony drafts, reminders, growth activity, and prayer focus to `public.user_personal_libraries`, protected by owner-only RLS. Importing existing guest data is an explicit Profile action. Until its migration is applied, the app keeps an account-scoped local cache and reports that cloud sync is pending.

All data access must remain protected by database RLS and server-side authorization; hiding a UI action is not a security boundary. Verify the live schema, applied migrations, Auth settings, policies, Edge Functions, storage access, and cross-account isolation before public release.

## Vercel deployment

Create or import the existing repository as a Vite project in Vercel. Use `npm run build` as the build command and `dist` as the output directory. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_SITE_URL` (the final HTTPS origin) in the Vercel project's environment settings for the intended deployment environments, then deploy over HTTPS. Do not copy `.env.local` into the repository or use a service-role key in frontend configuration. The repository does not contain evidence that a Vercel deployment has been completed.

## Git workflow

Before creating a release commit, inspect `git status`, review the staged diff, run `npm test`, `npm run build`, and `git diff --check`. Never stage `.env.local`, credentials, generated `dist` output, or unrelated files. Push only the reviewed commit to the intended branch; do not force-push.
