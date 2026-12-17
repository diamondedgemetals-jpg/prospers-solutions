# Mock-user checks (real browser)

Five runs that check every single file is accounted for, in the right folder, with its contents and file type unchanged:

1. Computer, AI sorting (with deliberately bad AI answers), Save Everything into the user's folder
2. Business folder, Private Mode, user drags/taps/renames/leaves out files, download
3. Phone, Sort My Photos (camera dates, copies, look-alikes, screenshots, video)
4. "Remove the old copies" on, then Undo Everything (must restore byte for byte)
5. Every kind of file (60 MB, empty, emoji/accents, long names, same names, deep folders, a code project),
   plus the double-click Organize and Undo files run for real on disk

Needs Python with `playwright` (plus `python -m playwright install webkit` for the iPhone check), ` pillow piexif python-docx openpyxl`, Google Chrome, and ffmpeg.

    npm run build && npx vite preview --port 4173 &
    python3 tests/e2e/make_data.py      # builds the test folders in /tmp/pt/data
    python3 tests/e2e/mock_users.py     # or: mock_users.py 1 3 5
    python3 tests/e2e/mobile_audit.py   # every screen on Android (2 sizes) + iPhone Safari: fit, tap size, zoom
    python3 tests/e2e/new_paths.py      # save into a chosen folder, photo parts, folder drops, cancel, undo
    python3 tests/e2e/phone_folder.py   # Android app: sort a phone folder in place, Undo, Put Them All Back after reopening
