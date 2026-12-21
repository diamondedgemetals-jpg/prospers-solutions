// Offline Mode: organizes files with built-in rules, entirely on the user's device.
// Used when the server can't be reached, or when the user turns on Private Mode.
// No AI here, so names are tidy but simple.

import type {
  ClarifyingQuestion,
  FileAssessmentResponse,
  FileOrganizationPlanResponse,
  ScannedFileMeta,
} from '../types/files';
import { cleanFileName } from './organizerSafety';
import { keepOriginalPhotoName, monthFolder, readableDate } from './photoPlanner';

// ---------- Kinds of files ----------

const KINDS: Array<{ folder: string; label: string; exts: string[] }> = [
  { folder: 'Photos', label: 'Photo', exts: ['jpg', 'jpeg', 'png', 'gif', 'heic', 'heif', 'webp', 'bmp', 'tif', 'tiff', 'raw', 'cr2', 'nef', 'arw', 'dng'] },
  { folder: 'Videos', label: 'Video', exts: ['mp4', 'mov', 'avi', 'mkv', 'wmv', 'm4v', 'webm', '3gp'] },
  { folder: 'Music & Audio', label: 'Audio', exts: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'wma', 'opus'] },
  { folder: 'Documents', label: 'Document', exts: ['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'md', 'pages'] },
  { folder: 'Spreadsheets', label: 'Spreadsheet', exts: ['xls', 'xlsx', 'xlsm', 'csv', 'tsv', 'ods', 'numbers'] },
  { folder: 'Presentations', label: 'Presentation', exts: ['ppt', 'pptx', 'key', 'odp'] },
  { folder: 'Installers', label: 'Installer', exts: ['exe', 'msi', 'dmg', 'pkg', 'apk', 'deb', 'rpm', 'appimage'] },
  { folder: 'Zipped Files', label: 'Archive', exts: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'] },
  { folder: 'Design Files', label: 'Design', exts: ['psd', 'ai', 'sketch', 'fig', 'xd', 'svg', 'indd', 'eps'] },
  { folder: 'E-books', label: 'Book', exts: ['epub', 'mobi', 'azw', 'azw3'] },
  { folder: 'Code & Web', label: 'Code', exts: ['js', 'ts', 'tsx', 'jsx', 'py', 'html', 'htm', 'css', 'json', 'xml', 'java', 'c', 'cpp', 'cs', 'sh', 'ps1', 'yml', 'yaml'] },
];

const SCREENSHOT = /^(screen ?shot|screenshot|screen recording|capture)/i;
const SCAN = /^scan/i;

export function kindOf(file: Pick<ScannedFileMeta, 'name' | 'extension'>): { folder: string; label: string } {
  const ext = file.extension.toLowerCase();
  const kind = KINDS.find((k) => k.exts.includes(ext));
  if (kind?.folder === 'Photos' && SCREENSHOT.test(file.name)) return { folder: 'Screenshots', label: 'Screenshot' };
  if (SCREENSHOT.test(file.name) && kind?.folder === 'Videos') return { folder: 'Screenshots', label: 'Screen Recording' };
  if (SCAN.test(file.name) && (ext === 'pdf' || kind?.folder === 'Photos')) return { folder: 'Scans', label: 'Scan' };
  return kind ? { folder: kind.folder, label: kind.label } : { folder: 'Other Files', label: 'File' };
}

// ---------- Names ----------

/** Names a person can't read: IMG_4021, PXL_2024..., DSC_0012, Scan_003, Untitled, Document (1) */
const CRYPTIC =
  /^(img|image|dsc|dscn|dcim|pxl|mvimg|vid|video|photo|pic|picture|screenshot|screen ?shot|screen recording|scan|scanned|untitled|document|doc|new document|file|download|audio|recording|whatsapp image|whatsapp video|fb[\s_]?img|received|snapchat|signal|telegram)[\s_.\-]*([0-9][0-9_.\-\s]*(at[\s_]*[0-9][0-9_.\s]*)?(am|pm)?(wa\d+)?)?([\s_-]*(copy|\(\d+\)))*$/i;

/** Find a date written inside a name: 20240312, 2024-03-12, 2024_03_12 */
export function dateInName(stem: string): string | null {
  const m = stem.match(/(20\d{2}|19\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function stemOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Remove copy markers and messy separators: "Report_final (1) - Copy" -> "Report final" */
export function tidyStem(stem: string): string {
  let s = stem
    .replace(/^copy of\s+/i, '')
    .replace(/(\s*-\s*copy(\s*\(\d+\))?)+$/i, '')
    .replace(/(\s*\(\d+\))+$/, '')
    .replace(/[_\s]+copy$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ') // dots become spaces, except in numbers like 1.2.3
    .replace(/\s+-\s+|\s*--+\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) s = stem.trim();
  return s;
}

/** Photo and video types: a name made only of numbers there was made by a camera or app */
const MEDIA_EXTS = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif', 'dng',
  'mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv']);

export function isCryptic(name: string): boolean {
  const stem = stemOf(name).trim();
  if (CRYPTIC.test(stem)) return true;
  // "20261130_110447.jpg" (Samsung camera), "1795805751915.jpg" (Android apps), "727.jpg":
  // no words at all, so the name says nothing about the photo.
  // (Documents keep number names: "10045.pdf" may well be an invoice number.)
  const ext = name.slice(stemOf(name).length + 1).toLowerCase();
  return MEDIA_EXTS.has(ext) && !/\p{L}/u.test(stem);
}

// ---------- The 5 questions ----------

export type OfflineLang = 'en' | 'fr' | 'es' | 'hi';

export const OFFLINE_QUESTIONS: ClarifyingQuestion[] = [
  {
    id: 'q1',
    question: 'How should we group your files?',
    whyItMatters: 'This decides the main folders you will see.',
    suggestedOptions: ['By kind (Documents, Photos, Videos...)', 'By year', 'By kind, then by year', 'By kind, then by year and month'],
  },
  {
    id: 'q2',
    question: 'Want name ideas for messy file names?',
    whyItMatters: 'Your files keep their own names. Next to unclear ones (like "IMG_4021 (1).jpg") we show an idea such as "Photo 2024-03-12 (IMG_4021).jpg" that you can use or ignore.',
    suggestedOptions: ['Yes, show me name ideas', 'No, no name ideas'],
  },
  {
    id: 'q3',
    question: 'Put the date at the front of name ideas?',
    whyItMatters: 'Dates at the front keep files in time order when sorted by name.',
    suggestedOptions: ['No dates', 'Yes, like "2024-03-12 - Name"'],
  },
  {
    id: 'q4',
    question: 'What should we do with files not changed in over a year?',
    whyItMatters: 'Moving old files aside makes the files you use every day easier to find.',
    suggestedOptions: ['Put them in an "Old Files" folder', 'Leave them with the rest'],
  },
  {
    id: 'q5',
    question: 'Where should installers and setup files go?',
    whyItMatters: 'Installers are often only needed once and pile up in Downloads.',
    suggestedOptions: ['Their own "Installers" folder', 'Treat them like other files'],
  },
];

const LOCALIZED_QUESTIONS: Record<Exclude<OfflineLang, 'en'>, ClarifyingQuestion[]> = {
  fr: [
    {
      id: 'q1',
      question: 'Comment voulez-vous regrouper vos fichiers ?',
      whyItMatters: 'Cela détermine les dossiers principaux.',
      suggestedOptions: ['Par type (Documents, Photos, Vidéos...)', 'Par année', 'Par type, puis par année', 'Par type, puis par année et mois'],
    },
    {
      id: 'q2',
      question: 'Voulez-vous des idées de noms pour les noms confus ?',
      whyItMatters: 'Vos fichiers gardent leurs noms d’origine sauf si vous choisissez une idée.',
      suggestedOptions: ['Oui, montrer des idées de noms', 'Non, pas d’idées de noms'],
    },
    {
      id: 'q3',
      question: 'Mettre la date devant les idées de noms ?',
      whyItMatters: 'La date devant trie les fichiers par ordre chronologique.',
      suggestedOptions: ['Sans date', 'Oui, comme « 2024-03-12 - Nom »'],
    },
    {
      id: 'q4',
      question: 'Que faire des fichiers inchangés depuis plus d’un an ?',
      whyItMatters: 'Mettre les anciens fichiers à part rend vos dossiers plus clairs.',
      suggestedOptions: ['Les mettre dans « Old Files »', 'Les laisser avec les autres'],
    },
    {
      id: 'q5',
      question: 'Où placer les installateurs et fichiers de configuration ?',
      whyItMatters: 'Les installateurs s’accumulent souvent dans Téléchargements.',
      suggestedOptions: ['Dans leur dossier « Installers »', 'Comme les autres fichiers'],
    },
  ],
  es: [
    {
      id: 'q1',
      question: '¿Cómo quieres agrupar tus archivos?',
      whyItMatters: 'Esto decide las carpetas principales que verás.',
      suggestedOptions: ['Por tipo (Documentos, Fotos, Videos...)', 'Por año', 'Por tipo y luego por año', 'Por tipo, año y mes'],
    },
    {
      id: 'q2',
      question: '¿Quieres ideas de nombres para archivos confusos?',
      whyItMatters: 'Tus archivos mantienen su nombre a menos que elijas una idea.',
      suggestedOptions: ['Sí, mostrar ideas de nombres', 'No, sin ideas de nombres'],
    },
    {
      id: 'q3',
      question: '¿Poner la fecha al frente en las ideas de nombres?',
      whyItMatters: 'Las fechas al inicio mantienen los archivos ordenados por tiempo.',
      suggestedOptions: ['Sin fechas', 'Sí, como "2024-03-12 - Nombre"'],
    },
    {
      id: 'q4',
      question: '¿Qué hacer con los archivos sin cambios hace más de un año?',
      whyItMatters: 'Separar archivos antiguos hace más fácil encontrar los actuales.',
      suggestedOptions: ['Ponerlos en "Old Files"', 'Dejarlos con el resto'],
    },
    {
      id: 'q5',
      question: '¿Dónde guardar los instaladores?',
      whyItMatters: 'Los instaladores suelen acumularse en Descargas.',
      suggestedOptions: ['En su carpeta "Installers"', 'Como los demás archivos'],
    },
  ],
  hi: [
    {
      id: 'q1',
      question: 'आप अपनी फ़ाइलें कैसे समूहित करना चाहते हैं?',
      whyItMatters: 'इससे आपके मुख्य फ़ोल्डर तय होते हैं।',
      suggestedOptions: ['प्रकार के अनुसार (दस्तावेज़, फ़ोटो, वीडियो...)', 'साल के अनुसार', 'प्रकार, फिर साल', 'प्रकार, फिर साल और महीना'],
    },
    {
      id: 'q2',
      question: 'अस्पष्ट फ़ाइल नामों के लिए नाम सुझाव चाहिए?',
      whyItMatters: 'जब तक आप चुनें नहीं, आपकी फ़ाइलें अपना नाम रखती हैं।',
      suggestedOptions: ['हाँ, नाम सुझाव दिखाएं', 'नहीं, कोई सुझाव नहीं'],
    },
    {
      id: 'q3',
      question: 'क्या नाम सुझावों के आगे तारीख लगानी है?',
      whyItMatters: 'आगे तारीख होने से फ़ाइलें समय के क्रम में दिखती हैं।',
      suggestedOptions: ['तारीख नहीं', 'हाँ, जैसे "2024-03-12 - नाम"'],
    },
    {
      id: 'q4',
      question: 'एक साल से अधिक पुरानी फ़ाइलों का क्या करें?',
      whyItMatters: 'पुरानी फ़ाइलें अलग रखने से रोज़ की फ़ाइलें जल्दी मिलती हैं।',
      suggestedOptions: ['"Old Files" फ़ोल्डर में रखें', 'बाकी फ़ाइलों के साथ छोड़ दें'],
    },
    {
      id: 'q5',
      question: 'इंस्टॉलर और सेटअप फ़ाइलें कहाँ रखें?',
      whyItMatters: 'इंस्टॉलर अक्सर डाउनलोड में जमा हो जाते हैं।',
      suggestedOptions: ['अलग "Installers" फ़ोल्डर में', 'बाकी फ़ाइलों की तरह रखें'],
    },
  ],
};

const SUBFOLDER_QUESTION: Record<OfflineLang, ClarifyingQuestion> = {
  en: {
    id: 'q5',
    question: 'What should we do with the subfolders already inside?',
    whyItMatters: 'You can keep your main folders intact or rebuild everything cleanly.',
    suggestedOptions: [
      'Re-group everything into clean folders & subfolders',
      'Keep my existing subfolders and tidy inside each one',
    ],
  },
  fr: {
    id: 'q5',
    question: 'Que faire des sous-dossiers déjà présents ?',
    whyItMatters: 'Gardez vos dossiers principaux ou regroupez tout proprement.',
    suggestedOptions: [
      'Tout regrouper dans des dossiers et sous-dossiers propres',
      'Garder mes sous-dossiers existants et ranger à l’intérieur',
    ],
  },
  es: {
    id: 'q5',
    question: '¿Qué hacer con las subcarpetas que ya existen?',
    whyItMatters: 'Puedes mantener tus carpetas actuales o reagrupar todo.',
    suggestedOptions: [
      'Reagrupar todo en carpetas y subcarpetas limpias',
      'Mantener mis subcarpetas existentes y ordenar dentro',
    ],
  },
  hi: {
    id: 'q5',
    question: 'अंदर पहले से मौजूद सबफ़ोल्डर का क्या करें?',
    whyItMatters: 'आप मुख्य फ़ोल्डर वैसे ही रख सकते हैं या सब कुछ नए सिरे से क्रमबद्ध कर सकते हैं।',
    suggestedOptions: [
      'सब कुछ साफ़ फ़ोल्डर और सबफ़ोल्डर में दोबारा समूहित करें',
      'मेरे मौजूदा सबफ़ोल्डर रखें और हर एक के अंदर साफ करें',
    ],
  },
};

export function getOfflineQuestions(lang: OfflineLang = 'en', hasSubfolders = false): ClarifyingQuestion[] {
  const base = lang === 'en' ? OFFLINE_QUESTIONS : LOCALIZED_QUESTIONS[lang];
  if (!hasSubfolders) return base;
  return [...base.slice(0, 4), SUBFOLDER_QUESTION[lang]];
}

export interface OfflineChoices {
  groupBy: 'kind' | 'year' | 'kindThenYear' | 'kindYearMonth';
  tidyNames: boolean;
  datePrefix: boolean;
  oldFilesAside: boolean;
  installersAside: boolean;
  subfolderMode?: 'regroup' | 'inside';
}

export const DEFAULT_CHOICES: OfflineChoices = {
  groupBy: 'kind',
  tidyNames: true,
  datePrefix: false,
  oldFilesAside: true,
  installersAside: true,
  subfolderMode: 'regroup',
};

const says = (a: string | undefined, re: RegExp) => !!a && re.test(a.toLowerCase());
const saysNo = (a: string | undefined) =>
  says(a, /^\s*(no|non|don'?t|do not|keep|leave|never|nope|treat|sin|dejar|garder|laisser|comme|como|नहीं|रखें|छोड़ें|बाकी)/);

const isSubfolderAnswer = (a: string | undefined) =>
  says(a, /subfolder|re-?group|sous-dossier|regrouper|subcarpeta|reagrupar|सबफ़ोल्डर|समूहित/);

/** Read the 5 answers (in question order). Works with typed answers too, not just the buttons. */
export function choicesFromAnswers(answers: Array<string | undefined>): OfflineChoices {
  const [a1, a2, a3, a4, a5] = answers;
  let groupBy: OfflineChoices['groupBy'] = 'kind';
  if (says(a1, /month|mois|mes|महीन/)) groupBy = 'kindYearMonth';
  else if (says(a1, /year|date|année|año|साल|वर्ष/)) {
    groupBy = says(a1, /kind|type|tipo|प्रकार/) ? 'kindThenYear' : 'year';
  }
  const subAnswer = isSubfolderAnswer(a5);
  const subfolderMode: OfflineChoices['subfolderMode'] =
    subAnswer && says(a5, /keep|inside|garder|intérieur|mantener|dentro|रखें|अंदर/)
      ? 'inside'
      : 'regroup';
  return {
    groupBy,
    tidyNames: a2 ? !saysNo(a2) : DEFAULT_CHOICES.tidyNames,
    datePrefix: a3 ? !saysNo(a3) : DEFAULT_CHOICES.datePrefix,
    oldFilesAside: a4 ? !saysNo(a4) : DEFAULT_CHOICES.oldFilesAside,
    installersAside: subAnswer ? DEFAULT_CHOICES.installersAside : (a5 ? !saysNo(a5) : DEFAULT_CHOICES.installersAside),
    subfolderMode,
  };
}

// ---------- Assessment ----------

export function offlineAssessment(
  files: ScannedFileMeta[],
  lang: OfflineLang = 'en',
  hasSubfolders = false,
): FileAssessmentResponse {
  const counts = new Map<string, number>();
  for (const f of files) {
    const k = kindOf(f).folder;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const cryptic = files.filter((f) => isCryptic(f.name)).length;
  const copies = files.filter((f) => /(\(\d+\)|copy)/i.test(stemOf(f.name))).length;
  const old = files.filter((f) => f.isOld).length;
  const exact = files.filter((f) => f.duplicateOfPath).length;

  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const patterns: string[] = [];
  if (sorted[0]) patterns.push(`Most of your files are ${sorted[0][0].toLowerCase()} (${sorted[0][1]}).`);
  if (cryptic) patterns.push(cryptic === 1 ? "1 file has a name that doesn't say what it is." : `${cryptic} files have names that don't say what they are.`);
  if (copies) patterns.push(`${n(copies, 'file looks like an extra download', 'files look like extra downloads')}, with "(1)" or "Copy" in the name.`);
  if (exact) patterns.push(`${n(exact, 'file is an exact copy', 'files are exact copies')} of another file.`);
  if (old) patterns.push(`${n(old, "file hasn't", "files haven't")} been changed in over a year.`);

  const summaryByLang: Record<OfflineLang, string> = {
    en: `We looked at ${files.length} files and found ${sorted.length} kinds of files. Answer 5 quick questions and we'll sort them for you, right here on your device.`,
    fr: `Nous avons analysé ${files.length} fichiers (${sorted.length} types). Répondez à 5 questions rapides pour les trier sur cet appareil.`,
    es: `Revisamos ${files.length} archivos (${sorted.length} tipos). Responde 5 preguntas rápidas para ordenarlos aquí mismo.`,
    hi: `हमने ${files.length} फ़ाइलें (${sorted.length} प्रकार) देखीं। अपने डिवाइस पर इन्हें व्यवस्थित करने के लिए 5 आसान सवालों के जवाब दें।`,
  };

  return {
    overviewSummary: summaryByLang[lang],
    detectedPatterns: patterns,
    proposedCategories: sorted.map(([name, count]) => ({
      name,
      description: `${count} ${count === 1 ? 'file' : 'files'}`,
      estimatedCount: count,
    })),
    questions: getOfflineQuestions(lang, hasSubfolders),
  };
}

// ---------- Plan ----------

export function offlinePlan(
  files: ScannedFileMeta[],
  choices: OfflineChoices = DEFAULT_CHOICES,
  pathInRootById?: Map<string, string>,
): FileOrganizationPlanResponse {
  const operations: FileOrganizationPlanResponse['operations'] = [];
  const folders = new Map<string, number>();

  for (const f of files) {
    const kind = kindOf(f);
    // Photos: the real 'taken' date when we found one; everything else: last changed
    const date = (f.takenDate ?? f.lastModified).slice(0, 10);
    const year = /^\d{4}/.test(date) ? date.slice(0, 4) : 'Unknown Year';

    // Existing subfolder inside the picked root (for subfolderMode: 'inside')
    const rel = pathInRootById?.get(f.id) ?? f.relativePath ?? f.name;
    const relParts = rel.replace(/\\/g, '/').split('/').filter(Boolean);
    const existingParent = relParts.length > 1 ? relParts.slice(0, -1).join('/') : '';
    const existingTop = relParts.length > 1 ? relParts[0] : '';

    // Folder
    let folder: string;
    let reason: string;
    if (choices.installersAside && kind.folder === 'Installers') {
      folder = choices.subfolderMode === 'inside' && existingTop ? `${existingTop}/Installers` : 'Installers';
      reason = 'Setup file, kept in one place';
    } else if (choices.oldFilesAside && f.isOld) {
      if (choices.subfolderMode === 'inside' && existingTop) {
        folder = `${existingTop}/Old Files`;
      } else {
        folder = `Old Files/${choices.groupBy === 'year' ? year : kind.folder}`;
      }
      reason = 'Not changed in over a year';
    } else if (choices.subfolderMode === 'inside' && existingParent) {
      const parentLast = existingParent.split('/').pop() ?? '';
      if (choices.groupBy === 'year') {
        folder = parentLast === year ? existingParent : `${existingParent}/${year}`;
        reason = `Kept in subfolder; grouped by ${year}`;
      } else if (choices.groupBy === 'kindYearMonth') {
        const month = Number(date.slice(5, 7));
        folder = month ? `${existingParent}/${year}/${monthFolder(month)}` : `${existingParent}/${year}`;
        reason = `Kept in subfolder; dated ${month ? readableDate(date) : year}`;
      } else if (choices.groupBy === 'kindThenYear') {
        const base = parentLast.toLowerCase() === kind.folder.toLowerCase() ? existingParent : `${existingParent}/${kind.folder}`;
        folder = `${base}/${year}`;
        reason = `Kept in subfolder; ${kind.label} from ${year}`;
      } else {
        const alreadyKind = existingParent
          .toLowerCase()
          .split('/')
          .some((seg) => seg === kind.folder.toLowerCase());
        folder = alreadyKind ? existingParent : `${existingParent}/${kind.folder}`;
        reason = `Kept inside ${existingTop}`;
      }
    } else if (choices.groupBy === 'year') {
      folder = year;
      reason = `Last changed in ${year}`;
    } else if (choices.groupBy === 'kindYearMonth') {
      const month = Number(date.slice(5, 7));
      folder = month ? `${kind.folder}/${year}/${monthFolder(month)}` : `${kind.folder}/${year}`;
      reason = `${kind.label} from ${month ? readableDate(date) : year}`;
    } else if (choices.groupBy === 'kindThenYear') {
      folder = `${kind.folder}/${year}`;
      reason = `${kind.label} from ${year}`;
    } else {
      folder = kind.folder;
      reason = `Grouped with other ${kind.folder.toLowerCase()}`;
    }

    // Name
    const originalStem = stemOf(f.name);
    let stem = originalStem;
    let renameNote = '';
    if (choices.tidyNames) {
      if (isCryptic(f.name)) {
        stem = `${kind.label} ${dateInName(originalStem) ?? date}`;
        renameNote = 'unclear name replaced with type and date';
      } else {
        const tidy = tidyStem(originalStem);
        if (tidy !== originalStem) {
          stem = tidy;
          renameNote = 'messy name tidied';
        }
      }
    }
    if (choices.datePrefix && !/^\d{4}-\d{2}-\d{2}/.test(stem) && !stem.endsWith(date)) {
      stem = `${date} - ${stem}`;
      renameNote = renameNote ? `${renameNote}, date added` : 'date added';
    }
    // Photos keep their original camera name inside the new one: "Photo 2024-03-12 (IMG_4021).jpg"
    const newFileName = keepOriginalPhotoName(cleanFileName(stem + f.name.slice(originalStem.length), f.name), f.name);

    folders.set(folder, (folders.get(folder) ?? 0) + 1);
    operations.push({
      fileId: f.id,
      originalPath: f.relativePath || f.name,
      targetFolder: folder,
      newFileName,
      reason: renameNote ? `${reason}; ${renameNote}` : reason,
      wasRenamed: newFileName !== f.name,
    });
  }

  return {
    planSummary: `Sorted ${files.length} files into ${folders.size} folders using built-in rules on your device. Nothing was sent over the internet.`,
    categoriesCreated: [...folders.entries()].map(([folderPath, count]) => ({
      folderPath,
      description: `${count} ${count === 1 ? 'file' : 'files'}`,
    })),
    operations,
  };
}
