// Help and Terms pages: short, plain English, easy to scan.
import React from "react";
import { ArrowRight } from "lucide-react";

type Go = (view: "organizer" | "research" | "terms" | "how-it-works") => void;

const Q = ({ q, children }: { q: string; children: React.ReactNode }) => (
  <details className="group border-b border-slate-100 py-3">
    <summary className="cursor-pointer text-sm font-bold text-slate-900 list-none flex justify-between gap-3">
      <span>{q}</span>
      <span className="text-slate-400 group-open:rotate-90 transition-transform">›</span>
    </summary>
    <div className="pt-2 text-sm text-slate-600 leading-relaxed space-y-2">{children}</div>
  </details>
);

export function HelpPage({ go }: { go: Go }) {
  const steps: Array<[string, string]> = [
    ["Upload", "Tap Organizer, then Upload Files. On a computer you can also upload a whole folder, or drag files in."],
    ["Answer 5 questions", "Tap an answer for each one. The first answer is already picked, so you can just keep going."],
    ["Check your folders", "Your files appear inside their new folders. Move any file: drag it on a computer, or tap the file and then tap the folder on a phone. Tap ✕ to leave a file out."],
    ["Save", "Tap Save at the bottom. Your files are copied into a new folder called \"Sorted by Prospers\" with today's date."],
    ["Find your files", "The last screen shows exactly where they went, step by step."],
  ];
  return (
    <section className="max-w-xl mx-auto space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">Help</h1>
        <p className="text-sm text-slate-600">How to tidy up your files in 5 easy steps.</p>
      </div>

      <ol className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
        {steps.map(([title, text], i) => (
          <li key={title} className="flex gap-3 p-4">
            <span className="shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
              {i + 1}
            </span>
            <span>
              <span className="block text-sm font-bold text-slate-900">{title}</span>
              <span className="block text-sm text-slate-600">{text}</span>
            </span>
          </li>
        ))}
      </ol>

      <button
        type="button"
        onClick={() => go("organizer")}
        className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 cursor-pointer"
      >
        Start organizing <ArrowRight className="w-4 h-4" />
      </button>

      <div className="bg-white border border-slate-200 rounded-2xl px-4">
        <Q q="Will anything be deleted?">
          <p>No. Prospers copies your files into a new folder and never deletes anything. Your originals stay where they were.</p>
          <p>On a computer you can choose "also remove the old copies" under More. Each copy is checked first, and Undo puts everything back.</p>
          <p><strong>Android app:</strong> Pick a Folder sorts that folder right where it is. Files are moved, not copied, so no extra space is used. Nothing is replaced or deleted.</p>
        </Q>
        <Q q="What happens to copies of the same file?">
          <p>Exact copies go into a folder called "Review Duplicates", and photos that look alike go into "Review Similar". You decide what to delete.</p>
        </Q>
        <Q q="Can I undo?">
          <p>Yes. After saving into a folder, tap Undo Everything. It takes out what was saved and puts any moved files back.</p>
          <p>Android app: closed the app already? Pick the same folder again and tap Put Them All Back.</p>
        </Q>
        <Q q="Will my files be renamed?">
          <p>Only if you choose. Prospers shows name ideas next to unclear names, like "Photo 2026-11-30". Tap Use on the ones you like, or Use all name ideas.</p>
        </Q>
        <Q q="Sort My Photos">
          <p>Just photos? Tap Sort My Photos. They go into year and month folders by the date they were taken. Copies and look-alikes are set aside. Up to 500 at a time: tap Sort Next for the rest.</p>
          <p>Get AI Name Ideas (free preview) lets the AI look at small previews and suggest names like "Houseplant new leaf". Nothing is sent unless you tap it.</p>
        </Q>
        <Q q="What is sent over the internet?">
          <p>Your files stay on your device. To plan your folders we send file names, dates, and the first line of plain-text files. If AI photo name ideas are on, small previews of photos with unclear names are sent too.</p>
          <p>Turn on Private Mode to send nothing at all. Sorting still works, with simpler name ideas.</p>
        </Q>
        <Q q="Where do my saved files go?">
          <p><strong>Computer (Chrome or Edge):</strong> a new folder inside the folder you picked, or in a folder you choose.</p>
          <p><strong>Android app, Pick a Folder:</strong> right inside the folder you picked, in their new folders. Your Gallery shows them too.</p>
          <p><strong>Android app, Upload Files:</strong> Files app › Documents › Prospers.</p>
          <p><strong>Other browsers and phones:</strong> one download in your Downloads. Open it to see your folders.</p>
        </Q>
        <Q q="Why was a folder left out?">
          <p>Folders that hold a software project (like a website or app) are left exactly as they are, so they keep working. They show in the Left Out box. Drag them in if you want them sorted.</p>
        </Q>
        <Q q="How many files can I sort?">
          <p>Up to 2,000 files at a time, or 500 photos with Sort My Photos. Bigger folders can be done in parts.</p>
        </Q>
        <Q q="What is Web Research?">
          <p>Type any question in plain English. Prospers checks trusted sources and gives you a short report with links.</p>
          <button type="button" onClick={() => go("research")} className="text-blue-700 font-bold underline cursor-pointer">
            Open Web Research
          </button>
        </Q>
      </div>

      <p className="text-xs text-slate-500 text-center">
        By using Prospers Solutions you agree to the{" "}
        <button type="button" onClick={() => go("terms")} className="underline text-blue-700 cursor-pointer">
          Terms
        </button>{" "}
        and the{" "}
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="underline text-blue-700">
          Privacy Policy
        </a>
        .
      </p>
    </section>
  );
}

// Hosted copy, so the link works the same in the website and the Android app (Google Play needs this URL too).
export const PRIVACY_URL = "https://prospers-solutions.onrender.com/privacy.html";

export const TERMS_DATE = "November 30, 2026";

export function TermsPage({ go }: { go: Go }) {
  const S = ({ n, t, children }: { n: number; t: string; children: React.ReactNode }) => (
    <section className="space-y-1.5">
      <h2 className="text-sm font-bold text-slate-900">
        {n}. {t}
      </h2>
      <div className="text-sm text-slate-600 leading-relaxed space-y-1.5">{children}</div>
    </section>
  );
  return (
    <article className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">Terms and Conditions</h1>
        <p className="text-xs text-slate-500">Last updated {TERMS_DATE}</p>
        <p className="text-sm text-slate-600">
          Plain and simple. By using Prospers Solutions (the website or the app), you agree to these terms.
        </p>
      </header>

      <S n={1} t="Who we are">
        <p>
          Prospers Solutions helps you organize files and research questions. "We" means the owner of Prospers
          Solutions. "You" means anyone using it.
        </p>
      </S>
      <S n={2} t="Our name and logo">
        <p>
          The Prospers Solutions name, logo, app icon, and the app itself belong to the owner of Prospers Solutions.
          Please don't copy them or use them without written permission.
        </p>
      </S>
      <S n={3} t="Your files stay yours">
        <p>
          You own your files. Prospers sorts them on your own device and never uploads the files themselves. To plan
          your folders it sends file names, dates and the first line of plain-text files to our server and an AI
          service (Google Gemini). If you use AI name ideas for photos, small previews of those photos are sent too.
          Web Research questions are sent so they can be answered.
        </p>
        <p>Private Mode sends nothing at all.</p>
        <p>
          Full details:{" "}
          <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="underline text-blue-700">
            Privacy Policy
          </a>
          .
        </p>
      </S>
      <S n={4} t="You're in control">
        <p>
          Nothing is renamed or deleted unless you choose it, and you see the new layout before saving. Still, files
          are important: keep a backup of anything you can't replace. Use Undo if something isn't right.
        </p>
      </S>
      <S n={5} t="AI can be wrong">
        <p>
          Name ideas, folder suggestions and research reports are made with AI and may contain mistakes. Check them
          before you rely on them. They are not legal, financial, medical or other professional advice.
        </p>
      </S>
      <S n={6} t="Free now, paid plans later">
        <p>
          Prospers Solutions is free to use right now. In the future we may offer paid plans. Some features, such as
          AI photo name ideas, are a free preview today and may become paid features.
        </p>
        <p>We will tell you before anything costs money, and you will never be charged without agreeing first.</p>
      </S>
      <S n={7} t="Fair use">
        <p>
          Use Prospers for lawful purposes only. Don't try to break it, overload it, copy its code, or use it to
          handle content you don't have the right to use. To keep it running for everyone, there are limits on how
          many AI requests can be made in a short time.
        </p>
      </S>
      <S n={8} t="No guarantees">
        <p>
          Prospers Solutions is provided "as is". We work hard to keep it safe and reliable, but we can't promise it
          will always work perfectly or be available. As far as the law allows, we are not responsible for lost files,
          lost data or other losses from using it.
        </p>
      </S>
      <S n={9} t="Changes">
        <p>
          We may update these terms as Prospers grows (for example, when paid plans arrive). The date at the top will
          change. If you keep using Prospers after an update, that means you accept the new terms.
        </p>
      </S>
      <S n={10} t="The law">
        <p>These terms follow the laws of British Columbia, Canada.</p>
      </S>
      <S n={11} t="Questions">
        <p>Questions about these terms? Contact us through the Prospers Solutions listing on Google Play.</p>
      </S>

      <button
        type="button"
        onClick={() => go("how-it-works")}
        className="text-sm font-bold text-blue-700 underline cursor-pointer"
      >
        Back to Help
      </button>
    </article>
  );
}
