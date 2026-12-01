"""Build three realistic messy folders for the mock-user runs."""
import os, shutil, random, subprocess, zipfile, io, datetime as dt
from PIL import Image, ImageDraw
import piexif, docx, openpyxl

random.seed(7)
BASE = '/tmp/pt/data'
shutil.rmtree(BASE, ignore_errors=True)


def w(path, data: bytes, mtime=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(data)
    if mtime:
        t = dt.datetime.fromisoformat(mtime).timestamp()
        os.utime(path, (t, t))


def pdf(text):
    body = f"BT /F1 14 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n" % len(body) + body + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out = io.BytesIO(); out.write(b"%PDF-1.4\n"); offs = []
    for i, o in enumerate(objs, 1):
        offs.append(out.tell()); out.write(b"%d 0 obj\n" % i + o + b"\nendobj\n")
    x = out.tell(); out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
    for o in offs: out.write(b"%010d 00000 n \n" % o)
    out.write(b"trailer << /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, x))
    return out.getvalue()


def word(text):
    d = docx.Document(); d.add_paragraph(text); b = io.BytesIO(); d.save(b); return b.getvalue()


def excel(rows):
    wb = openpyxl.Workbook(); ws = wb.active
    for r in rows: ws.append(r)
    b = io.BytesIO(); wb.save(b); return b.getvalue()


def photo(taken=None, size=(640, 480), seed=0, fmt='JPEG', make='Google', model='Pixel 8'):
    rnd = random.Random(seed)
    im = Image.new('RGB', size, tuple(rnd.randrange(256) for _ in range(3)))
    dr = ImageDraw.Draw(im)
    for _ in range(12):
        x, y = rnd.randrange(size[0]), rnd.randrange(size[1])
        dr.ellipse([x, y, x + rnd.randrange(40, 200), y + rnd.randrange(40, 200)], fill=tuple(rnd.randrange(256) for _ in range(3)))
    b = io.BytesIO()
    if fmt == 'JPEG' and taken:
        stamp = taken.replace('-', ':').replace('T', ' ').encode()
        ex = piexif.dump({'0th': {piexif.ImageIFD.Make: make.encode(), piexif.ImageIFD.Model: model.encode()},
                          'Exif': {piexif.ExifIFD.DateTimeOriginal: stamp, piexif.ExifIFD.DateTimeDigitized: stamp}})
        im.save(b, 'JPEG', quality=88, exif=ex)
    else:
        im.save(b, fmt)
    return b.getvalue(), im


def media(cmd_args, out):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', *cmd_args, out], check=True)


def exe(tag):
    return b'MZ\x90\x00' + tag.encode() + bytes(random.randrange(256) for _ in range(4096))


# ---------- User 1: Mom's messy Downloads (computer, AI) ----------
u = f'{BASE}/u1-Downloads'
w(f'{u}/Hydro Bill March 2024.pdf', pdf('BC Hydro statement March 2024 amount due 84.12'))
w(f'{u}/FortisBC_invoice_0423.pdf', pdf('FortisBC gas invoice April 2023 amount 61.50'))
w(f'{u}/Scan_003.pdf', pdf('Dental receipt Dr Smith cleaning 2024'))
w(f'{u}/Untitled.txt', b'Grocery list: milk, eggs, bread, apples\n')
w(f'{u}/Document (1).docx', word('Letter to the strata council about the parking spot'))
w(f'{u}/Report_final.docx', word('Garden club annual report FINAL version A'))
w(f'{u}/Report_final (1).docx', word('Garden club annual report FINAL version B - different text'))
ph, _ = photo('2023-07-15T14:32:10', seed=1)
w(f'{u}/IMG_4021.jpg', ph)
w(f'{u}/IMG_4021 (1).jpg', ph)  # exact copy
w(f'{u}/Screenshot 2024-03-12 at 9.41.22 AM.png', photo(seed=2, fmt='PNG')[0])
w(f'{u}/ChromeSetup.exe', exe('chrome'))
w(f'{u}/zoom_installer_x64.exe', exe('zoom'))
w(f'{u}/budget 2024.xlsx', excel([['Month', 'Rent', 'Food'], ['Jan', 1500, 600], ['Feb', 1500, 640]]))
w(f'{u}/recipes/grandma_apple_pie.txt', b'Grandma apple pie: 6 apples, 1 cup sugar, cinnamon, pastry\n')
w(f'{u}/recipes/cookies.txt', b'Chocolate chip cookies: butter, sugar, flour, chips\n')
w(f'{u}/taxes/T4_2023.pdf', pdf('T4 Statement of Remuneration Paid 2023'))
w(f'{u}/taxes/NOA_2023.pdf', pdf('Notice of Assessment 2023 Canada Revenue Agency'))
w(f'{u}/taxes/receipts/pharmacy.pdf', pdf('Pharmacy receipt 2023 prescriptions'))
zb = io.BytesIO()
with zipfile.ZipFile(zb, 'w') as z: z.writestr('a.txt', 'vacation list')
w(f'{u}/vacation_photos.zip', zb.getvalue())
media(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2'], f'{u}/voice memo.mp3')
w(f'{u}/.DS_Store', b'\x00\x00\x00\x01Bud1junk')
w(f'{u}/desktop.ini', b'[.ShellClassInfo]\n')

# ---------- User 2: small business shared folder (Private Mode, old files) ----------
u = f'{BASE}/u2-Business'
old = '2021-02-10T09:00:00'
w(f'{u}/invoices/2021/invoice.pdf', pdf('Invoice 1001 Kelowna Auto 2021 total 450'), old)
w(f'{u}/invoices/2024/invoice.pdf', pdf('Invoice 2044 Okanagan Fleet 2024 total 1280'))  # same name, different file
w(f'{u}/invoices/2024/invoice - Copy.pdf', pdf('Invoice 2044 Okanagan Fleet 2024 total 1280'))  # exact copy
w(f'{u}/Résumé – Final (2).pdf', pdf('Resume of shop assistant applicant'))
w(f'{u}/Q1 report: draft?.txt', b'Q1 sales up 12 percent; draft notes\n')
w(f'{u}/price list.csv', b'item,price\ncopper #1,4.10\naluminum cans,0.85\n')
w(f'{u}/customers.xlsx', excel([['Name', 'Phone'], ['Joe', '250-555-0100']]), old)
w(f'{u}/staff handbook.docx', word('Staff handbook: safety, hours, PPE rules'), old)
w(f'{u}/yard_photo.JPG', photo('2022-05-03T08:15:00', seed=3)[0], '2022-05-03T08:15:00')
w(f'{u}/logo.svg', b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')
w(f'{u}/scale_driver_setup.msi', exe('scale'), old)
w(f'{u}/backup.zip', zb.getvalue() + b'x')
media(['-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x120:rate=10', '-pix_fmt', 'yuv420p'], f'{u}/yard walkthrough.mp4')
w(f'{u}/README', b'no extension file\n')
w(f'{u}/notes.md', b'# Notes\nCall the scrap buyer Tuesday\n')
w(f'{u}/Thumbs.db', b'junk')
w(f'{u}/.hidden_settings', b'junk')

# ---------- User 3: phone photos ----------
u = f'{BASE}/u3-Photos'
shots = [('IMG_20220814_183005.jpg', '2022-08-14T18:30:05', 11), ('IMG_20231225_091500.jpg', '2023-12-25T09:15:00', 12),
         ('PXL_20240102_120000123.jpg', '2024-01-02T12:00:00', 13), ('DSC_0012.JPG', '2024-01-02T16:45:00', 14),
         ('IMG_4402.jpg', '2024-07-01T20:10:00', 15)]
for name, taken, seed in shots:
    w(f'{u}/{name}', photo(taken, seed=seed)[0])
shutil.copy(f'{u}/IMG_20231225_091500.jpg', f'{u}/IMG_20231225_091500 (1).jpg')  # exact copy
_, big = photo('2024-07-01T20:10:00', seed=15)
b = io.BytesIO(); big.resize((320, 240)).save(b, 'JPEG', quality=70)  # re-sent smaller copy, no camera info
w(f'{u}/IMG-20240702-WA0004.jpg', b.getvalue())
w(f'{u}/Screenshot_20240305-101530.png', photo(seed=16, fmt='PNG')[0])
media(['-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x120:rate=10', '-pix_fmt', 'yuv420p'], f'{u}/VID_20230105_101500.mp4')
w(f'{u}/holiday-no-date.png', photo(seed=17, fmt='PNG')[0], '2021-06-20T12:00:00')
print('built')

# ---------- Run 4: photos + papers, remove old copies, then undo ----------
u = f'{BASE}/u4-Pictures'
for f in os.listdir(f'{BASE}/u3-Photos'):
    shutil.copy(f'{BASE}/u3-Photos/{f}', f'{u}/{f}' if os.path.isdir(u) else (os.makedirs(u, exist_ok=True) or f'{u}/{f}'))
os.makedirs(f'{u}/Old phone/Camera', exist_ok=True)
shutil.copy(f'{BASE}/u3-Photos/IMG_4402.jpg', f'{u}/Old phone/Camera/IMG_4402.jpg')  # same photo in two places
w(f'{u}/Old phone/Camera/IMG_0001.jpg', photo('2019-05-05T10:00:00', seed=40)[0])
w(f'{u}/papers/lease.pdf', pdf('Apartment lease 2024 Kelowna'))
w(f'{u}/a/b/c/d/e/f/g/h/i/j/buried note.txt', b'ten folders deep\n')
w(f'{u}/Thumbs.db', b'junk')

# ---------- Run 5: any kind of file and folder ----------
u = f'{BASE}/u5-Project'
w(f'{u}/my-app/package.json', b'{"name":"my-app","version":"1.0.0"}\n')
w(f'{u}/my-app/src/index.ts', b'export const hello = () => "hi";\n')
w(f'{u}/my-app/src/components/Button.tsx', b'export function Button() { return null; }\n')
w(f'{u}/my-app/README.md', b'# My app\n')
w(f'{u}/my-app/.git/config', b'[core]\n')                       # hidden: left alone
w(f'{u}/my-app/node_modules/left-pad/index.js', b'module.exports=1\n')  # skipped by design
deep = '/'.join(list('abcdefghijkl'))
w(f'{u}/{deep}/twelve deep.txt', b'twelve folders deep\n')
w(f'{u}/empty.txt', b'')
w(f'{u}/also empty.log', b'')
w(f'{u}/big video.mov', os.urandom(60 * 1024 * 1024))
w(f'{u}/🎉 party plan.docx', word('Party plan with emoji name'))
w(f'{u}/Café menu – été.pdf', pdf('Cafe menu summer'))
w(f'{u}/报告.pdf', pdf('Chinese report'))
w(f'{u}/' + ('very long name ' * 12).strip() + '.txt', b'long name file\n')
for i, d in enumerate(['', 'work/', 'home/', 'work/old/']):
    w(f'{u}/{d}notes.txt', f'notes number {i}\n'.encode())
w(f'{u}/Makefile', b'all:\n\techo hi\n')
w(f'{u}/LICENSE', b'MIT\n')
w(f'{u}/SCAN.PDF', pdf('Uppercase extension scan'))
w(f'{u}/v1.2.3.release.notes.txt', b'release notes\n')
w(f'{u}/con.txt', b'windows reserved name\n')
w(f'{u}/data.bin', os.urandom(5000))
w(f'{u}/data copy.bin', open(f'{u}/data.bin', 'rb').read())   # exact copy
w(f'{u}/photo.HEIC', b'\x00\x00\x00\x18ftypheic' + os.urandom(3000))
w(f'{u}/font.ttf', os.urandom(2000))
w(f'{u}/disk image.iso', os.urandom(8000))
w(f'{u}/desktop.ini', b'junk')
print('built 4 and 5')

# ---------- 520 small photos (two parts of Sort My Photos) ----------
u = f'{BASE}/u6-Many'
os.makedirs(u, exist_ok=True)
for i in range(520):
    r = random.Random(1000 + i)
    im = Image.new('RGB', (48, 36), tuple(r.randrange(256) for _ in range(3)))
    for _ in range(6):
        im.putpixel((r.randrange(48), r.randrange(36)), tuple(r.randrange(256) for _ in range(3)))
    stamp = f'2023:{1 + (i // 28) % 12:02d}:{1 + i % 28:02d} 10:{i % 60:02d}:00'.encode()
    b = io.BytesIO(); im.save(b, 'JPEG', quality=90, exif=piexif.dump({'Exif': {piexif.ExifIFD.DateTimeOriginal: stamp}}))
    w(f'{u}/IMG_{5000 + i}.jpg', b.getvalue())
print('built 6')
