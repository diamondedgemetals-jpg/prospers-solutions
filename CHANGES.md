# v1.7: One-tap simplicity, 4 languages, big folders & photo previews (Dec 21, 2026)

**Why:** Fine-tuning v1.6 for everyday, non-technical users, large nested folders (2,000–5,000+ files), multilingual support, and smoother Android usage.

- **Organizer first & cleaner navigation:** Opens directly on **File Organizer**; slim top nav reordered (`Organizer`, `Research`, `Saved`, `Help`, `Settings`) with the duplicate desktop switcher removed. Readable typography hierarchy (medium body, bold headings and buttons) replaces all-bold text.
- **One-tap Language button (EN / FR / ES / HI):** Header dropdown switches the entire UI, Help & Terms, offline planner questions, and all AI responses between English, French, Spanish, and Hindi (remembered across visits).
- **Streamlined Web Research:** Single prompt box + **Search** button, everyday starter prompts, and extra toggles tucked under collapsed **Options**.
- **Big nested folders (up to 5,000 per run, 25,000 scanned):** Desktop primary button is now **Pick a Folder** (secondary **Pick Files**). Assessment sends a full subfolder map + stratified sample, asks whether to **Re-group everything** or **Keep existing subfolders and tidy inside each one**, chunks AI calls (`<=200` files / `<=20` previews) with live progress and folder reuse, and queues extra files via **Organize Next**. Software projects stay intact under `Projects/<name>/...`.
- **Smoother Organizer flow:** **"Add more files"** on the ready card; remembered Terms agreement; switching to Help/Terms/other views keeps your Organizer session alive; lazy **photo thumbnails + tap-to-preview lightbox** (`<dialog>`), **inline filename editing** right in Folders view, and capped/paginated rendering for large folders.
- **Android improvements:** Unique timestamped run folders, in-app **"Undo Everything"**, Android 9–10 storage permission prompt, and hardware **Back button** support via `@capacitor/app`. Version `1.7` (`versionCode 8`).
- **Server & AI hygiene:** Unthrottled `GET /api/health` + silent startup wake-up ping, clean consumer-friendly error messages, smaller parallel preview batches (`20`), smarter Sort My Photos AI ideas (cryptic non-duplicate photos only), broadened `<1 year old` overrule (`Old Files` / `Archive` / `Archives`), and Unicode-aware `isCryptic()` checks.

---

# Sleeker, more guided organizer + Help + Terms (Nov 30, 2026)

**Why:** Paul tested 1.5: buttons too big, too much reading, not obvious where to go next.

- **One clear path:** Organizer > **Upload Files** (or **Upload a Folder** on a computer) > **Next: 5 Questions** > **Organize My Files** > **Save**. Extra choices (Filing Style, notes, AI photo ideas) are tucked under **Options**.
- **Less reading:** short headings, one-line hints, details hidden in fold-outs ("See files", "What we found", "Details").
- **Slimmer buttons and bars:** the old 40px phone rule is gone; the Save bar is one thin row ("Save" + "More"). Touch screens still get at least 32px per button so a thumb can hit it.
- **Save works on phones:** the app can save to Documents > Prospers on older Android phones (Android 9-10) too.
- **Help page** rewritten: 5 steps plus answers to common questions (deleted files? copies? undo? what's sent? where saved? limits).
- **Terms and Conditions** page (footer + questions screen): name and logo belong to the owner, files stay yours, AI can be wrong, free now with paid plans later, BC law. Should be checked by a lawyer before charging money.
- **AI photo name ideas** are marked **Free preview** (may become a paid feature).
- Fixes: the "files picked" bar now sits under the top bar instead of behind it; every page opens at the top.
- Phone copy: version 1.6.
- **Tested:** 8 mock-user checks, 7 new-path checks, phone check on 3 screen sizes (0 problems), Help/Terms on a phone, no page errors.

---

# Sort My Photos: optional AI name ideas (Nov 30, 2026)

- Sort My Photos stays fully on the device by default (one tap, nothing sent).
- **New, opt-in:** on the photo review screen, "Want names that say what's in each photo?" with a **Get AI Name Ideas** button. Only when tapped, small previews (about 3-40 KB each, 60 per request) go to the AI, which suggests names like "2026-11-30 - Houseplant new leaf (20261130_133331).jpg". Folders stay by date; exact copies and videos aren't sent.
- Ideas appear through the usual **Use** / **Use all name ideas** buttons; nothing is renamed unless chosen.
- Honest wording: after ideas are fetched, the summary says "only small previews went to the AI, for name ideas" instead of "your photos never left this device"; the start card says previews are sent only if you ask.
- Greyed out in Private Mode. If the AI can't be reached: a plain message and **Try Again**; photos stay sorted.
- **Tested:** on a phone screen (nothing sent before tapping; 8 photos with previews after; ideas applied and saved in date folders), AI-down and Private Mode cases, phone layout check on Android + iPhone (0 problems), photo mock user.

---

# AI photo name ideas that say what's in the photo (Nov 30, 2026)

**Found:** the AI was never shown any photos (the "peek inside" feature from the plan was never built), so its name ideas for photos were just numbered dates like `2026-11-30_Photo_01.jpg`.

**Now:**
- For photos with unclear names (IMG_4021, 20261130_110447, 1795805751915...), the app sends a **small preview** (longest side 384px, usually 3-40 KB) with the file list, up to 60 per run. Clear names, documents and other files send no picture.
- The AI **looks at each picture** and suggests a name that says what it shows, with the date in front, and can group photos by what they show. Live test on Paul's photos: "Houseplant new leaf", "Copper wire bundle inventory", "Electrical ballast label detail", "Withered houseplant leaves"; folders "Personal/Plants", "Work Photos", "Documents & IDs".
- **Privacy rule for the AI:** pictures of IDs, certificates, leases, bills etc. are named by kind only ("Identification card front"). It must never copy numbers, names, addresses or birth dates into a name. Tested live with a made-up ID card: nothing personal in the name.
- **User control:** a "Photo name ideas" tick box (on by default, remembered) under Private Mode. Private Mode sends nothing at all. The privacy note now says previews are sent.
- Names remain ideas the user chooses (Use / Use all name ideas).
- Sort My Photos stays fully on the device (no AI); for AI photo names use Pick Files with Private Mode off.
- Server: previews validated (max 60 per request, 300 KB each); request limit raised to 8 MB.
- The app overrules the AI if it puts a file that is less than a year old into "Old Files" (live test put a 5-month-old screenshot there).

---

# Name ideas you choose (Prospers no longer renames on its own) (Nov 30, 2026)

- **Every file keeps its own name by default.** Prospers still sorts files into folders and sets copies aside, but it never changes a name unless the user chooses to.
- **Name ideas instead:** each unclear file shows "Idea: Photo 2026-11-30 (20261130_110447).jpg" with a **Use** button (and **Undo** after). A banner at the top says "We have name ideas for 19 files" with **Use all name ideas** / **Keep all own names**. Users can still type their own name in the List view.
- Works the same for AI names, built-in rule names and Sort My Photos.
- The only automatic change to a name is making it safe for every computer (e.g. `:` and `?` become `-`), and adding (2), (3) when two files would land on the same name.
- Questions and screens reworded: "Want name ideas for messy file names?", "Put the date at the front of name ideas?", and the agreement now says "suggest clearer names (nothing is renamed unless I choose it)". The AI is told the same.
- **Tested:** Paul's 20 files (all own names kept by default; all 19 ideas applied with one tap), all mock-user runs, new-path checks, and the phone check on Android + iPhone (0 problems).

---

# Samsung and Android photo names (Nov 30, 2026)

Found by running Paul's own 20 files through Prospers:

- **Samsung camera names** like `20261130_110447.jpg` were turned into `2026-11-30 - 20261130 110447.jpg` (date twice, no "Photo"). Now: `Photo 2026-11-30 (20261130_110447).jpg`, like `IMG_` names already were.
- **Android app names that are one long number** (`1795805751915.jpg`, `FB_IMG_1795805751915.jpg`) hold the date the photo was saved. Prospers now reads it (Nov 27, 2026) instead of using today's date.
- Facebook (`FB_IMG_`), `received_`, Snapchat, Signal and Telegram photo names are recognised as names that don't describe the photo.
- Number-only **document** names are left alone (`10045.pdf` may be an invoice number).
- **Tested:** new name tests; Paul's 20 files (all accounted for, 1 exact copy set aside, correct dates); all mock-user and new-path checks.

---

# Phone-friendly on Android and iPhone (web and app) (Nov 30, 2026)

Every screen was checked on a small Android (360 wide), a large Android (412) and an iPhone (390, Safari's engine): research, organizer start, questions, review (Folders and List), "file picked", Other ways, finished screen, and Sort My Photos. **30 of 30 screens pass:** nothing wider than the screen, nothing hidden, every button easy to tap, no zooming.

- **New phone menu:** five big buttons with an icon and short name (Research, Organizer, Saved, Help, Settings) instead of a text row that was cut off ("How...") with 16px-tall links.
- **Every button at least 40 x 40 px on phones and tablets** (answer choices, the ✕ "leave out" buttons, folder tabs, Other ways, Cancel...). In the List view the whole area around each tick box is tappable.
- **No more iPhone zoom-in** when tapping a text box (all text boxes use 16px text on phones).
- **Phone wording:** "Pick photos or files on your phone", one big **Pick Files** button, no folder / drag / File Explorer talk (phones can't pick folders).
- **List view on phones:** the full new location wraps instead of being cut off, and you can **rename files** (before, renaming was computer-only).
- A bit more room on narrow screens (smaller side margins).
- **Tested:** the phone check above (`tests/e2e/mobile_audit.py`), Sort My Photos file-by-file on the iPhone engine (all 10 photos correct), and all mock-user and new-path checks.

---

# Friendly names for everything the app creates (Nov 30, 2026)

| Before | Now |
|---|---|
| `_Organized_by_Prospers_2026-11-30_2123` | `Sorted by Prospers - Nov 30, 2026 at 9.23 pm` |
| `Your-photos-Prospers.zip` | `Your photos - Sorted by Prospers.zip` |
| `Your-photos-part-2-of-3-Prospers.zip` | `Your photos - Sorted by Prospers (part 2 of 3).zip` |
| `_Organization_Summary.txt` | `Read me - what went where.txt` |

- Safe on Windows, Mac and Linux (no colons or slashes).
- **Never mixes two saves:** saving twice in the same minute makes "... at 9.23 pm (2)", so Undo only ever removes that one save.
- **Old names still recognised:** folders called `_Organized_by_Prospers...` from earlier versions are still skipped when you sort a folder again, and the double-click Organize/Undo files work inside either name.
- **Tested:** name and Windows-safety tests; the real double-click Organize + Undo files with the new name (spaces and comma); two saves in a row; a folder holding old- and new-name results (only the 3 real files were picked up); all 5 mock-user runs and all new-path checks pass.

---

# No more ZIPs on Chrome and Edge + drag a whole folder in (Nov 30, 2026)

- **Save Everything never makes a ZIP on Chrome/Edge computers:**
  - Picked a folder? Saved right back inside it (as before).
  - Picked loose files or photos? It asks "where should we put them?" once, then writes the sorted folders straight there. The save bar says so before you tap: "you'll choose which folder to save them in".
  - Sort My Photos in parts (500 at a time): every part goes into the **same** sorted folder, and you're only asked once.
  - Closing the "where to save" window does nothing (you stay on the review screen). If the browser refuses, it falls back to a download.
  - **Undo** works here too: it removes what was just saved. For photo parts, it only takes out the latest part.
- **Drag a whole folder onto the page:** Chrome/Edge treat it exactly like Pick a Folder (and can save back into it). Safari/Firefox read every file inside it.
- **Start screen steers people to the easy path:** on Chrome/Edge it says "Pick the folder you want to tidy up, or drag it here", with **Pick a Folder** / **Pick Files Instead** and "Easiest: pick a folder. Your sorted folders are saved right back into it, with nothing to download or unzip." Other computer browsers get a tip that Chrome/Edge skip the download.
- The save bar says "photos" instead of "files" for photo runs.
- **Tested:** 520 photos in 2 parts (asked once, 520 of 520 in one folder, undo removed only part 2), folder drop both ways, cancel, undo into a chosen folder, plus all 5 mock-user runs (every file accounted for).

---

# "Where am I?" progress line (Nov 30, 2026)

- **New line at the top of the File Organizer:** ① Pick your files → ② Answer 5 questions → ③ Check & save. The step you're on is blue, finished steps get a green check, and "All done!" shows after saving.
- **Photos have 2 steps:** ① Pick your photos → ② Check & save (they skip the questions).
- **On phones** only the current step's name shows, so it fits on one line.
- The review screen now says "Step 3 of 3 · Ready to save" (photos: "Step 2 of 2"), matching "Step 2 of 3" on the questions screen.
- **Tested:** walked every step on computer and phone; all 5 mock-user runs still pass (every file accounted for).

---

# Every file accounted for: 3 full mock-user passes, 6 fixes (Nov 30, 2026)

Five mock users run end to end in a real browser, 3 times in a row. Every file is fingerprinted going in and checked coming out. All 8 checks passed on all 3 passes: no file lost, none doubled, none changed, all in the right folder (see `tests/e2e`).

**Fixed (found by the mock users):**
- **A file the AI forgot was silently dropped.** Now any file the AI skips is sorted by type, and a file the AI lists twice is only saved once.
- **The screen could show a different folder than what got saved** (e.g. `../../Bills`). Folder names are now cleaned before they're shown.
- **On phones, long photo names pushed the page wider than the screen**, which covered the Save button in Sort My Photos. Fixed.
- **Evening files got tomorrow's date** (the app used world time; in BC anything after ~4–5 pm was a day ahead). Dates are now local.
- **Folders more than 8 deep were skipped without a word.** Now up to 40 deep, and the app says so if anything is ever skipped.
- **Software projects were taken apart** (package.json in one folder, README in another). A folder with a project file (package.json, requirements.txt, .sln and more) is now left exactly as it is, shown in the Left Out box with a plain note. Pulling it back in keeps its inner folders.

**Also:** dragging a file near the top or bottom of the screen now scrolls the page, so far-away folders can be reached. Version numbers keep their dots (`v1.2.3 release notes`). "1 exact copy was" instead of "1 exact copies were".

**Checked and working:** exact copies to Review Duplicates (never deleted); look-alike photos to Review Similar; photos by the date they were taken; "remove the old copies" only after each copy is checked; Undo Everything and the double-click Undo file put every file back byte for byte; 60 MB files, empty files, emoji/accented/Chinese names, very long names, same name in many folders, files with no type; system junk (.DS_Store, Thumbs.db, hidden files, node_modules) left alone.

**Not tested here:** the live AI's own answers (simulated, including bad ones), a real phone, and the Windows double-click file (no Windows here).

---

# One big "Save Everything" button + "Where are my files?" (Nov 30, 2026)

Built for people who aren't comfortable with computers: one clear finish step, and plain directions to find the result.

- **Save bar pinned to the bottom of the screen** on the review step, so it's always visible: "Looks good? 9 files into 6 folders · saves into a new folder inside "Downloads" · your originals stay safe" and a big green **Save Everything** button. It says where the files will go *before* you tap.
- **Save Everything picks the easiest way for that device:**
  - Computer (Chrome/Edge, folder picked): puts a new sorted folder right inside your folder. No ZIP to open. If the browser blocks it, it downloads instead automatically.
  - Phone app: saves to Documents › Prospers.
  - Other browsers and phones: one download.
- **Fewer choices up front:** the three old save buttons moved behind a small **Other ways** link (Download as one file (ZIP), Put them inside my folder, Get Organize & Undo Files, and the "remove old copies" box).
- **"Where are my files?"** on the finished screen: 2 to 4 numbered steps for that device, e.g. "Open your Downloads folder → Find "Photos-Prospers.zip" → Windows: right-click, Extract All. Mac: double-click."
- If saving fails, the reason shows right in the save bar (not off-screen at the top).
- Review heading now reads "Your files are sorted. Take a look." with "Move anything you like. When it looks right, tap Save Everything at the bottom."
- **Tested in a real browser:** folder save (checked the files on disk: new sorted folder, originals untouched), download save (ZIP correct), and phone size (bar visible, Other ways panel, phone directions). All tests, type check and build pass.

---

# Drag-and-click folders (Nov 30, 2026)

- **New Folders view (opens first on the review screen):** every new folder shows as a box with its files inside.
  - **Computer:** drag any file into any folder.
  - **Phone:** tap one or more files (they turn blue), then tap the folder. A blue bar says "2 files picked · Now tap a folder".
  - **Make a New Folder:** type a name and tap Add, or just drop files on it.
  - **Rename a folder:** tap the pencil next to its name.
  - **Left Out box:** drop a file there (or tap its ✕) to skip it. Tap ＋ to put it back. Nothing is deleted.
- Whatever you arrange is exactly what gets saved: the Download, "Organize Inside My Folder" and the Undo files all follow your moves.
- The old table is still there under **List**, for editing file names.
- Photo runs keep the 500-at-a-time limit when putting files back.
- **Going live is now automatic:** every update pushed to GitHub `main` deploys to Render by itself (Render is now linked to this repo through its GitHub app).
- **Tested:** new tests for moving, renaming and the Left Out box. In a real browser: dragged a file, tapped one into a new folder, renamed it, left one out, and the downloaded ZIP matched exactly.

---

# Photo batches, original names, one-tap saving, bold text (Nov 30, 2026) · App 1.4

- **Original name kept:** photos and videos keep their camera name inside the new name, so nothing is lost: `IMG_4021.jpg` becomes `2024-03-12 14.32 Photo (IMG_4021).jpg`. Works in Sort My Photos, offline sorting and AI sorting. Very long original names are clipped to 40 letters. Names that already contain the original (like `2024-03-12 - Beach Party.jpg`) are left alone.
- **Select All, up to 500 at a time:** pick a whole gallery (up to 20,000 photos). The app sorts the first 500, shows "Photos 1–500 of 1,203 · Part 1 of 3", and a big **Sort Next 500 Photos** button after each save. One **Select All / Tap to Clear** button on the review screen; it never goes past 500.
- **One-tap Download:** one button ("Download 500 Photos"). No extra boxes:
  - Phone app: photos are saved straight into **Documents › Prospers**, in their year and month folders. No ZIP and no Share menu. Older phones (Android 10 and below) fall back to the Share menu.
  - Browsers: one ZIP download. If it's too big for the device's memory, it is split into a few downloads automatically instead of showing an error.
  - Photos are stored in the ZIP as-is (they're already compressed), so saving is much faster.
  - The photo screen no longer shows the "Organize & Undo Files" button or the "remove old copies" box.
  - Research reports now download as a plain `.txt`, which opens on every phone.
- **Bold text:** all writing on the dashboard is bold. Placeholder hints stay lighter.
- **Tested:** all tests pass (new ones for names and splitting). A real browser sorted and downloaded 1,203 test photos in 3 parts (about 3 seconds per 500).
- **Known limits:** copies are only found inside the same batch of 500, not across batches. The phone-app save to Documents was not run on a real phone here: test once on your Android before release.

---

# Offline Mode (Nov 25, 2026)

- **Works without internet:** if the server can't be reached (no internet, server asleep, AI busy), the File Organizer switches to built-in rules on the device. It shows a clear note: "Working offline... names will be simpler."
- **Private Mode switch:** users can choose to keep everything on their device. It's remembered for next time.
- **The 5 offline questions:** how to group (by kind / by year / both), tidy names, dates in front, old files aside, installers aside. Typed answers work too.
- **Name tidying:** `IMG_20240312_101500.jpg` becomes `Photo 2024-03-12.jpg`, and `Report_final (1).docx` becomes `Report final.docx`. Clear names are left alone.
- **The website opens without internet** after the first visit, because the app's files are saved on the device. Server answers are never saved.
- **Fixed:** the page title said "Agent Parameter Studio" (left over from a template). It now says Prospers Solutions, with a proper description and icon.
- **Tested in a real browser:** with the internet cut off, the app opened, scanned a folder, asked the 5 questions, and sorted 6 test files correctly, including an exact copy and an old file.

---

# Fix (Nov 25, 2026): "Unexpected token '<' ... is not valid JSON"

**Cause:** the app was opened somewhere with no Prospers server behind it (phone app wrapper or a plain web host). Questions went to a short address like `/api/research/plan`, and the app's own home page came back instead of an answer.

**Fixed:**
- Every call to the server now goes through one helper (`src/lib/api.ts`), which can point at your real server via `VITE_API_BASE`.
- Instead of computer errors, users now see plain-English messages ("The Prospers server didn't answer... try again in 30 seconds").
- The server now accepts calls from the phone app (and any sites you list in `ALLOWED_ORIGINS`) and refuses them from other websites.
- Unknown server addresses now return a clear message instead of the home page.

**To use from the phone app or another host:** build with
`VITE_API_BASE=https://<your-render-address> npm run build`, then copy the `dist` folder into the wrapper.

**Tested:** the phone-style pre-check and real calls work; other websites are refused; an HTML reply now shows the friendly message; typecheck, build and the earlier safety tests all pass.

---

# What changed (Nov 20, 2026)

## Safety (no more lost files)
- "Organize Inside My Folder" now puts everything in ONE new folder: `_Organized_by_Prospers_<date>_<time>`.
- It never replaces an existing file. If a name is taken, it adds (2), (3)...
- Each copy is checked before an original is removed, and removing originals is OFF by default.
- New **Undo Everything** button on the finished screen.
- Undo files for Windows (.ps1) and Mac (.sh) are saved in `<new folder>/_Undo`, so undo still works after the tab is closed.
- New **Get Organize & Undo Files** button lets Safari and Firefox users organize their real folder with one double-click, with a matching undo.
- The ZIP download is now the main button, because it works in every browser.

## New features from the plan
- **Exact copy finder:** byte-for-byte duplicates go to "Review Duplicates". Nothing is deleted. Only files of the same size get checked, so it stays fast.
- **Old file flag:** files not changed in 12+ months are labelled in the review table.
- **Folder Health snapshot:** shows exact copies (and the space they waste), old files, and unclear names right after scanning.
- **Filing Styles:** 3 ready-made styles, and "Save these answers for next time". These are stored in the user's browser, so no sign-up is needed.
- **Big folders:** up to 2,000 files and 8 folders deep (was 400 and 4), with a clear message when a folder is bigger.

## Server and hosting
- Fixed: `npm install` failed on a version clash (esbuild), so Render could not build.
- Fixed: the start command could not run on Render's Node version (`node server.ts` → `tsx server.ts`).
- Added a per-visitor limit (30 AI requests per 10 minutes, change it with `AI_REQUESTS_PER_10_MIN`) so nobody can drain your Gemini key.
- Large folders are planned 100 files at a time, 3 at once. If the AI is busy for one batch, that batch is grouped by file type instead of the whole run failing.
- The privacy note now says plainly what is sent: file names, dates, and the first line of plain-text files.

## Tested
- Typecheck and production build pass.
- A clean install, build and start the way Render does it all work.
- Mac/Linux organize and undo scripts were run for real on awkward names (quotes, accents, brackets, `$`). Nothing was overwritten, and every file came back.
- Windows (.ps1) scripts were **not** run here. Test once on a Windows PC with a throwaway folder before launch.
- Removed the old `bun.lock`, because its versions no longer matched. `package-lock.json` is now included.
