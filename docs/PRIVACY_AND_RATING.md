# Privacy and age-rating checklist

## Data

| Question | Answer |
| --- | --- |
| Does the game collect personal data? | **No.** No name, email, contacts, location, device id or advertising id is read or stored. |
| Does it make any network request at runtime? | **No.** Verified by inspecting the network log during play: the only requests are the local dev server loading the app's own modules. The production build loads nothing after the initial page. |
| What is stored, and where? | Two keys in the device's own local storage: `runback.profile` (scores, settings, cosmetics, goals) and `runback.ghost` (your best run's route samples). A `runback.profile.corrupt-backup` key appears only if a damaged save had to be replaced. |
| Can the player delete it? | Yes — Settings → *Delete saved ghost* and *Erase all progress* (two-tap confirm). |
| Accounts or sign-in? | None. |
| Analytics, crash reporting, attribution SDKs? | None integrated. |
| Ads? | None. |
| In-app purchases? | None. Cosmetics are earned by play only. |
| Third-party code? | Three.js (MIT) is the only runtime dependency. Vite is build-time only. |
| Permissions requested | None. `navigator.vibrate` is used if present and needs no permission; it is behind a settings toggle. |

A store privacy form can therefore be answered "no data collected" in full.

## Content and rating (answers to the usual IARC-style questions)

| Question | Answer |
| --- | --- |
| Violence | None. The courier stumbles and falls; there is no injury depiction, blood, weapons or combat. |
| Fear / horror | None. Storm weather and a water surge are environmental. |
| Sexual content, nudity | None. |
| Language | None. |
| Controlled substances, gambling | None. No loot boxes, no randomised paid rewards, no simulated gambling. |
| User interaction / UGC / chat | None. The game is single-player and offline; the "ghost" is the player's own previous run on the same device. |
| Purchases | None. |
| Location sharing | None. |
| Expected rating | Suitable for all ages (e.g. PEGI 3 / ESRB Everyone), pending the actual questionnaire. |

## Accessibility and comfort claims that can be made honestly

- Hazards are distinguished by **shape first**; an optional high-contrast mode
  recolours them as well.
- **Tap zones** as an alternative to swipes.
- **Swipe sensitivity** slider.
- **Reduced camera shake** toggle; shake is brief and small even when enabled.
- No flashing full-screen effects. The only pulsing elements are small warning
  lamps at roughly 3.5 Hz, below the photosensitivity guideline threshold, and
  they occupy a small part of the screen.
- `prefers-reduced-motion` disables UI animation.
- All UI text is real DOM text at system-scalable sizes, inside safe areas,
  with a minimum 46 px touch target.

## Before a store submission (not done here)

- [ ] Run the platform questionnaire and attach this sheet as the source of truth.
- [ ] Produce icon, screenshots and a trailer from a device build.
- [ ] Confirm bundle id, signing, and portrait-only orientation lock in the wrapper.
- [ ] Re-verify "no network" on the packaged build, not just the web build.
- [ ] Re-check the storage keys above against the shipped version.
