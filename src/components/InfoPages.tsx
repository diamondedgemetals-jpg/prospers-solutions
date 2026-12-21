// Help and Terms pages: short, plain language, easy to scan, available in all 4 languages.
import React from "react";
import { ArrowRight } from "lucide-react";
import { useI18n, type Lang } from "../lib/i18n";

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

export const TERMS_DATE = "December 21, 2026";

interface HelpContent {
  steps: Array<[string, string]>;
  faqs: Array<{ q: string; a: string[]; linkResearch?: string }>;
}

const HELP_BY_LANG: Record<Lang, HelpContent> = {
  en: {
    steps: [
      ["Pick your folder or files", "On a computer, tap Pick a Folder (or drag a whole folder in). On a phone, tap Upload Files."],
      ["Answer 5 questions", "Tap an answer for each one. If your folder has subfolders, choose whether to re-group everything or keep them intact and tidy inside each one."],
      ["Check your folders", "Move any file: drag it on a computer, or tap the file then the folder on a phone. Tap a photo thumbnail to preview it, or tap the pencil to rename any file."],
      ["Save", "Tap Save at the bottom. Your files are copied into a new folder called \"Sorted by Prospers\" with today's date."],
      ["Find or undo anytime", "The last screen shows where your files went. On Chrome, Edge, and the Android app, tap Undo Everything to undo."],
    ],
    faqs: [
      {
        q: "Will anything be deleted?",
        a: [
          "No. Prospers copies your files into a new folder and never deletes anything. Your originals stay where they were.",
          "On a computer you can choose \"also remove the old copies\" under More. Each copy is checked first, and Undo puts everything back.",
        ],
      },
      {
        q: "What happens to copies of the same file?",
        a: ["Exact copies go into \"Review Duplicates\", and look-alike photos go into \"Review Similar\". You decide what to delete."],
      },
      {
        q: "Can I undo?",
        a: ["Yes. After saving into a folder on Chrome, Edge, or the Android app, tap Undo Everything. It removes what was saved and puts any moved files back."],
      },
      {
        q: "Will my files be renamed?",
        a: ["Only if you choose. Prospers shows name ideas next to unclear names, like \"Photo 2026-11-30\". Tap Use on the ones you like, or edit any filename right inside its folder."],
      },
      {
        q: "Sort My Photos",
        a: [
          "Just photos? Tap Sort My Photos. They go into year and month folders by the date they were taken. Copies and look-alikes are set aside, up to 500 at a time.",
          "Get AI Name Ideas (free preview) looks only at small previews of unclear photos and suggests names that describe what's inside. Nothing is sent unless you tap it.",
        ],
      },
      {
        q: "What about nested subfolders and software projects?",
        a: ["You can re-group every file and subfolder into clean new folders, or keep your existing subfolders and tidy inside each one. Software projects (websites or apps) are kept intact inside a Projects folder so they keep working."],
      },
      {
        q: "Can I use another language?",
        a: ["Yes! Tap the language button in the top bar to switch between English, French, Spanish, and Hindi. Web Research answers and Organizer questions switch to that language too."],
      },
      {
        q: "What is sent over the internet?",
        a: [
          "Your files stay on your device. To plan your folders we send file names, dates, the subfolder map, and the first line of plain-text files. If AI photo name ideas are on, small previews of unclear photos are sent too.",
          "Turn on Private Mode to send nothing at all. Sorting still works with built-in rules.",
        ],
      },
      {
        q: "Where do my saved files go?",
        a: [
          "Computer (Chrome or Edge): a new folder inside the folder you picked, or in a folder you choose.",
          "Android app: Files app › Documents › Prospers (each save gets its own dated folder).",
          "Other browsers and iPhones: one download in your Downloads folder.",
        ],
      },
      {
        q: "How many files can I sort?",
        a: ["Up to 5,000 files at a time (larger folders continue with Organize Next), or 500 photos per batch with Sort My Photos."],
      },
      {
        q: "What is Web Research?",
        a: ["Type any everyday question in plain language. Prospers checks trusted sources and gives you a clear summary with links."],
        linkResearch: "Open Web Research",
      },
    ],
  },
  fr: {
    steps: [
      ["Choisissez un dossier ou des fichiers", "Sur ordinateur, touchez Choisir un dossier (ou glissez-le). Sur téléphone, touchez Importer des fichiers."],
      ["Répondez à 5 questions", "Touchez une réponse pour chacune. S'il y a des sous-dossiers, choisissez de tout regrouper ou de ranger à l'intérieur."],
      ["Vérifiez vos dossiers", "Déplacez les fichiers par glisser-déposer ou par appui. Touchez la miniature d'une photo pour l'agrandir, ou le crayon pour renommer."],
      ["Enregistrez", "Touchez Enregistrer en bas. Vos fichiers sont copiés dans un nouveau dossier « Sorted by Prospers » daté du jour."],
      ["Retrouvez ou annulez", "Le dernier écran montre où tout se trouve. Sur Chrome, Edge et l'appli Android, touchez Tout annuler."],
    ],
    faqs: [
      {
        q: "Est-ce que des fichiers seront supprimés ?",
        a: [
          "Non. Prospers copie vos fichiers dans un nouveau dossier et ne supprime jamais rien. Vos originaux restent en place.",
          "Sur ordinateur, vous pouvez cocher « retirer aussi les anciens fichiers » sous Plus. Chaque copie est vérifiée avant.",
        ],
      },
      {
        q: "Que deviennent les doublons ?",
        a: ["Les copies exactes vont dans « Review Duplicates » et les photos similaires dans « Review Similar »."],
      },
      {
        q: "Puis-je annuler ?",
        a: ["Oui. Sur Chrome, Edge et l'application Android, touchez Tout annuler après l'enregistrement."],
      },
      {
        q: "Mes fichiers seront-ils renommés ?",
        a: ["Seulement si vous le choisissez. Touchez Utiliser sur les idées de noms, ou modifiez le nom directement dans le dossier."],
      },
      {
        q: "Sous-dossiers et projets logiciels",
        a: ["Les projets logiciels (sites web, applis) sont gardés intacts dans un dossier « Projects » pour qu'ils continuent de fonctionner."],
      },
      {
        q: "Changer de langue",
        a: ["Touchez le bouton de langue en haut pour passer en français, anglais, espagnol ou hindi."],
      },
      {
        q: "Combien de fichiers puis-je trier ?",
        a: ["Jusqu'à 5 000 fichiers à la fois (les dossiers plus grands continuent avec « Organiser les suivants »), ou 500 photos par lot."],
      },
      {
        q: "Où sont enregistrés mes fichiers ?",
        a: ["Ordinateur (Chrome/Edge) : un nouveau dossier choisi par vous. Appli Android : Fichiers › Documents › Prospers. Autres navigateurs : Téléchargements."],
      },
      {
        q: "Qu'est-ce que la Recherche Web ?",
        a: ["Posez une question simple : Prospers vérifie des sources fiables et résume la réponse avec les liens."],
        linkResearch: "Ouvrir la Recherche Web",
      },
    ],
  },
  es: {
    steps: [
      ["Elige tu carpeta o archivos", "En computadora, toca Elegir carpeta (o arrástrala). En teléfono, toca Subir archivos."],
      ["Responde 5 preguntas", "Toca una respuesta para cada una. Si hay subcarpetas, elige reagrupar todo u ordenar dentro de cada una."],
      ["Revisa tus carpetas", "Mueve archivos arrastrando o tocando. Toca la miniatura de una foto para verla en grande o el lápiz para renombrar."],
      ["Guarda", "Toca Guardar abajo. Tus archivos se copian en una nueva carpeta \"Sorted by Prospers\" con la fecha de hoy."],
      ["Encuentra o deshaz", "La pantalla final muestra dónde quedaron. En Chrome, Edge y la app Android, toca Deshacer todo."],
    ],
    faqs: [
      {
        q: "¿Se borrará algún archivo?",
        a: [
          "No. Prospers copia tus archivos en una carpeta nueva y nunca borra nada. Tus originales siguen donde estaban.",
          "En computadora puedes activar «quitar las copias anteriores» en Más. Cada archivo se verifica antes.",
        ],
      },
      {
        q: "¿Qué pasa con los archivos repetidos?",
        a: ["Las copias exactas van a «Review Duplicates» y las fotos parecidas a «Review Similar»."],
      },
      {
        q: "¿Puedo deshacer?",
        a: ["Sí. Después de guardar en Chrome, Edge o la app Android, toca Deshacer todo."],
      },
      {
        q: "¿Se renombran mis archivos?",
        a: ["Solo si tú lo eliges. Toca Usar en las ideas de nombre, o edita cualquier nombre dentro de la carpeta."],
      },
      {
        q: "Subcarpetas y proyectos de software",
        a: ["Los proyectos de código (sitios web o apps) se mantienen intactos dentro de una carpeta «Projects» para que sigan funcionando."],
      },
      {
        q: "¿Puedo cambiar el idioma?",
        a: ["Sí. Toca el botón de idioma arriba para cambiar entre inglés, francés, español e hindi."],
      },
      {
        q: "¿Cuántos archivos puedo ordenar?",
        a: ["Hasta 5,000 archivos por tanda (si hay más, sigue con «Organizar siguientes»), o 500 fotos por lote."],
      },
      {
        q: "¿Dónde se guardan mis archivos?",
        a: ["Computadora (Chrome/Edge): en la carpeta que elegiste. App Android: Archivos › Documentos › Prospers. Otros navegadores: Descargas."],
      },
      {
        q: "¿Qué es la Búsqueda Web?",
        a: ["Haz cualquier pregunta cotidiana. Prospers revisa fuentes confiables y resume la respuesta con enlaces."],
        linkResearch: "Abrir Búsqueda Web",
      },
    ],
  },
  hi: {
    steps: [
      ["फ़ोल्डर या फ़ाइलें चुनें", "कंप्यूटर पर फ़ोल्डर चुनें दबाएं (या खींचकर छोड़ें)। फ़ोन पर फ़ाइलें अपलोड करें दबाएं।"],
      ["5 सवालों के जवाब दें", "हर सवाल का विकल्प चुनें। अगर पहले से सबफ़ोल्डर हैं, तो तय करें कि सबको दोबारा समूहित करें या अंदर ही साफ करें।"],
      ["अपने फ़ोल्डर जांचें", "फ़ाइल को खींचकर या टैप करके बदलें। फ़ोटो को बड़ा देखने के लिए थंबनेल टैप करें, या पेंसिल से नाम बदलें।"],
      ["सहेजें", "नीचे सहेजें दबाएं। आपकी फ़ाइलें आज की तारीख वाले \"Sorted by Prospers\" फ़ोल्डर में कॉपी होंगी।"],
      ["ढूंढें या पूर्ववत करें", "आखिरी स्क्रीन पर पता चलेगा कि फ़ाइलें कहाँ गईं। Chrome, Edge और Android ऐप में \"सब पूर्ववत करें\" उपलब्ध है।"],
    ],
    faqs: [
      {
        q: "क्या कुछ डिलीट होगा?",
        a: [
          "नहीं। Prospers आपकी फ़ाइलें नए फ़ोल्डर में कॉपी करता है और कुछ डिलीट नहीं करता। मूल फ़ाइलें सुरक्षित रहती हैं।",
          "कंप्यूटर पर आप \"अधिक\" के अंदर पुरानी कॉपी हटाने का विकल्प चुन सकते हैं।",
        ],
      },
      {
        q: "एक जैसी फ़ाइलों का क्या होता है?",
        a: ["हूबहू कॉपी \"Review Duplicates\" में और मिलती-जुलती फ़ोटो \"Review Similar\" में रखी जाती हैं।"],
      },
      {
        q: "क्या मैं सब पूर्ववत (Undo) कर सकता हूँ?",
        a: ["हाँ। Chrome, Edge और Android ऐप में सहेजने के बाद \"सब पूर्ववत करें\" दबाएं।"],
      },
      {
        q: "क्या फ़ाइलों के नाम बदल जाएंगे?",
        a: ["सिर्फ़ तभी जब आप चाहें। सुझाव के पास \"उपयोग करें\" दबाएं या सीधे फ़ोल्डर में नया नाम लिखें।"],
      },
      {
        q: "सबफ़ोल्डर और सॉफ्टवेयर प्रोजेक्ट",
        a: ["सॉफ्टवेयर प्रोजेक्ट (वेबसाइट या ऐप) को \"Projects\" फ़ोल्डर के अंदर सुरक्षित रखा जाता है ताकि वे सही से चलते रहें।"],
      },
      {
        q: "क्या भाषा बदली जा सकती है?",
        a: ["हाँ! ऊपर भाषा बटन से English, Français, Español और हिन्दी के बीच तुरंत बदलें।"],
      },
      {
        q: "एक बार में कितनी फ़ाइलें क्रमबद्ध हो सकती हैं?",
        a: ["एक बार में 5,000 फ़ाइलें (ज्यादा होने पर अगली खेप जारी रहती है), या फ़ोटो के लिए 500 प्रति खेप।"],
      },
      {
        q: "मेरी सहेजी गई फ़ाइलें कहाँ जाती हैं?",
        a: ["कंप्यूटर (Chrome/Edge): आपके चुने फ़ोल्डर में। Android ऐप: Files › Documents › Prospers। बाकी ब्राउज़र: Downloads में।"],
      },
      {
        q: "वेब खोज क्या है?",
        a: ["कोई भी आसान सवाल पूछें। Prospers भरोसेमंद स्रोतों को जांचकर लिंक सहित साफ़ जवाब देता है।"],
        linkResearch: "वेब खोज खोलें",
      },
    ],
  },
};

export function HelpPage({ go }: { go: Go }) {
  const { lang, t } = useI18n();
  const content = HELP_BY_LANG[lang];
  return (
    <section className="max-w-xl mx-auto space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t("helpTitle")}</h1>
        <p className="text-sm text-slate-600">{t("helpSubtitle")}</p>
      </div>

      <ol className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
        {content.steps.map(([title, text], i) => (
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
        {t("helpStartBtn")} <ArrowRight className="w-4 h-4" />
      </button>

      <div className="bg-white border border-slate-200 rounded-2xl px-4">
        {content.faqs.map((faq) => (
          <Q key={faq.q} q={faq.q}>
            {faq.a.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
            {faq.linkResearch && (
              <button type="button" onClick={() => go("research")} className="text-blue-700 font-bold underline cursor-pointer">
                {faq.linkResearch}
              </button>
            )}
          </Q>
        ))}
      </div>

      <p className="text-xs text-slate-500 text-center">
        {t("helpTermsIntro")}{" "}
        <button type="button" onClick={() => go("terms")} className="underline text-blue-700 cursor-pointer">
          {t("footerTerms")}
        </button>
        .
      </p>
    </section>
  );
}

const TERMS_BY_LANG: Record<Lang, Array<{ t: string; p: string[] }>> = {
  en: [
    { t: "Who we are", p: ['Prospers Solutions helps you organize files and answer everyday questions. "We" means the owner of Prospers Solutions. "You" means anyone using it.'] },
    { t: "Our name and logo", p: ["The Prospers Solutions name, logo, app icon, and the app itself belong to the owner of Prospers Solutions. Please don't copy them or use them without written permission."] },
    { t: "Your files stay yours", p: ["You own your files. Prospers sorts them on your own device and never uploads the files themselves. To plan your folders it sends file names, dates, subfolder structure, and the first line of plain-text files to our server and an AI service (Google Gemini). If you use AI name ideas for photos, small previews of unclear photos are sent too. Web Research questions are sent so they can be answered.", "Private Mode sends nothing at all."] },
    { t: "You're in control", p: ["Nothing is renamed or deleted unless you choose it, and you see the new layout before saving. Still, files are important: keep a backup of anything you can't replace. Use Undo if something isn't right."] },
    { t: "AI can be wrong", p: ["Name ideas, folder suggestions and research reports are made with AI and may contain mistakes. Check them before you rely on them. They are not legal, financial, medical or other professional advice."] },
    { t: "Free now, paid plans later", p: ["Prospers Solutions is free to use right now. In the future we may offer paid plans. Some features, such as AI photo name ideas, are a free preview today and may become paid features.", "We will tell you before anything costs money, and you will never be charged without agreeing first."] },
    { t: "Fair use", p: ["Use Prospers for lawful purposes only. Don't try to break it, overload it, copy its code, or use it to handle content you don't have the right to use. To keep it running for everyone, there are limits on how many AI requests can be made in a short time."] },
    { t: "No guarantees", p: ['Prospers Solutions is provided "as is". We work hard to keep it safe and reliable, but we can\'t promise it will always work perfectly or be available. As far as the law allows, we are not responsible for lost files, lost data or other losses from using it.'] },
    { t: "Changes", p: ["We may update these terms as Prospers grows. The date at the top will change. If you keep using Prospers after an update, that means you accept the new terms."] },
    { t: "The law", p: ["These terms follow the laws of British Columbia, Canada."] },
    { t: "Questions", p: ["Questions about these terms? Contact us through the Prospers Solutions listing on Google Play."] },
  ],
  fr: [
    { t: "Qui nous sommes", p: ["Prospers Solutions vous aide à organiser vos fichiers et trouver des réponses simples. « Nous » désigne le propriétaire de Prospers Solutions."] },
    { t: "Notre nom et logo", p: ["Le nom, le logo, l’icône et l’application Prospers Solutions appartiennent à leur propriétaire. Merci de ne pas les copier sans autorisation écrite."] },
    { t: "Vos fichiers restent les vôtres", p: ["Vous restez propriétaire de vos fichiers. Prospers les trie sur votre appareil et ne les téléverse jamais. Pour planifier les dossiers, nous envoyons les noms, dates, sous-dossiers et la première ligne des fichiers texte à notre serveur et à Google Gemini. Avec les idées photo IA, de petits aperçus des photos floues sont envoyés.", "Le Mode privé n'envoie rien du tout."] },
    { t: "Vous gardez le contrôle", p: ["Rien n'est renommé ni supprimé sans votre accord. Gardez toutefois une sauvegarde des fichiers irremplaçables et utilisez Tout annuler au besoin."] },
    { t: "L'IA peut se tromper", p: ["Les idées de noms, dossiers et rapports sont générés par IA et peuvent contenir des erreurs. Ils ne remplacent pas un avis juridique, financier ou médical."] },
    { t: "Gratuit maintenant", p: ["Prospers Solutions est gratuit actuellement. Certaines fonctions (comme les idées de noms photo IA) pourront devenir payantes plus tard, toujours avec votre accord préalable."] },
    { t: "Usage raisonnable", p: ["Utilisez Prospers légalement, sans tenter de le surcharger ou de copier son code."] },
    { t: "Aucune garantie", p: ["Prospers Solutions est fourni « tel quel ». Dans la limite permise par la loi, nous ne sommes pas responsables des pertes de fichiers ou de données."] },
    { t: "Modifications", p: ["Ces conditions peuvent être mises à jour. La date en haut changera en conséquence."] },
    { t: "Loi applicable", p: ["Ces conditions suivent les lois de la Colombie-Britannique, Canada."] },
    { t: "Questions", p: ["Des questions ? Contactez-nous via la page Prospers Solutions sur Google Play."] },
  ],
  es: [
    { t: "Quiénes somos", p: ["Prospers Solutions te ayuda a ordenar tus archivos y responder preguntas cotidianas."] },
    { t: "Nombre y logotipo", p: ["El nombre, el logotipo, el ícono y la app Prospers Solutions pertenecen a su propietario. No los copies sin permiso por escrito."] },
    { t: "Tus archivos son tuyos", p: ["Prospers ordena tus archivos en tu dispositivo y nunca sube los archivos originales. Solo envía nombres, fechas, estructura de subcarpetas y la primera línea de archivos de texto a Google Gemini. Si usas ideas de nombre IA para fotos, se envían vistas pequeñas de fotos poco claras.", "El Modo privado no envía nada."] },
    { t: "Tú tienes el control", p: ["Nada se renombra ni se borra sin tu elección. Mantén siempre copia de seguridad de archivos importantes y usa Deshacer si algo no quedó bien."] },
    { t: "La IA puede equivocarse", p: ["Las sugerencias y reportes son generados por IA y pueden contener errores. No constituyen asesoría legal, financiera ni médica."] },
    { t: "Gratis hoy, planes pagos luego", p: ["Prospers Solutions es gratis hoy. Algunas funciones en vista gratuita podrían ser de pago en el futuro, siempre avisándote antes."] },
    { t: "Uso justo", p: ["Usa Prospers solo para fines legales y sin intentar sobrecargar el servicio o copiar su código."] },
    { t: "Sin garantías", p: ["Prospers Solutions se ofrece «tal cual». En la medida permitida por la ley, no somos responsables por pérdida de datos o archivos."] },
    { t: "Cambios", p: ["Podemos actualizar estos términos cambiando la fecha superior."] },
    { t: "Ley aplicable", p: ["Estos términos se rigen por las leyes de Columbia Británica, Canadá."] },
    { t: "Preguntas", p: ["Contáctanos a través de la ficha de Prospers Solutions en Google Play."] },
  ],
  hi: [
    { t: "हम कौन हैं", p: ["Prospers Solutions आपकी फ़ाइलें व्यवस्थित करने और रोज़मर्रा के सवालों के जवाब देने में मदद करता है।"] },
    { t: "हमारा नाम और लोगो", p: ["Prospers Solutions का नाम, लोगो, ऐप आइकन और ऐप इसके स्वामी के हैं। लिखित अनुमति के बिना इनकी नकल न करें।"] },
    { t: "आपकी फ़ाइलें आपकी हैं", p: ["फ़ाइलें आपके डिवाइस पर ही क्रमबद्ध होती हैं और मूल फ़ाइलें कभी अपलोड नहीं होतीं। फ़ोल्डर योजना के लिए सिर्फ़ नाम, तारीख, सबफ़ोल्डर जानकारी और टेक्स्ट की पहली पंक्ति Google Gemini को भेजी जाती है।", "प्राइवेट मोड में कुछ भी नहीं भेजा जाता।"] },
    { t: "नियंत्रण आपके हाथ में", p: ["आपकी मर्ज़ी के बिना कुछ भी रीनेम या डिलीट नहीं होता। फिर भी महत्वपूर्ण फ़ाइलों का बैकअप रखें।"] },
    { t: "AI से गलती हो सकती है", p: ["सुझाव और खोज रिपोर्ट AI द्वारा बनाई जाती हैं। इन्हें कानूनी, वित्तीय या चिकित्सकीय सलाह न मानें।"] },
    { t: "अभी मुफ़्त", p: ["Prospers Solutions अभी मुफ़्त है। भविष्य में कुछ सुविधाएँ सशुल्क हो सकती हैं, लेकिन बिना आपकी सहमति कोई शुल्क नहीं लिया जाएगा।"] },
    { t: "उचित उपयोग", p: ["ऐप का उपयोग केवल वैध कार्यों के लिए करें और सेवा पर अनुचित दबाव न डालें।"] },
    { t: "कोई गारंटी नहीं", p: ["यह सेवा \"जैसी है\" प्रदान की जाती है। कानून की अनुमति के भीतर किसी डेटा हानि के लिए हम उत्तरदायी नहीं हैं।"] },
    { t: "बदलाव", p: ["हम इन शर्तों को अपडेट कर सकते हैं; ऊपर दी गई तारीख बदल जाएगी।"] },
    { t: "कानून", p: ["ये शर्तें ब्रिटिश कोलंबिया, कनाडा के कानूनों के अंतर्गत हैं।"] },
    { t: "सवाल", p: ["किसी सवाल के लिए Google Play पर Prospers Solutions लिस्टिंग के माध्यम से संपर्क करें।"] },
  ],
};

export function TermsPage({ go }: { go: Go }) {
  const { lang, t } = useI18n();
  const sections = TERMS_BY_LANG[lang];
  return (
    <article className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t("termsTitle")}</h1>
        <p className="text-xs text-slate-500">{t("termsUpdated")} {TERMS_DATE}</p>
        <p className="text-sm text-slate-600">{t("termsIntro")}</p>
      </header>

      {sections.map((s, idx) => (
        <section key={s.t} className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900">
            {idx + 1}. {s.t}
          </h2>
          <div className="text-sm text-slate-600 leading-relaxed space-y-1.5">
            {s.p.map((text, pIdx) => (
              <p key={pIdx}>{text}</p>
            ))}
          </div>
        </section>
      ))}

      <button
        type="button"
        onClick={() => go("how-it-works")}
        className="text-sm font-bold text-blue-700 underline cursor-pointer"
      >
        {t("termsBackToHelp")}
      </button>
    </article>
  );
}
