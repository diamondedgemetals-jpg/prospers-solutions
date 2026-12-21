import {
  isPhoneApp,
  isSmallDevice,
  saveFile,
  writeToPhone,
  ensurePhoneStoragePermission,
  freePhoneRunFolder,
  deletePhoneRunFolder,
  deletePhoneFiles,
  PHONE_SAVE_FOLDER,
} from "../lib/saveFile";
import {
  PHOTO_EXTS,
  VIDEO_EXTS,
  bestDate,
  fingerprintPicture,
  groupSimilar,
  readCameraDate,
  toLocalStamp,
  makePreview,
} from "../lib/photoTools";
import { findProjectRoots, projectFolder, projectFor } from "../lib/projects";
import { keepOriginalPhotoName, photoPlan } from "../lib/photoPlanner";
import { apiFetch, readJson } from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  choicesFromAnswers,
  isCryptic,
  kindOf,
  offlineAssessment,
  offlinePlan,
} from "../lib/offlinePlanner";
import React, { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { FolderBoard, PhotoThumb } from "./FolderBoard";
import { StepLine } from "./StepLine";
import { NameIdea } from "./NameIdea";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderInput,
  FolderSync,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
  Images,
  Lightbulb,
  Sparkles,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import type {
  ClarifyingQuestion,
  FileAssessmentResponse,
  FileOrganizationOperation,
  FileOrganizationPlanResponse,
  ProposedFileCategory,
  ScannedFileMeta,
} from "../types/files";
import {
  SUMMARY_FILE_NAME,
  isOurSortedFolder,
  SCRIPTS_README,
  STARTER_STYLES,
  buildScripts,
  cleanFileName,
  cleanFolderPath,
  cleanSegment,
  findExactDuplicates,
  isOldFile,
  loadSavedStyles,
  makeDestinationsUnique,
  asNameIdea,
  splitBySize,
  runFolderName,
  storeSavedStyles,
  type FilingStyle,
  type ScriptMove,
} from "../lib/organizerSafety";

// Minimal Web File System Access API type declarations for modern Chromium browsers
interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
    id?: string;
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandle>;
}

interface LocalFileRecord {
  meta: ScannedFileMeta;
  file: File;
  /** Path inside the folder the user picked (no top folder name) */
  pathInRoot: string;
  parentHandle?: FileSystemDirectoryHandle;
}

/** One file the app actually wrote to disk, so it can be undone. */
interface AppliedEntry {
  fileId: string;
  from: string;
  to: string;
  moved: boolean;
  destDir: FileSystemDirectoryHandle;
  destName: string;
}

type OrganizerStage =
  | "select"
  | "assessing"
  | "questions"
  | "organizing"
  | "review"
  | "applying"
  | "done";

const MAX_FILES = 5000;
const MAX_TOTAL_FOLDER_FILES = 25000;
const CLIENT_ORGANIZE_CHUNK = 200;
const CLIENT_PREVIEW_CHUNK = 20;
const LIST_INITIAL_ROWS = 100;
const LIST_ROWS_STEP = 150;
const TERMS_AGREED_KEY = "prospers.termsAgreed.v1";
/** Most photo previews sent to the AI in one run (the rest get date-based name ideas) */
const PREVIEW_LIMIT = 60;
/** Sort My Photos: how many photos go through in one run (the user taps "Next" for the rest) */
export const PHOTO_BATCH = 500;
/** Sort My Photos can take a whole phone gallery: it is worked through 500 at a time */
const MAX_PHOTO_FILES = 20000;
const fileCap = (photoMode: boolean) => (photoMode ? MAX_PHOTO_FILES : MAX_TOTAL_FOLDER_FILES);
/** Folders inside folders: deep enough for any real project; only a guard against loops. */
const MAX_DEPTH = 40;
const MAX_SNIPPETS = 150;
const MAX_HASH_BYTES = 200 * 1024 * 1024;
const DUPLICATES_FOLDER = "Review Duplicates";
const SKIP_NAMES = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  "node_modules",
]);

function parentDirOf(pathInRoot: string): string {
  const parts = pathInRoot.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join("/") : "(top folder)";
}

/** Summarize every subfolder in a large directory so Gemini sees the whole tree before asking 5 questions. */
function buildSubfolderSummary(records: LocalFileRecord[], maxFolders = 200) {
  const map = new Map<string, { count: number; exts: Map<string, number> }>();
  for (const r of records) {
    const folder = parentDirOf(r.pathInRoot);
    let entry = map.get(folder);
    if (!entry) {
      entry = { count: 0, exts: new Map() };
      map.set(folder, entry);
    }
    entry.count++;
    const ext = r.meta.extension || "other";
    entry.exts.set(ext, (entry.exts.get(ext) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, maxFolders)
    .map(([folder, info]) => ({
      folder,
      count: info.count,
      topTypes: Array.from(info.exts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([ext, n]) => `${ext} (${n})`),
    }));
}

/** Round-robin sample across every subfolder so no subfolder is hidden by the 160-file assess cap. */
function buildStratifiedSample(records: LocalFileRecord[], limit = 160): ScannedFileMeta[] {
  if (records.length <= limit) return records.map((r) => r.meta);
  const buckets = new Map<string, ScannedFileMeta[]>();
  for (const r of records) {
    const folder = parentDirOf(r.pathInRoot);
    const list = buckets.get(folder) ?? [];
    list.push(r.meta);
    buckets.set(folder, list);
  }
  const queues = Array.from(buckets.values());
  const out: ScannedFileMeta[] = [];
  let idx = 0;
  while (out.length < limit) {
    let pickedAny = false;
    for (const q of queues) {
      if (idx < q.length) {
        out.push(q[idx]);
        pickedAny = true;
        if (out.length >= limit) break;
      }
    }
    if (!pickedAny) break;
    idx++;
  }
  return out;
}

const TEXT_PREVIEW_EXTENSIONS = new Set([
  "txt",
  "md",
  "csv",
  "json",
  "tsv",
  "log",
  "html",
  "xml",
  "yml",
  "yaml",
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function isSkippedPath(path: string): boolean {
  return path
    .split("/")
    .some(
      (seg) =>
        SKIP_NAMES.has(seg) ||
        isOurSortedFolder(seg) ||
        seg.startsWith("."),
    );
}

async function readSafeSnippet(
  file: File,
  ext: string,
): Promise<string | undefined> {
  if (!TEXT_PREVIEW_EXTENSIONS.has(ext) || file.size > 256 * 1024) {
    return undefined;
  }
  try {
    const slice = file.slice(0, 200);
    const text = await slice.text();
    return text.replace(/\s+/g, " ").trim().slice(0, 120);
  } catch {
    return undefined;
  }
}

async function fingerprintFile(file: File): Promise<string | null> {
  if (file.size > MAX_HASH_BYTES || !globalThis.crypto?.subtle) return null;
  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await file.arrayBuffer(),
    );
    return Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  } catch {
    return null;
  }
}

async function fileExists(
  dir: FileSystemDirectoryHandle,
  name: string,
): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function ensureSubfolder(
  base: FileSystemDirectoryHandle,
  folderPath: string,
): Promise<FileSystemDirectoryHandle> {
  let curr = base;
  for (const part of folderPath.split("/").filter(Boolean)) {
    curr = await curr.getDirectoryHandle(part, { create: true });
  }
  return curr;
}

async function writeTextFile(
  dir: FileSystemDirectoryHandle,
  name: string,
  text: string,
) {
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(text);
  await w.close();
}

/** A folder name that isn't taken yet: "Name", then "Name (2)", "Name (3)"... */
async function freeFolderName(dir: FileSystemDirectoryHandle, wanted: string): Promise<string> {
  const taken = async (name: string) => {
    try {
      await dir.getDirectoryHandle(name);
      return true;
    } catch {
      return fileExists(dir, name);
    }
  };
  let name = wanted;
  for (let n = 2; await taken(name); n++) name = `${wanted} (${n})`;
  return name;
}

/** Copy a file into a folder under a name that is guaranteed not to replace anything. */
async function writeWithoutOverwrite(
  dir: FileSystemDirectoryHandle,
  wantedName: string,
  data: Blob,
): Promise<string> {
  const dot = wantedName.lastIndexOf(".");
  const stem = dot > 0 ? wantedName.slice(0, dot) : wantedName;
  const ext = dot > 0 ? wantedName.slice(dot) : "";
  let name = wantedName;
  let n = 2;
  while (await fileExists(dir, name)) {
    name = `${stem} (${n})${ext}`;
    n++;
  }
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(data);
  await w.close();
  const written = await handle.getFile();
  if (written.size !== data.size) {
    throw new Error(`Copy check failed for ${name}`);
  }
  return name;
}

/** Read every file inside dropped folders, keeping each file's path (like the folder picker does). */
async function readDroppedEntries(entries: FileSystemEntry[]): Promise<File[]> {
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry, path: string, depth: number): Promise<void> => {
    if (depth > 40 || isSkippedPath(entry.name)) return;
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)).catch(() => null);
      if (!file) return;
      Object.defineProperty(file, "webkitRelativePath", { value: path ? `${path}/${entry.name}` : entry.name });
      out.push(file);
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const here = path ? `${path}/${entry.name}` : entry.name;
    // The browser hands folder contents over in batches: keep asking until it's empty
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej)).catch(() => []);
      if (batch.length === 0) break;
      for (const child of batch) await walk(child, here, depth + 1);
    }
  };
  for (const e of entries) await walk(e, "", 0);
  return out;
}

/** Chrome/Edge on a computer can write sorted folders straight into a folder (no ZIP). */
function canSaveIntoFolders(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as DirectoryPickerWindow;
  let topLevel = true;
  try {
    topLevel = window.self === window.top;
  } catch {
    topLevel = false;
  }
  return typeof win.showDirectoryPicker === "function" && topLevel && !isPhoneApp() && !isSmallDevice();
}

/** Browser: normal download. Phone app: save + Share sheet (see lib/saveFile). */
function triggerDownload(blob: Blob, fileName: string): Promise<string> {
  return saveFile(blob, fileName);
}

export function FileOrganizerWorkspace({ isActive = true }: { isActive?: boolean }) {
  const { lang, t } = useI18n();
  const [stage, setStage] = useState<OrganizerStage>("select");
  const [command, setCommand] = useState<string>(
    "Organize my files into categories of similar items and clean up messy filenames.",
  );
  const [records, setRecords] = useState<LocalFileRecord[]>([]);
  const [rootDirHandle, setRootDirHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [folderLabel, setFolderLabel] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [iframePickerFallbackNote, setIframePickerFallbackNote] =
    useState<boolean>(false);
  const [scanLimitNote, setScanLimitNote] = useState<string>("");
  const [scanProgress, setScanProgress] = useState<string>("");
  const [organizeProgress, setOrganizeProgress] = useState<string>("");

  // Offline Mode: 'private' = user chose to keep everything on this device,
  // 'auto' = the server could not be reached, '' = using the AI server
  const [privateMode, setPrivateMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("prospers.privateMode") === "1";
    } catch {
      return false;
    }
  });
  // Let the AI look at small previews of photos with unclear names, so its name ideas say what's in them
  const [photoLook, setPhotoLook] = useState<boolean>(() => {
    try {
      return localStorage.getItem("prospers-photo-look") !== "off";
    } catch {
      return true;
    }
  });
  // Sort My Photos: optional AI name ideas (only when the user taps the button)
  const [photoAi, setPhotoAi] = useState<{ state: "idle" | "working" | "done" | "error"; note: string }>({
    state: "idle",
    note: "",
  });
  const [offlineReason, setOfflineReason] = useState<"" | "private" | "auto">(
    "",
  );

  // Filing Styles (saved in this browser only)
  const [savedStyles, setSavedStyles] = useState<FilingStyle[]>([]);
  const [activeStyleId, setActiveStyleId] = useState<string>("");
  const [styleNameDraft, setStyleNameDraft] = useState<string>("");
  const [styleSavedNote, setStyleSavedNote] = useState<string>("");

  // Step 1 Assessment & 5 Questions state
  const [overviewSummary, setOverviewSummary] = useState<string>("");
  const [detectedPatterns, setDetectedPatterns] = useState<string[]>([]);
  const [proposedCategories, setProposedCategories] = useState<
    ProposedFileCategory[]
  >([]);
  const [questions, setQuestions] = useState<ClarifyingQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // Remember Terms agreement after first acceptance so repeat runs take fewer taps
  const [userAgreedToOrganize, setUserAgreedToOrganize] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TERMS_AGREED_KEY) === "1";
    } catch {
      return false;
    }
  });

  // Step 2 Organization Blueprint & Execution state
  const [planSummary, setPlanSummary] = useState<string>("");
  const [operations, setOperations] = useState<FileOrganizationOperation[]>([]);
  // Review screen: drag-and-click folders (default) or the detailed list
  const [reviewView, setReviewView] = useState<"folders" | "list">("folders");
  const [selectedFolderFilter, setSelectedFolderFilter] =
    useState<string>("ALL");
  const [listLimit, setListLimit] = useState<number>(LIST_INITIAL_ROWS);
  // Photo preview modal state (shared by Folders and List views)
  const [previewOp, setPreviewOp] = useState<FileOrganizationOperation | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const previewDialogRef = useRef<HTMLDialogElement | null>(null);
  // Finish step: "Other ways to save" panel, and plain steps for finding the saved files
  const [showMoreSave, setShowMoreSave] = useState<boolean>(false);
  // Where the last save went (the user's own folder, or one they chose), for Undo
  const [appliedDestDir, setAppliedDestDir] = useState<FileSystemDirectoryHandle | null>(null);
  const [appliedFolderReused, setAppliedFolderReused] = useState<boolean>(false);
  // Android direct save tracking for in-app Undo Everything
  const [appliedPhoneRunFolder, setAppliedPhoneRunFolder] = useState<string>("");
  const [appliedPhoneFiles, setAppliedPhoneFiles] = useState<string[]>([]);
  // Sort My Photos & large folders in parts: every part goes into the same folder
  const photoSaveRef = useRef<{ dest: FileSystemDirectoryHandle; runFolder: string } | null>(null);
  const folderSaveRef = useRef<{ dest: FileSystemDirectoryHandle; runFolder: string } | null>(null);
  const phonePhotoRunRef = useRef<string | null>(null);
  const phoneFolderRunRef = useRef<string | null>(null);
  const [whereSteps, setWhereSteps] = useState<string[]>([]);
  const [removeOriginalsOnApply, setRemoveOriginalsOnApply] =
    useState<boolean>(false);
  const [applyProgressCount, setApplyProgressCount] = useState<number>(0);
  const [appliedSummaryMessage, setAppliedSummaryMessage] =
    useState<string>("");
  const [isBuildingZip, setIsBuildingZip] = useState<boolean>(false);
  const [appliedEntries, setAppliedEntries] = useState<AppliedEntry[]>([]);
  const [appliedRunFolder, setAppliedRunFolder] = useState<string>("");
  const [undoState, setUndoState] = useState<"idle" | "working" | "done">(
    "idle",
  );

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const appendModeRef = useRef<boolean>(false);
  // "Sort My Photos": when true, the next scan goes straight to a sorted photo plan
  const photoModeRef = useRef<boolean>(false);
  const [photoRun, setPhotoRun] = useState<boolean>(false);
  // Big photo & folder picks are worked through in parts: the rest wait here
  const photoQueueRef = useRef<LocalFileRecord[]>([]);
  const [photoBatch, setPhotoBatch] = useState<{ part: number; parts: number; total: number } | null>(null);
  const folderQueueRef = useRef<LocalFileRecord[]>([]);
  const [folderBatch, setFolderBatch] = useState<{ part: number; parts: number; total: number } | null>(null);

  const filesById = useMemo(() => {
    const map = new Map<string, File>();
    for (const r of records) map.set(r.meta.id, r.file);
    return map;
  }, [records]);

  // Keep native <dialog closedby="any"> synced with previewOp (+ Safari backdrop click fallback)
  useEffect(() => {
    const dlg = previewDialogRef.current;
    if (!dlg) return;
    if (previewOp) {
      const file = filesById.get(previewOp.fileId);
      const url = file ? URL.createObjectURL(file) : "";
      setPreviewUrl(url);
      if (!dlg.open) dlg.showModal();
      return () => {
        if (url) URL.revokeObjectURL(url);
        setPreviewUrl("");
      };
    } else if (dlg.open) {
      dlg.close();
    }
  }, [previewOp, filesById]);

  useEffect(() => {
    const dlg = previewDialogRef.current;
    if (!dlg) return;
    const onClose = () => setPreviewOp(null);
    dlg.addEventListener("close", onClose);
    const hasClosedBy = typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype;
    const onClick = (event: MouseEvent) => {
      if (hasClosedBy || event.target !== dlg) return;
      const rect = dlg.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dlg.close();
    };
    dlg.addEventListener("click", onClick);
    return () => {
      dlg.removeEventListener("close", onClose);
      dlg.removeEventListener("click", onClick);
    };
  }, []);

  // Android Back button: close preview dialog or step back inside Organizer before switching tabs
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!isActive) return;
      if (previewOp && previewDialogRef.current?.open) {
        previewDialogRef.current.close();
        e.preventDefault();
        return;
      }
      if (stage === "done") {
        setStage("review");
        e.preventDefault();
      } else if (stage === "review") {
        setStage(photoRun ? "select" : "questions");
        e.preventDefault();
      } else if (stage === "questions") {
        setStage("select");
        e.preventDefault();
      }
    };
    window.addEventListener("prospers:back", onBack);
    return () => window.removeEventListener("prospers:back", onBack);
  }, [isActive, previewOp, stage, photoRun]);

  useEffect(() => {
    setSavedStyles(loadSavedStyles());
  }, []);

  const allStyles = useMemo(
    () => [...savedStyles, ...STARTER_STYLES],
    [savedStyles],
  );
  const activeStyle = allStyles.find((s) => s.id === activeStyleId);

  const totalSizeBytes = useMemo(
    () => records.reduce((acc, r) => acc + r.meta.sizeBytes, 0),
    [records],
  );

  const health = useMemo(() => {
    const dupes = records.filter((r) => r.meta.duplicateOfPath);
    return {
      duplicateCount: dupes.length,
      duplicateBytes: dupes.reduce((acc, r) => acc + r.meta.sizeBytes, 0),
      oldCount: records.filter((r) => r.meta.isOld).length,
      crypticCount: records.filter((r) => isCryptic(r.meta.name)).length,
    };
  }, [records]);

  // Photo runs have one folder per month: show just the main groups as tabs (Photos, Review Similar...)
  const tabFor = (folder: string) => (photoRun ? folder.split("/")[0] : folder);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const op of operations) {
      if (!op.approved) continue;
      const tab = photoRun ? op.targetFolder.split("/")[0] : op.targetFolder;
      counts.set(tab, (counts.get(tab) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [operations, photoRun]);

  const folderCount = useMemo(
    () => new Set(operations.filter((o) => o.approved).map((o) => o.targetFolder)).size,
    [operations],
  );

  const filteredOperations = useMemo(() => {
    if (selectedFolderFilter === "ALL") return operations;
    return operations.filter((op) => tabFor(op.targetFolder) === selectedFolderFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operations, selectedFolderFilter, photoRun]);

  useEffect(() => {
    setListLimit(LIST_INITIAL_ROWS);
  }, [selectedFolderFilter, reviewView]);

  const approvedCount = operations.filter((o) => o.approved).length;
  const renamedCount = operations.filter(
    (o) => o.approved && o.wasRenamed,
  ).length;

  const resetOrganizer = () => {
    photoSaveRef.current = null;
    folderSaveRef.current = null;
    phonePhotoRunRef.current = null;
    phoneFolderRunRef.current = null;
    appendModeRef.current = false;
    photoModeRef.current = false;
    photoQueueRef.current = [];
    folderQueueRef.current = [];
    setPhotoBatch(null);
    setFolderBatch(null);
    setPhotoRun(false);
    setStage("select");
    setRecords([]);
    setRootDirHandle(null);
    setFolderLabel("");
    setErrorMessage("");
    setScanLimitNote("");
    setScanProgress("");
    setOrganizeProgress("");
    setOverviewSummary("");
    setDetectedPatterns([]);
    setProposedCategories([]);
    setQuestions([]);
    setAnswers({});
    setPlanSummary("");
    setOperations([]);
    setSelectedFolderFilter("ALL");
    setListLimit(LIST_INITIAL_ROWS);
    setPreviewOp(null);
    setApplyProgressCount(0);
    setAppliedSummaryMessage("");
    setWhereSteps([]);
    setShowMoreSave(false);
    setAppliedEntries([]);
    setAppliedRunFolder("");
    setAppliedPhoneRunFolder("");
    setAppliedPhoneFiles([]);
    setUndoState("idle");
    setStyleSavedNote("");
    setOfflineReason("");
  };

  const togglePrivateMode = (on: boolean) => {
    setPrivateMode(on);
    try {
      localStorage.setItem("prospers.privateMode", on ? "1" : "0");
    } catch {
      // private windows may block saving; the switch still works for this visit
    }
  };

  /** Show the 5 questions and pre-fill answers (saved Filing Style first, then suggestions). */
  const showQuestions = (data: FileAssessmentResponse, offline: boolean) => {
    setOverviewSummary(data.overviewSummary);
    setDetectedPatterns(data.detectedPatterns ?? []);
    setProposedCategories(data.proposedCategories ?? []);
    setQuestions(data.questions ?? []);
    const initialAnswers: Record<string, string> = {};
    (data.questions ?? []).forEach((q, idx) => {
      // Filing Style answers were written for the AI questions, so they only apply online
      const fromStyle = offline ? "" : activeStyle?.answers[idx]?.trim();
      initialAnswers[q.id] = fromStyle || q.suggestedOptions?.[0] || "";
    });
    setAnswers(initialAnswers);
    try {
      setUserAgreedToOrganize(localStorage.getItem(TERMS_AGREED_KEY) === "1");
    } catch {
      // keep existing value
    }
    setStyleSavedNote("");
    setStage("questions");
  };

  /** Flags old files and exact copies, then shows the scan. */
  const finishScan = async (scanned: LocalFileRecord[], hitLimit: boolean, isQueuedBatch = false) => {
    const cap = fileCap(photoModeRef.current);
    setScanLimitNote(
      hitLimit
        ? `That's a lot of files, so we took the first ${cap.toLocaleString()}. Sort these, then run it again for the rest.`
        : "",
    );
    // Sort My Photos: up to PHOTO_BATCH photos per run, the rest wait for "Sort Next"
    if (photoModeRef.current && !isQueuedBatch && scanned.length > PHOTO_BATCH) {
      const total = scanned.length;
      photoQueueRef.current = scanned.slice(PHOTO_BATCH);
      scanned = scanned.slice(0, PHOTO_BATCH);
      setPhotoBatch({ part: 1, parts: Math.ceil(total / PHOTO_BATCH), total });
    }
    // File Organizer: up to MAX_FILES (5,000) files per run, the rest wait for "Organize Next"
    if (!photoModeRef.current && !isQueuedBatch && scanned.length > MAX_FILES) {
      const total = scanned.length;
      folderQueueRef.current = scanned.slice(MAX_FILES);
      scanned = scanned.slice(0, MAX_FILES);
      setFolderBatch({ part: 1, parts: Math.ceil(total / MAX_FILES), total });
    }
    const now = new Date();
    for (const r of scanned) {
      r.meta.isOld = isOldFile(r.meta.lastModified, now);
      r.meta.duplicateOfPath = undefined;
    }

    const byId = new Map(scanned.map((r) => [r.meta.id, r]));
    setScanProgress("Checking for exact copies...");
    const extraToKeeper = await findExactDuplicates(
      scanned.map((r) => ({
        id: r.meta.id,
        sizeBytes: r.meta.sizeBytes,
        lastModified: r.meta.lastModified,
        pathInRoot: r.pathInRoot,
      })),
      (id) => fingerprintFile(byId.get(id)!.file),
      (done, total) =>
        setScanProgress(`Checking for exact copies... ${done} of ${total}`),
    );
    for (const [extraId, keeperId] of extraToKeeper) {
      const extra = byId.get(extraId);
      const keeper = byId.get(keeperId);
      if (extra && keeper) extra.meta.duplicateOfPath = keeper.pathInRoot;
    }
    // Real "taken" dates for photos and videos (camera info → file name → last changed)
    const media = scanned.filter(
      (r) => PHOTO_EXTS.has(r.meta.extension) || VIDEO_EXTS.has(r.meta.extension),
    );
    for (let i = 0; i < media.length; i++) {
      const r = media[i];
      const camera = await readCameraDate(r.file, r.meta.extension);
      const best = bestDate(r.meta.name, r.meta.lastModified, camera);
      r.meta.takenDate = best.taken;
      r.meta.dateSource = best.source;
      if (i % 25 === 0)
        setScanProgress(`Reading photo dates... ${i + 1} of ${media.length}`);
    }

    if (photoModeRef.current) {
      await finishPhotoSort(scanned);
      return;
    }
    setScanProgress("");
    setRecords([...scanned]);
  };

  /** "Sort My Photos": find look-alikes, then go straight to the sorted review screen. */
  const finishPhotoSort = async (scanned: LocalFileRecord[]) => {
    const pictures = scanned.filter(
      (r) =>
        !r.meta.duplicateOfPath &&
        PHOTO_EXTS.has(r.meta.extension) &&
        !/^(screen ?shot|screenshot|scan)/i.test(r.meta.name),
    );
    const candidates = [];
    for (let i = 0; i < pictures.length; i++) {
      const r = pictures[i];
      if (i % 10 === 0)
        setScanProgress(`Comparing photos for look-alikes... ${i + 1} of ${pictures.length}`);
      const fingerprint = await fingerprintPicture(r.file, r.meta.extension);
      if (fingerprint) {
        candidates.push({
          id: r.meta.id,
          fingerprint,
          sizeBytes: r.meta.sizeBytes,
          taken: r.meta.takenDate ?? "",
          hasCameraDate: r.meta.dateSource === "camera",
        });
      }
    }
    const byId = new Map(scanned.map((r) => [r.meta.id, r]));
    for (const [extraId, keeperId] of groupSimilar(candidates)) {
      const extra = byId.get(extraId);
      const keeper = byId.get(keeperId);
      if (extra && keeper) {
        extra.meta.similarToPath = keeper.pathInRoot;
        // Editing or re-sending often removes the camera info: use the original's date instead
        if (extra.meta.dateSource !== "camera" && keeper.meta.takenDate) {
          extra.meta.takenDate = keeper.meta.takenDate;
          extra.meta.dateSource = keeper.meta.dateSource;
        }
      }
    }

    const plan = photoPlan(scanned.map((r) => r.meta));
    const ops: FileOrganizationOperation[] = plan.operations.map((op) => {
      const meta = byId.get(op.fileId)?.meta;
      return asNameIdea(
        {
          ...op,
          approved: true,
          tag: meta?.duplicateOfPath ? "duplicate" : meta?.similarToPath ? "similar" : "normal",
        } as FileOrganizationOperation,
        meta?.name ?? op.newFileName,
      );
    });
    setRecords([...scanned]);
    setPlanSummary(plan.planSummary);
    setOperations(makeDestinationsUnique(ops));
    setSelectedFolderFilter("ALL");
    setOfflineReason("private");
    setPhotoRun(true);
    setPhotoAi({ state: "idle", note: "" });
    setScanProgress("");
    setStage("review");
  };

  /** "Sort Next 500": the next batch of the photos the user already picked. */
  const sortNextPhotos = async () => {
    const queue = photoQueueRef.current;
    if (queue.length === 0) return;
    const next = queue.slice(0, PHOTO_BATCH);
    photoQueueRef.current = queue.slice(PHOTO_BATCH);
    const part = (photoBatch?.part ?? 1) + 1;
    setPhotoBatch((b) => (b ? { ...b, part } : b));
    // Fresh screen for this batch; the picked folder (if any) stays connected
    setOperations([]);
    setPlanSummary("");
    setAppliedEntries([]);
    setAppliedRunFolder("");
    setAppliedPhoneRunFolder("");
    setAppliedPhoneFiles([]);
    setAppliedSummaryMessage("");
    setWhereSteps([]);
    setShowMoreSave(false);
    setUndoState("idle");
    setErrorMessage("");
    for (const r of next) {
      r.meta.duplicateOfPath = undefined;
      r.meta.similarToPath = undefined;
    }
    photoModeRef.current = true;
    setStage("select");
    setScanProgress(`Getting the next ${next.length} photos ready...`);
    await finishScan(next, false, true);
  };

  /** "Organize Next": the next batch (up to 5,000) of a very large folder. */
  const organizeNextFiles = async () => {
    const queue = folderQueueRef.current;
    if (queue.length === 0) return;
    const next = queue.slice(0, MAX_FILES);
    folderQueueRef.current = queue.slice(MAX_FILES);
    const part = (folderBatch?.part ?? 1) + 1;
    setFolderBatch((b) => (b ? { ...b, part } : b));
    setOperations([]);
    setPlanSummary("");
    setAppliedEntries([]);
    setAppliedRunFolder("");
    setAppliedPhoneRunFolder("");
    setAppliedPhoneFiles([]);
    setAppliedSummaryMessage("");
    setWhereSteps([]);
    setShowMoreSave(false);
    setUndoState("idle");
    setErrorMessage("");
    photoModeRef.current = false;
    setStage("select");
    setScanProgress(`Getting the next ${next.length} files ready...`);
    await finishScan(next, false, true);
  };

  /** One tap: pick photos, then everything else happens automatically. */
  const startPhotoSort = () => {
    resetOrganizer();
    photoModeRef.current = true;
    const win = window as DirectoryPickerWindow;
    // Computers with Chrome/Edge: pick a whole folder (also allows organizing in place)
    if (typeof win.showDirectoryPicker === "function" && !isPhoneApp()) {
      void handlePickDeviceFolder();
    } else {
      // Phones and other browsers: the photo picker
      photosInputRef.current?.click();
    }
  };

  const buildRecord = async (
    file: File,
    index: number,
    pathInRoot: string,
    relativePath: string,
    snippetsSoFar: number,
    parentHandle?: FileSystemDirectoryHandle,
  ): Promise<LocalFileRecord> => {
    const ext = getFileExtension(file.name);
    const snippet =
      snippetsSoFar < MAX_SNIPPETS
        ? await readSafeSnippet(file, ext)
        : undefined;
    return {
      file,
      pathInRoot,
      parentHandle,
      meta: {
        id: `file_${index}`,
        name: file.name,
        relativePath,
        extension: ext,
        sizeBytes: file.size,
        // Local time, so a file saved at 9 pm in BC isn't labelled with tomorrow's date
        lastModified: toLocalStamp(new Date(file.lastModified || Date.now())),
        previewSnippet: snippet,
      },
    };
  };

  // Scan via standard <input type="file"> (works in every browser & iframe!)
  const ingestFileList = async (
    fileList: FileList | File[],
    sourceName?: string,
    append = false,
  ) => {
    const all = Array.from(fileList).filter((f) => {
      const rel =
        (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
        f.name;
      return !isSkippedPath(rel);
    });
    if (all.length === 0) {
      setErrorMessage("We could not find any files to organize there.");
      return;
    }
    const cap = fileCap(photoModeRef.current);
    const arr = all.slice(0, cap);

    setErrorMessage("");
    setScanProgress(`Reading ${arr.length} files...`);
    const incoming: LocalFileRecord[] = [];
    let snippets = append ? records.filter((r) => !!r.meta.previewSnippet).length : 0;

    for (let i = 0; i < arr.length; i++) {
      const file = arr[i];
      const relPath =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name;
      // Folder picker paths start with the picked folder's own name; scripts need the path inside it
      const pathInRoot = relPath.includes("/")
        ? relPath.split("/").slice(1).join("/")
        : relPath;
      const rec = await buildRecord(file, i + 1, pathInRoot, relPath, snippets);
      if (rec.meta.previewSnippet) snippets++;
      incoming.push(rec);
    }

    let combined = incoming;
    if (append && records.length > 0) {
      const seen = new Set(records.map((r) => `${r.pathInRoot}|${r.meta.sizeBytes}|${r.meta.lastModified}`));
      const extras = incoming.filter((r) => !seen.has(`${r.pathInRoot}|${r.meta.sizeBytes}|${r.meta.lastModified}`));
      combined = [...records, ...extras].map((r, idx) => ({
        ...r,
        meta: { ...r.meta, id: `file_${idx + 1}` },
      }));
    } else {
      const inferredFolder =
        sourceName ||
        (incoming[0]?.meta.relativePath.includes("/")
          ? incoming[0].meta.relativePath.split("/")[0]
          : `${incoming.length} selected files`);
      setRootDirHandle(null);
      setFolderLabel(inferredFolder);
    }

    await finishScan(combined, all.length > cap || combined.length > cap);
  };

  // Scan recursively via File System Access API (enables direct in-place folder & file changes!)
  /** Pick a folder (or use one that was dragged onto the page). */
  const handlePickDeviceFolder = async (dropped?: FileSystemDirectoryHandle) => {
    setErrorMessage("");
    const win = window as DirectoryPickerWindow;

    if (dropped || typeof win.showDirectoryPicker === "function") {
      try {
        const dirHandle = dropped ?? (await win.showDirectoryPicker!({ mode: "readwrite" }));
        // A dropped folder starts read-only: ask once, so we can save right back into it
        let canWrite = !dropped;
        if (dropped) {
          try {
            const h = dropped as unknown as {
              requestPermission?: (o: { mode: string }) => Promise<string>;
            };
            canWrite = (await h.requestPermission?.({ mode: "readwrite" })) === "granted";
          } catch {
            canWrite = false;
          }
        }
        const scanned: LocalFileRecord[] = [];
        let hitLimit = false;
        let tooDeep = 0;
        let snippets = 0;
        setScanProgress("Reading your folder...");

        const walkDirectory = async (
          currentHandle: FileSystemDirectoryHandle,
          prefix: string,
          depth: number,
        ) => {
          if (depth > MAX_DEPTH) {
            tooDeep++;
            return;
          }
          const iterable = currentHandle as unknown as {
            values: () => AsyncIterable<
              FileSystemFileHandle | FileSystemDirectoryHandle
            >;
          };
          for await (const entry of iterable.values()) {
            if (isSkippedPath(entry.name)) continue;
            if (scanned.length >= fileCap(photoModeRef.current)) {
              hitLimit = true;
              return;
            }
            const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.kind === "file") {
              const file = await (entry as FileSystemFileHandle).getFile();
              const rec = await buildRecord(
                file,
                scanned.length + 1,
                relPath,
                relPath,
                snippets,
                currentHandle,
              );
              if (rec.meta.previewSnippet) snippets++;
              scanned.push(rec);
              if (scanned.length % 100 === 0)
                setScanProgress(
                  `Reading your folder... ${scanned.length} files`,
                );
            } else if (entry.kind === "directory") {
              await walkDirectory(
                entry as FileSystemDirectoryHandle,
                relPath,
                depth + 1,
              );
            }
          }
        };

        await walkDirectory(dirHandle, "", 0);
        if (scanned.length === 0) {
          setScanProgress("");
          setErrorMessage(
            "That folder did not contain any visible files to organize.",
          );
          return;
        }

        // Without permission to write, Save Everything will ask where to save instead
        setRootDirHandle(canWrite ? dirHandle : null);
        setFolderLabel(dirHandle.name);
        await finishScan(scanned, hitLimit);
        if (tooDeep > 0) {
          // Never skip files without saying so
          setScanLimitNote((prev) =>
            `${prev ? prev + " " : ""}${tooDeep} ${tooDeep === 1 ? "folder was" : "folders were"} buried more than ${MAX_DEPTH} folders deep, so ${tooDeep === 1 ? "it was" : "they were"} left exactly as ${tooDeep === 1 ? "it is" : "they are"}.`,
          );
        }
        return;
      } catch (err) {
        setScanProgress("");
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.toLowerCase().includes("aborted") ||
          msg.toLowerCase().includes("user gesture")
        ) {
          return;
        }
        if (dropped) {
          setErrorMessage("We couldn't open that folder. Try the Pick a Folder button instead.");
          return;
        }
        // Cross-origin preview iframe blocks showDirectoryPicker -> open the standard folder picker
        setIframePickerFallbackNote(true);
        folderInputRef.current?.click();
        return;
      }
    }

    // Fallback for Safari / Firefox / mobile browsers
    folderInputRef.current?.click();
  };

  // Filing Styles
  const chooseStyle = (id: string) => {
    setActiveStyleId(id);
    const style = allStyles.find((s) => s.id === id);
    if (style) setCommand(style.command);
  };

  const deleteStyle = (id: string) => {
    const next = savedStyles.filter((s) => s.id !== id);
    setSavedStyles(next);
    storeSavedStyles(next);
    if (activeStyleId === id) setActiveStyleId("");
  };

  const saveCurrentAsStyle = () => {
    const name = styleNameDraft.trim();
    if (!name) return;
    const style: FilingStyle = {
      id: `style-${Date.now()}`,
      name,
      command,
      answers: questions.map((q) => (answers[q.id] ?? "").trim()),
      createdAt: new Date().toISOString(),
    };
    const next = [
      style,
      ...savedStyles.filter((s) => s.name.toLowerCase() !== name.toLowerCase()),
    ];
    setSavedStyles(next);
    const ok = storeSavedStyles(next);
    setActiveStyleId(style.id);
    setStyleNameDraft("");
    setStyleSavedNote(
      ok
        ? `Saved "${name}". Next time, pick it at the start and your answers fill in for you.`
        : "This browser would not let us save. Private windows often block saving.",
    );
  };

  // STEP 1: Run First Assessment -> Returns 5 Tailored Questions
  const handleRunFirstAssessment = async () => {
    if (records.length === 0) return;
    setErrorMessage("");
    setStage("assessing");

    const metas = records.map((r) => r.meta);
    const hasSubfolders = records.some((r) => r.pathInRoot.includes("/"));
    const noInternet =
      typeof navigator !== "undefined" && navigator.onLine === false;
    if (privateMode || noInternet) {
      setOfflineReason(privateMode ? "private" : "auto");
      showQuestions(offlineAssessment(metas, lang, hasSubfolders), true);
      return;
    }

    try {
      const sample = buildStratifiedSample(records, 160);
      const subfolderSummary = buildSubfolderSummary(records, 200);
      const response = await apiFetch("/api/files/assess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command,
          files: sample,
          subfolderSummary,
          totalFileCount: metas.length,
          hasSubfolders,
          language: lang,
        }),
      });
      const data = (await readJson(
        response,
      )) as unknown as FileAssessmentResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Could not assess the selected files.");
      }
      setOfflineReason("");
      showQuestions(data, false);
    } catch (err) {
      // Server asleep, offline, or out of AI quota: keep going with the built-in rules
      console.warn("Switching to Offline Mode:", err);
      setOfflineReason("auto");
      showQuestions(offlineAssessment(metas, lang, hasSubfolders), true);
    }
  };

  // STEP 2: User Answers the 5 Questions + Agrees -> Agent Organizes & Suggests Names
  const handleAgreeAndOrganize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAgreedToOrganize) return;
    try {
      localStorage.setItem(TERMS_AGREED_KEY, "1");
    } catch {
      // private window may block saving; continue
    }

    setErrorMessage("");
    setOrganizeProgress("");
    setStage("organizing");

    const pathInRootById = new Map(records.map((r) => [r.meta.id, r.pathInRoot]));
    const parsedChoices = choicesFromAnswers(questions.map((q) => answers[q.id]));

    try {
      const formattedAnswers = questions.map((q) => ({
        question: q.question,
        answer:
          (answers[q.id] ?? "").trim() ||
          q.suggestedOptions[0] ||
          "Use best judgment",
      }));

      // Exact copies never need the AI: they always go to "Review Duplicates"
      const toAi = records
        .filter((r) => !r.meta.duplicateOfPath)
        .map((r) => r.meta);
      const aiOps: FileOrganizationPlanResponse["operations"] = [];
      let summary = "";

      if (toAi.length > 0 && offlineReason) {
        const plan = offlinePlan(toAi, parsedChoices, pathInRootById);
        aiOps.push(...plan.operations);
        summary = plan.planSummary;
      } else if (toAi.length > 0) {
        // Photos with unclear names get small previews (up to PREVIEW_LIMIT, ~2.4 MB total)
        const sendFiles: Array<ScannedFileMeta & { preview?: string }> = toAi.map((m) => ({ ...m }));
        if (photoLook) {
          const byIdRec = new Map(records.map((r) => [r.meta.id, r]));
          let budget = 2_400_000;
          let made = 0;
          for (const m of sendFiles) {
            if (made >= PREVIEW_LIMIT || budget <= 0) break;
            if (!isCryptic(m.name) || !PHOTO_EXTS.has(m.extension.toLowerCase())) continue;
            const rec = byIdRec.get(m.id);
            if (!rec) continue;
            const preview = await makePreview(rec.file, m.extension.toLowerCase());
            if (!preview || preview.length > 300_000) continue;
            m.preview = preview;
            budget -= preview.length;
            made++;
          }
        }

        // Chunk into <=200 files AND <=20 image previews per request so big folders never time out
        const chunks: Array<typeof sendFiles> = [];
        const withPreviews = sendFiles.filter((f) => !!f.preview);
        const withoutPreviews = sendFiles.filter((f) => !f.preview);
        for (let i = 0; i < withPreviews.length; i += CLIENT_PREVIEW_CHUNK) {
          chunks.push(withPreviews.slice(i, i + CLIENT_PREVIEW_CHUNK));
        }
        for (let i = 0; i < withoutPreviews.length; i += CLIENT_ORGANIZE_CHUNK) {
          chunks.push(withoutPreviews.slice(i, i + CLIENT_ORGANIZE_CHUNK));
        }

        const seenFolders = new Set<string>();
        let processed = 0;
        let failedChunks = 0;
        setOrganizeProgress(`Sorting your files... 0 of ${toAi.length}`);

        for (const chunk of chunks) {
          try {
            const response = await apiFetch("/api/files/organize", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                command,
                files: chunk,
                proposedCategories,
                answers: formattedAnswers,
                existingFolders: Array.from(seenFolders).slice(0, 200),
                language: lang,
              }),
            });
            const data = (await readJson(
              response,
            )) as unknown as FileOrganizationPlanResponse & { error?: string };
            if (!response.ok) {
              throw new Error(
                data.error || "Unable to generate the organization blueprint.",
              );
            }
            const chunkOps = data.operations ?? [];
            aiOps.push(...chunkOps);
            for (const op of chunkOps) {
              if (op.targetFolder) seenFolders.add(cleanFolderPath(op.targetFolder));
            }
            if (!summary && data.planSummary) summary = data.planSummary;
          } catch (err) {
            console.warn("Chunk fell back to offline rules:", err);
            failedChunks++;
            const fallback = offlinePlan(chunk, parsedChoices, pathInRootById);
            aiOps.push(...fallback.operations);
            for (const op of fallback.operations) {
              seenFolders.add(cleanFolderPath(op.targetFolder));
            }
          }
          processed += chunk.length;
          setOrganizeProgress(`Sorting your files... ${processed} of ${toAi.length}`);
        }

        if (failedChunks === chunks.length) {
          setOfflineReason("auto");
          summary = `We couldn't reach the server, so we sorted your files with built-in rules.`;
        } else if (failedChunks > 0) {
          summary = `${summary} (Part of this folder used built-in rules because the AI was busy.)`.trim();
        }
      }

      // Every file is accounted for exactly once, whatever the AI sent back:
      // a file listed twice keeps its first spot, and a file the AI skipped is sorted by type.
      const byId = new Map(records.map((r) => [r.meta.id, r]));
      const placed = new Set<string>();
      const firstPass = aiOps.filter((op) => {
        const rec = byId.get(op.fileId);
        if (!rec || rec.meta.duplicateOfPath || placed.has(op.fileId)) return false;
        placed.add(op.fileId);
        return true;
      });
      const skippedByAi = toAi.filter((m) => !placed.has(m.id));
      if (skippedByAi.length > 0) {
        for (const op of offlinePlan(skippedByAi, parsedChoices, pathInRootById).operations) {
          firstPass.push({ ...op, reason: `${op.reason} (sorted by type)` });
        }
      }

      const merged: FileOrganizationOperation[] = [];
      for (const op of firstPass) {
        const rec = byId.get(op.fileId)!;
        const aiName = cleanFileName(op.newFileName, rec.meta.name);
        const keptName = keepOriginalPhotoName(aiName, rec.meta.name);
        merged.push(
          asNameIdea(
            {
              ...op,
              // Clean the folder now, so what's on screen is exactly what gets saved.
              // "Old Files" / "Archive" is only for files untouched for over a year.
              targetFolder: (() => {
                const folder = cleanFolderPath(op.targetFolder);
                if (!/^(old files|archives?)(\/|$)/i.test(folder) || rec.meta.isOld) return folder;
                return cleanFolderPath(folder.replace(/^(old files|archives?)\/?/i, "") || kindOf(rec.meta).folder);
              })(),
              newFileName: keptName,
              wasRenamed: false,
              approved: true,
              tag: rec.meta.isOld ? "archive" : "normal",
            } as FileOrganizationOperation,
            rec.meta.name,
          ),
        );
      }
      for (const rec of records) {
        if (!rec.meta.duplicateOfPath) continue;
        merged.push({
          fileId: rec.meta.id,
          originalPath: rec.meta.relativePath,
          targetFolder: DUPLICATES_FOLDER,
          newFileName: rec.meta.name,
          reason: `Exact copy of ${rec.meta.duplicateOfPath}`,
          wasRenamed: false,
          approved: true,
          tag: "duplicate",
        });
      }

      // Software projects only work while their files stay together: categorize them intact inside Projects/<name>
      const roots = findProjectRoots(records.map((r) => r.pathInRoot));
      const projectFiles = new Map<string, number>();
      if (roots.length > 0) {
        for (const op of merged) {
          const rec = byId.get(op.fileId);
          const root = rec ? projectFor(rec.pathInRoot, roots) : null;
          if (!rec || !root) continue;
          const name = root.split("/").pop() || root;
          projectFiles.set(name, (projectFiles.get(name) ?? 0) + 1);
          Object.assign(op, {
            approved: true,
            targetFolder: projectFolder(rec.pathInRoot, root),
            newFileName: rec.meta.name,
            suggestedName: undefined,
            wasRenamed: false,
            tag: "normal",
            reason: `Software project "${name}" kept intact inside Projects`,
          });
        }
      }
      const projectNote =
        projectFiles.size > 0
          ? ` ${projectFiles.size === 1 ? "1 software project" : `${projectFiles.size} software projects`} (${[...projectFiles]
              .map(([n, c]) => `${n}, ${c} files`)
              .join("; ")}) ${projectFiles.size === 1 ? "was" : "were"} kept intact inside Projects so ${projectFiles.size === 1 ? "it keeps" : "they keep"} working.`
          : "";

      const dupNote =
        health.duplicateCount > 0
          ? ` ${health.duplicateCount === 1 ? "1 exact copy" : `${health.duplicateCount} exact copies`} (${formatBytes(health.duplicateBytes)}) ${health.duplicateCount === 1 ? "was" : "were"} set aside in "${DUPLICATES_FOLDER}" so you can decide what to delete.`
          : "";
      setPlanSummary(
        (summary || `Organized ${merged.length} files into clean folders.`) +
          dupNote +
          projectNote,
      );
      setOperations(makeDestinationsUnique(merged));
      setSelectedFolderFilter("ALL");
      setOrganizeProgress("");
      setStage("review");
    } catch (err) {
      setOrganizeProgress("");
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Unable to organize files right now. Please try again.",
      );
      setStage("questions");
    }
  };

  /** Approved operations with clean names and no two files landing on the same spot. */
  const finalApprovedOps = () => {
    const byId = new Map(records.map((r) => [r.meta.id, r]));
    const cleaned = operations
      .filter((o) => o.approved && byId.has(o.fileId))
      .map((o) => {
        const rec = byId.get(o.fileId)!;
        return {
          ...o,
          targetFolder: cleanFolderPath(o.targetFolder),
          newFileName: cleanFileName(o.newFileName, rec.meta.name),
        };
      });
    return { ops: makeDestinationsUnique(cleaned), byId };
  };

  // Apply directly to the user's folder. Everything goes into ONE new folder, nothing is overwritten,
  // and originals are only removed (if the user asked) after the copy is checked.
  const handleApplyDirectlyToDisk = async (
    dest: FileSystemDirectoryHandle | null = rootDirHandle,
    destLabel: string = folderLabel,
    reuseRunFolder?: string,
  ): Promise<boolean> => {
    if (!dest) return false;
    const { ops, byId } = finalApprovedOps();
    if (ops.length === 0) return false;
    // Originals can only be removed when saving inside the folder they came from
    const mayRemove = dest === rootDirHandle && !photoRun;

    setErrorMessage("");
    setApplyProgressCount(0);
    setStage("applying");

    // A brand-new folder every time (photo parts reuse theirs on purpose)
    const runFolder = reuseRunFolder ?? (await freeFolderName(dest, runFolderName()));
    const entries: AppliedEntry[] = [];
    let failed = 0;

    try {
      const runDir = await dest.getDirectoryHandle(runFolder, {
        create: true,
      });

      for (const op of ops) {
        const rec = byId.get(op.fileId)!;
        try {
          const targetDir = await ensureSubfolder(runDir, op.targetFolder);
          const writtenName = await writeWithoutOverwrite(
            targetDir,
            op.newFileName,
            rec.file,
          );
          let moved = false;
          if (mayRemove && removeOriginalsOnApply && rec.parentHandle) {
            try {
              await rec.parentHandle.removeEntry(rec.meta.name);
              moved = true;
            } catch {
              // Original is locked or in use: keep it, the organized copy is still there
            }
          }
          entries.push({
            fileId: op.fileId,
            from: rec.pathInRoot,
            to: `${runFolder}/${op.targetFolder}/${writtenName}`,
            moved,
            destDir: targetDir,
            destName: writtenName,
          });
        } catch {
          failed++;
        }
        setApplyProgressCount(entries.length + failed);
      }

      // Leave undo instructions inside the new folder, so undo works even after the tab is closed
      const moves: ScriptMove[] = entries
        .filter((e) => e.moved)
        .map((e) => ({ from: e.from, to: e.to }));
      const undoDir = await runDir.getDirectoryHandle("_Undo", {
        create: true,
      });
      if (moves.length > 0) {
        const scripts = buildScripts(moves);
        await writeTextFile(undoDir, "Undo-Organize.ps1", scripts.undoWindows);
        await writeTextFile(undoDir, "Undo-Organize.sh", scripts.undoMac);
        await writeTextFile(undoDir, "README.txt", SCRIPTS_README);
      } else {
        await writeTextFile(
          undoDir,
          "README.txt",
          `Your original files were not touched.\nTo undo, simply delete the folder "${runFolder}".\n`,
        );
      }
      await writeTextFile(
        undoDir,
        "file-list.json",
        JSON.stringify(
          entries.map(({ from, to, moved }) => ({ from, to, moved })),
          null,
          2,
        ),
      );

      setAppliedEntries(entries);
      setAppliedRunFolder(runFolder);
      setAppliedDestDir(dest);
      setAppliedPhoneRunFolder("");
      setAppliedPhoneFiles([]);
      setAppliedFolderReused(Boolean(reuseRunFolder));
      setUndoState("idle");
      const movedCount = moves.length;
      const leftPhotos = photoQueueRef.current.length;
      const leftFiles = folderQueueRef.current.length;
      setAppliedSummaryMessage(
        `Saved ${entries.length} ${photoRun ? "photos" : "files"} into the folder "${runFolder}" inside "${destLabel}". ` +
          (movedCount > 0
            ? `${movedCount} originals were moved. You can undo below, or later with the file in "${runFolder}/_Undo".`
            : "Your original files were not touched.") +
          (failed > 0
            ? ` ${failed} files could not be copied and were left exactly where they were.`
            : "") +
          (leftPhotos > 0
            ? ` ${leftPhotos.toLocaleString()} more photos are waiting: tap "Sort Next" below.`
            : leftFiles > 0
              ? ` ${leftFiles.toLocaleString()} more files are waiting: tap "Organize Next" below.`
              : ""),
      );
      setWhereSteps([
        `Open your "${destLabel}" folder on this computer.`,
        `Inside it, open the folder called "${runFolder}".`,
        `Your ${photoRun ? "photos are sorted by year and month" : "files are sorted into folders"} in there.` +
          (movedCount > 0 ? "" : ` Your original ${photoRun ? "photos are" : "files are"} still where they were.`),
      ]);
      setStage("done");
      return true;
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `${err.message} Your original files were not changed.`
          : 'Your browser blocked writing to that folder. Tap "More", then "Download as one file (ZIP)".',
      );
      setStage("review");
      return false;
    }
  };

  // In-app undo: puts moved files back and removes the new folder (desktop & Android app)
  const handleUndoApply = async () => {
    if (isPhoneApp() && appliedPhoneRunFolder) {
      setUndoState("working");
      setErrorMessage("");
      let problems = 0;
      if (appliedFolderReused) {
        problems = await deletePhoneFiles(appliedPhoneFiles);
      } else {
        try {
          await deletePhoneRunFolder(appliedPhoneRunFolder);
        } catch {
          problems = 1;
        }
      }
      setUndoState("done");
      setAppliedSummaryMessage(
        problems === 0
          ? appliedFolderReused
            ? `Undone. The ${appliedPhoneFiles.length} items from this part were removed from "${appliedPhoneRunFolder}". Your originals were never touched.`
            : `Undone. "${appliedPhoneRunFolder}" was removed from Documents › ${PHONE_SAVE_FOLDER}. Your originals were never touched.`
          : `Mostly undone. ${problems} items need a manual check inside Documents › ${PHONE_SAVE_FOLDER} › ${appliedPhoneRunFolder}.`,
      );
      return;
    }

    if (!appliedDestDir || !appliedRunFolder) return;
    setUndoState("working");
    setErrorMessage("");
    const byId = new Map(records.map((r) => [r.meta.id, r]));
    let problems = 0;

    for (const entry of appliedEntries) {
      if (!entry.moved) continue;
      const rec = byId.get(entry.fileId);
      if (!rec?.parentHandle) {
        problems++;
        continue;
      }
      try {
        if (await fileExists(rec.parentHandle, rec.meta.name)) {
          problems++; // something new is already there; leave both alone
          continue;
        }
        const copy = await (
          await entry.destDir.getFileHandle(entry.destName)
        ).getFile();
        const back = await rec.parentHandle.getFileHandle(rec.meta.name, {
          create: true,
        });
        const w = await back.createWritable();
        await w.write(copy);
        await w.close();
        if ((await back.getFile()).size !== copy.size)
          throw new Error("size mismatch");
      } catch {
        problems++;
      }
    }

    if (problems === 0 && appliedFolderReused) {
      // Earlier batch parts live in this folder too: only take out what this save added
      for (const entry of appliedEntries) {
        try {
          await entry.destDir.removeEntry(entry.destName);
        } catch {
          problems++;
        }
      }
    } else if (problems === 0) {
      try {
        await appliedDestDir.removeEntry(appliedRunFolder, { recursive: true });
      } catch {
        problems++;
      }
    }

    setUndoState("done");
    setAppliedSummaryMessage(
      problems === 0
        ? appliedFolderReused
          ? `Undone. The ${appliedEntries.length} items from this part were taken back out of "${appliedRunFolder}". Your originals were never touched.`
          : `Undone. Every file is back where it was, and "${appliedRunFolder}" was removed.`
        : `Mostly undone. ${problems} files need a manual check, so "${appliedRunFolder}" was kept. Nothing was deleted.`,
    );
  };

  /** Name for what we save: "Your photos - Sorted by Prospers (part 2 of 3)" */
  const saveBaseName = () => {
    const label = cleanSegment(folderLabel || "My files").slice(0, 60) || "My files";
    const base = `${label} - Sorted by Prospers`;
    if (photoBatch && photoBatch.parts > 1) return `${base} (part ${photoBatch.part} of ${photoBatch.parts})`;
    if (folderBatch && folderBatch.parts > 1) return `${base} (part ${folderBatch.part} of ${folderBatch.parts})`;
    return base;
  };

  const summaryText = (ops: FileOrganizationOperation[]) =>
    [
      `Prospers Solutions — Organized Folder Summary`,
      `Date: ${new Date().toLocaleString()}`,
      `Total Files Organized: ${ops.length}`,
      `Folders Created: ${new Set(ops.map((o) => o.targetFolder)).size}`,
      `Your original files were not changed.`,
      ``,
      `File Mapping (Before -> After):`,
      ...ops.map(
        (o) =>
          `- ${o.originalPath}  -->  ${o.targetFolder}/${o.newFileName} (${o.reason})`,
      ),
    ].join("\n");

  // ONE TAP Download. Phone app: straight into Documents/Prospers/<timestamped folder> with Undo.
  // Browsers: ZIP download(s), split automatically if it's too big for this device's memory.
  const handleDownloadOrganizedZip = async () => {
    const { ops, byId } = finalApprovedOps();
    if (ops.length === 0 || isBuildingZip) return;
    setIsBuildingZip(true);
    setErrorMessage("");
    const baseName = saveBaseName();
    const leftPhotos = photoQueueRef.current.length;
    const leftFiles = folderQueueRef.current.length;
    const nextNote =
      leftPhotos > 0
        ? ` ${leftPhotos.toLocaleString()} more photos are waiting: tap "Sort Next" below.`
        : leftFiles > 0
          ? ` ${leftFiles.toLocaleString()} more files are waiting: tap "Organize Next" below.`
          : "";

    try {
      // Phone app: write each file into a unique dated folder ("Sorted by Prospers - ..."), with in-app Undo.
      if (isPhoneApp()) {
        await ensurePhoneStoragePermission();
        const reuseTarget =
          (photoRun && phonePhotoRunRef.current) ||
          (!photoRun && folderBatch && phoneFolderRunRef.current) ||
          null;
        const phoneFolder = reuseTarget ?? (await freePhoneRunFolder(runFolderName()));
        const writtenPaths: string[] = [];
        let saved = 0;
        try {
          for (const op of ops) {
            const relPath = `${phoneFolder}/${op.targetFolder}/${op.newFileName}`;
            await writeToPhone(relPath, byId.get(op.fileId)!.file);
            writtenPaths.push(relPath);
            saved++;
            if (saved % 10 === 0) setApplyProgressCount(saved);
          }
          const summaryPath = `${phoneFolder}/${SUMMARY_FILE_NAME}`;
          await writeToPhone(summaryPath, new Blob([summaryText(ops)], { type: "text/plain" }));
          if (photoRun) phonePhotoRunRef.current = phoneFolder;
          else if (folderBatch) phoneFolderRunRef.current = phoneFolder;
          setAppliedEntries([]);
          setAppliedDestDir(null);
          setAppliedPhoneRunFolder(phoneFolder);
          setAppliedPhoneFiles(writtenPaths);
          setAppliedFolderReused(Boolean(reuseTarget));
          setAppliedRunFolder(phoneFolder);
          setUndoState("idle");
          setAppliedSummaryMessage(
            `Saved ${ops.length} files to Documents › ${PHONE_SAVE_FOLDER} › ${phoneFolder}. Your original files were not changed.${nextNote}`,
          );
          setWhereSteps([
            "Open your phone's Files app.",
            `Go to Documents › ${PHONE_SAVE_FOLDER} › ${phoneFolder}.`,
            "Your sorted folders are in there.",
          ]);
          setStage("done");
          return;
        } catch (err) {
          if (saved > 0) {
            throw new Error(
              `Saved ${saved} of ${ops.length} files to Documents › ${PHONE_SAVE_FOLDER} › ${phoneFolder}, then the phone stopped us (it may be full). Nothing was deleted.`,
            );
          }
          console.warn("Direct save refused, using the Share menu instead:", err);
          // Older phones: fall through to a ZIP + Share menu
        }
      }

      const limit = isSmallDevice() ? 400 * 1024 * 1024 : 1536 * 1024 * 1024;
      const parts = splitBySize(ops, (op) => byId.get(op.fileId)?.file.size ?? 0, limit);
      const zipNames: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        const zip = new JSZip();
        // Photos and videos are already squeezed: storing them as-is is much faster
        for (const op of parts[i]) {
          zip.file(`${op.targetFolder}/${op.newFileName}`, byId.get(op.fileId)!.file, {
            compression: "STORE",
          });
        }
        zip.file(SUMMARY_FILE_NAME, summaryText(parts[i]), { compression: "DEFLATE" });
        const blob = await zip.generateAsync({ type: "blob" });
        const name =
          parts.length > 1 ? `${baseName} - download ${i + 1} of ${parts.length}.zip` : `${baseName}.zip`;
        await triggerDownload(blob, name);
        zipNames.push(name);
        // Give the browser a moment between downloads
        if (i < parts.length - 1) await new Promise((r) => setTimeout(r, 800));
      }

      setAppliedEntries([]);
      setAppliedRunFolder("");
      setAppliedPhoneRunFolder("");
      setAppliedPhoneFiles([]);
      setAppliedSummaryMessage(
        (parts.length > 1
          ? `Downloaded ${ops.length} organized files in ${parts.length} parts (too big for one download on this device).`
          : `Downloaded ${ops.length} organized files.`) +
          ` Your original files were not changed.${nextNote}`,
      );
      const fileWord =
        zipNames.length > 1 ? `the ${zipNames.length} files starting "${baseName}"` : `"${zipNames[0]}"`;
      setWhereSteps(
        isSmallDevice()
          ? [
              "Open your phone's Files app and go to Downloads.",
              `Tap ${fileWord} to open it.`,
              "Your sorted folders are inside.",
            ]
          : [
              "Open your Downloads folder.",
              `Find ${fileWord}.`,
              'Windows: right-click it and choose "Extract All". Mac: double-click it.',
              "Your sorted folders are inside.",
            ],
      );
      setStage("done");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "We couldn't save your files. Please try again.",
      );
    } finally {
      setIsBuildingZip(false);
      setApplyProgressCount(0);
    }
  };

  // Sort My Photos, opt-in: sends ONLY small previews of unclear, non-duplicate photos (20 per batch)
  const getAiPhotoIdeas = async () => {
    const byIdRec = new Map(records.map((r) => [r.meta.id, r]));
    const targets = operations.filter((o) => {
      if (!o.approved || o.tag === "duplicate") return false;
      const rec = byIdRec.get(o.fileId);
      if (!rec) return false;
      const ext = rec.meta.extension.toLowerCase();
      return PHOTO_EXTS.has(ext) && isCryptic(rec.meta.name);
    });
    if (targets.length === 0) {
      setPhotoAi({
        state: "done",
        note: "Your photos already have clear names — no previews were sent.",
      });
      return;
    }
    const cappedTargets = targets.slice(0, PREVIEW_LIMIT);
    setPhotoAi({ state: "working", note: `Looking at your photos... 0 of ${cappedTargets.length}` });
    const ideas = new Map<string, string>();
    let looked = 0;
    let failed = false;
    for (let i = 0; i < cappedTargets.length; i += CLIENT_PREVIEW_CHUNK) {
      const chunk = cappedTargets.slice(i, i + CLIENT_PREVIEW_CHUNK);
      const files: Array<ScannedFileMeta & { preview?: string }> = [];
      for (const op of chunk) {
        const rec = byIdRec.get(op.fileId)!;
        const preview = await makePreview(rec.file, rec.meta.extension.toLowerCase());
        if (preview && preview.length <= 300_000) files.push({ ...rec.meta, preview });
      }
      if (files.length === 0) {
        looked += chunk.length;
        continue;
      }
      try {
        const response = await apiFetch("/api/files/organize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            command: "Suggest a clear name for each photo that says what it shows, with the date taken in front.",
            files,
            proposedCategories: [],
            language: lang,
            answers: [
              { question: "Want name ideas?", answer: "Yes, describe what each photo shows" },
              { question: "Put the date at the front?", answer: 'Yes, like "2024-03-12 - Name"' },
            ],
          }),
        });
        const data = (await readJson(response)) as unknown as FileOrganizationPlanResponse & { error?: string };
        if (!response.ok) throw new Error(data.error || "The AI didn't answer.");
        for (const op of data.operations ?? []) {
          const rec = byIdRec.get(op.fileId);
          if (!rec || !op.newFileName) continue;
          ideas.set(op.fileId, keepOriginalPhotoName(cleanFileName(op.newFileName, rec.meta.name), rec.meta.name));
        }
      } catch {
        failed = true;
        break;
      }
      looked += chunk.length;
      setPhotoAi({ state: "working", note: `Looking at your photos... ${looked} of ${cappedTargets.length}` });
    }
    if (ideas.size > 0) {
      // Keep the summary honest: small previews did go to the AI
      setPlanSummary((prev) =>
        prev.replace(/your photos never left this device\.?/i, "only small previews went to the AI, for name ideas."),
      );
      setOperations((prev) =>
        prev.map((o) => {
          const idea = ideas.get(o.fileId);
          if (!idea || !o.originalName || idea === o.originalName) return o;
          const usingOld = o.newFileName === o.suggestedName && o.newFileName !== o.originalName;
          return { ...o, suggestedName: idea, ...(usingOld ? { newFileName: idea } : {}) };
        }),
      );
    }
    setPhotoAi(
      failed && ideas.size === 0
        ? { state: "error", note: "The AI couldn't be reached right now. Your photos are still sorted; try again in a minute." }
        : {
            state: "done",
            note: `Got name ideas for ${ideas.size} ${ideas.size === 1 ? "photo" : "photos"}${failed ? " (the AI stopped partway)" : ""} from small previews. Tap Use on the ones you like.`,
          },
    );
  };

  // THE finish button. Computer with folder access: save into a new folder right inside the user's
  // folder (no ZIP to deal with). Everywhere else: one-tap download / phone save.
  // If the browser blocks writing to the folder, fall back to the download so it still works.
  const saveEverything = async () => {
    setShowMoreSave(false);
    // 1) Picked a folder: save right inside it (reuse run folder on queued >5,000-file batches)
    if (rootDirHandle && !photoRun) {
      let reuse: string | undefined = folderBatch && folderSaveRef.current ? folderSaveRef.current.runFolder : undefined;
      let wanted = reuse;
      if (folderBatch && !wanted) {
        wanted = await freeFolderName(rootDirHandle, runFolderName());
      }
      const ok = await handleApplyDirectlyToDisk(rootDirHandle, folderLabel, wanted);
      if (ok) {
        if (folderBatch && wanted && !folderSaveRef.current) {
          folderSaveRef.current = { dest: rootDirHandle, runFolder: wanted };
        }
        return;
      }
      setErrorMessage("");
    } else if (canSaveIntoFolders()) {
      // 2) Picked files or photos on Chrome/Edge: ask where to put them, then write the folders there
      let target = photoRun ? photoSaveRef.current : folderBatch ? folderSaveRef.current : null;
      if (!target) {
        try {
          const dest = await (window as DirectoryPickerWindow).showDirectoryPicker!({
            mode: "readwrite",
            id: "prospers-save",
            startIn: photoRun ? "pictures" : "documents",
          });
          target = { dest, runFolder: runFolderName() };
        } catch (err) {
          const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
          if (/abort/i.test(msg)) return; // they closed the "where to save" window: stay here
          target = null; // the browser refused: fall back to a download below
        }
      }
      if (target) {
        const reuse =
          (photoRun && photoSaveRef.current ? target.runFolder : undefined) ??
          (!photoRun && folderBatch && folderSaveRef.current ? target.runFolder : undefined);
        if (!reuse) target = { ...target, runFolder: await freeFolderName(target.dest, target.runFolder) };
        const ok = await handleApplyDirectlyToDisk(target.dest, target.dest.name, reuse ?? target.runFolder);
        if (ok) {
          if (photoRun) photoSaveRef.current = target;
          else if (folderBatch) folderSaveRef.current = target;
          if (!reuse) setAppliedFolderReused(false);
          return;
        }
        setErrorMessage("");
      }
    }
    // 3) Everything else (phones, Safari, Firefox): one-tap download / phone save
    await handleDownloadOrganizedZip();
  };

  // Organize in place with a double-click script (any browser), plus a matching undo script
  const handleDownloadScripts = async () => {
    const { ops, byId } = finalApprovedOps();
    if (ops.length === 0) return;
    const runFolder = runFolderName();
    const moves: ScriptMove[] = ops.map((op) => ({
      from: byId.get(op.fileId)!.pathInRoot,
      to: `${runFolder}/${op.targetFolder}/${op.newFileName}`,
    }));
    const scripts = buildScripts(moves);
    const zip = new JSZip();
    zip.file("Organize-My-Files.ps1", scripts.organizeWindows);
    zip.file("Organize-My-Files.sh", scripts.organizeMac);
    zip.file("Undo-Organize.ps1", scripts.undoWindows);
    zip.file("Undo-Organize.sh", scripts.undoMac);
    zip.file("README.txt", SCRIPTS_README);
    try {
      await triggerDownload(
        await zip.generateAsync({ type: "blob" }),
        "Prospers-Organize-and-Undo.zip",
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not save the files.",
      );
    }
  };

  const allFiveAnswered = questions.every(
    (q) => (answers[q.id] ?? "").trim().length > 0,
  );

  const previewFile = previewOp ? filesById.get(previewOp.fileId) : undefined;
  const visibleListOps = filteredOperations.slice(0, listLimit);

  return (
    <div className="space-y-8">
      {/* Hidden native file inputs for universal browser & iframe support */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is standard across desktop browsers for folder selection
        webkitdirectory=""
        directory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void ingestFileList(e.target.files);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const shouldAppend = appendModeRef.current;
          appendModeRef.current = false;
          if (e.target.files && e.target.files.length > 0) {
            void ingestFileList(e.target.files, undefined, shouldAppend);
          }
          e.target.value = "";
        }}
      />

      <input
        ref={photosInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void ingestFileList(e.target.files, "Your photos");
          } else {
            photoModeRef.current = false;
          }
          e.target.value = "";
        }}
      />

      {/* Where am I? Photos skip the questions, so they only have 2 steps */}
      {photoRun || (stage === "select" && photoModeRef.current && !!scanProgress) ? (
        <StepLine
          steps={[t("stepPickPhotos"), t("stepSave")]}
          current={stage === "done" ? 3 : stage === "select" ? 1 : 2}
        />
      ) : (
        <StepLine
          steps={[t("stepUpload"), t("stepQuestions"), t("stepSave")]}
          current={
            stage === "done"
              ? 4
              : stage === "review" || stage === "applying"
                ? 3
                : stage === "select"
                  ? 1
                  : 2
          }
        />
      )}

      {errorMessage && (
        <div
          role="alert"
          className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-3 text-sm text-red-900"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage("")}
            className="px-3 py-1 text-xs font-semibold bg-white border border-red-300 rounded-lg hover:bg-red-100 cursor-pointer"
          >
            {t("dismiss")}
          </button>
        </div>
      )}

      {/* STAGE 1: SELECT DEVICE FOLDER / FILES */}
      {stage === "select" && (
        <div className="max-w-xl mx-auto space-y-4">
          <section className="text-center space-y-1 pt-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">{t("orgTitle")}</h1>
            <p className="text-sm text-slate-600">{t("orgSubtitle")}</p>
          </section>

          {records.length === 0 || scanProgress ? (
            <section
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                photoModeRef.current = false;
                const items = Array.from(e.dataTransfer.items ?? []).filter((i) => i.kind === "file");
                const handles = items.map((i) =>
                  (i as DataTransferItem & {
                    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
                  }).getAsFileSystemHandle?.(),
                );
                const entries = items.map((i) => i.webkitGetAsEntry?.() ?? null);
                const files = Array.from(e.dataTransfer.files ?? []);
                void (async () => {
                  if (items.length === 1 && handles[0]) {
                    const h = await handles[0].catch(() => null);
                    if (h && h.kind === "directory") {
                      await handlePickDeviceFolder(h as FileSystemDirectoryHandle);
                      return;
                    }
                  }
                  if (entries.some((en) => en?.isDirectory)) {
                    setScanProgress("Reading your folder...");
                    const collected = await readDroppedEntries(entries.filter(Boolean) as FileSystemEntry[]);
                    setScanProgress("");
                    const label = entries.length === 1 && entries[0] ? entries[0].name : "Dropped Files";
                    if (collected.length > 0) void ingestFileList(collected, label);
                    else setErrorMessage("We could not find any files to organize there.");
                    return;
                  }
                  if (files.length > 0) void ingestFileList(files, "Dropped Files");
                })();
              }}
              className="bg-white border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-6 text-center space-y-3 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-center gap-2">
                {!isSmallDevice() ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        photoModeRef.current = false;
                        void handlePickDeviceFolder();
                      }}
                      disabled={!!scanProgress}
                      className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                    >
                      <FolderInput className="w-4 h-4" />
                      <span>{t("orgPickFolder")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        photoModeRef.current = false;
                        appendModeRef.current = false;
                        filesInputRef.current?.click();
                      }}
                      disabled={!!scanProgress}
                      className="inline-flex items-center gap-2 px-4 py-3 text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>{t("orgPickFiles")}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      photoModeRef.current = false;
                      appendModeRef.current = false;
                      filesInputRef.current?.click();
                    }}
                    disabled={!!scanProgress}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{t("orgUploadFiles")}</span>
                  </button>
                )}
              </div>
              {scanProgress ? (
                <p role="status" className="flex items-center justify-center gap-2 text-sm text-slate-700 tabular-nums">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>{scanProgress}</span>
                </p>
              ) : (
                <p className="text-xs text-slate-500">
                  {isSmallDevice() ? t("orgHintMobile") : t("orgHintDesktop")}
                </p>
              )}
              <label className="inline-flex items-center gap-2 min-h-[32px] py-1 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={privateMode}
                  onChange={(e) => togglePrivateMode(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
                <span>
                  <span className="font-semibold">{t("orgPrivateModeLabel")}</span> {t("orgPrivateModeDesc")}
                </span>
              </label>
              {iframePickerFallbackNote && (
                <p className="text-xs text-slate-500">
                  {t("orgIframeTipStart")}{" "}
                  <a href={window.location.href} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline inline-flex items-center gap-1">
                    {t("orgIframeTipLink")} <ExternalLink className="w-3 h-3" />
                  </a>{" "}
                  {t("orgIframeTipEnd")}
                </p>
              )}
            </section>
          ) : (
            /* Files are in: clear next step + Add more files */
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-slate-900 tabular-nums">
                    {records.length.toLocaleString()} {records.length === 1 ? t("orgFileOne") : t("orgFileMany")} {t("orgReadyFiles")}
                    {folderBatch && folderBatch.parts > 1 ? ` · Part ${folderBatch.part} ${t("orgOf")} ${folderBatch.parts}` : ""}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums truncate">
                    {[
                      formatBytes(totalSizeBytes),
                      health.duplicateCount ? `${health.duplicateCount} ${health.duplicateCount === 1 ? t("orgCopyOne") : t("orgCopyMany")}` : "",
                      health.oldCount ? `${health.oldCount} ${t("orgOld")}` : "",
                      health.crypticCount ? `${health.crypticCount} ${health.crypticCount === 1 ? t("orgUnclearOne") : t("orgUnclearMany")}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
              {scanLimitNote && (
                <p className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">{scanLimitNote}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRunFirstAssessment}
                  className="flex-1 min-w-[10rem] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 cursor-pointer"
                >
                  <span>{t("orgNextQuestions")}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    appendModeRef.current = true;
                    filesInputRef.current?.click();
                  }}
                  className="px-3.5 py-3 text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  {t("orgAddMoreFiles")}
                </button>
                <button
                  type="button"
                  onClick={resetOrganizer}
                  className="px-3 py-3 text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  {t("orgStartOver")}
                </button>
              </div>
              <label className="inline-flex items-center gap-2 min-h-[32px] py-1 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={privateMode}
                  onChange={(e) => togglePrivateMode(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
                <span>
                  <span className="font-semibold">{t("orgPrivateModeLabel")}</span> {t("orgPrivateModeDesc")}
                </span>
              </label>
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer font-bold text-slate-500">{t("orgSeeFiles")}</summary>
                <ul className="mt-2 max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {records.slice(0, 50).map((rec) => (
                    <li key={rec.meta.id} className="px-3 py-1.5 flex justify-between gap-3">
                      <span className="truncate">{rec.meta.relativePath}</span>
                      <span className="text-slate-400 tabular-nums shrink-0">{formatBytes(rec.meta.sizeBytes)}</span>
                    </li>
                  ))}
                  {records.length > 50 && (
                    <li className="px-3 py-1.5 text-center text-slate-400">
                      + {records.length - 50} {t("orgMoreFiles")}
                    </li>
                  )}
                </ul>
              </details>
            </section>
          )}

          {/* Photos only: the one-tap route */}
          {records.length === 0 && (
            <button
              type="button"
              onClick={startPhotoSort}
              disabled={!!scanProgress}
              className="w-full flex items-center gap-3 px-4 py-3 text-left bg-white border border-slate-200 rounded-2xl hover:border-blue-400 disabled:opacity-60 cursor-pointer"
            >
              <Images className="w-5 h-5 text-blue-600 shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-slate-900">
                  {scanProgress && photoModeRef.current ? t("orgSortPhotosSorting") : t("orgSortPhotosTitle")}
                </span>
                <span className="block text-xs text-slate-500">{t("orgSortPhotosDesc")}</span>
              </span>
              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          )}

          {/* Everything else, out of the way */}
          <details className="bg-white border border-slate-200 rounded-2xl px-4 py-3 text-sm">
            <summary className="cursor-pointer font-bold text-slate-700">{t("options")}</summary>
            <div className="pt-3 space-y-4">
              {!privateMode && (
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={photoLook}
                    onChange={(e) => {
                      setPhotoLook(e.target.checked);
                      try {
                        localStorage.setItem("prospers-photo-look", e.target.checked ? "on" : "off");
                      } catch {
                        /* not saved: fine */
                      }
                    }}
                    className="mt-0.5 w-4 h-4 accent-blue-600"
                  />
                  <span>
                    <span className="font-semibold">{t("orgAiPhotoLabel")}</span>{" "}
                    <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 text-[10px] font-bold">{t("orgFreePreview")}</span>
                    <span className="block text-slate-500">{t("orgAiPhotoDesc")}</span>
                  </span>
                </label>
              )}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">{t("orgFilingStyle")}</div>
                <div className="flex flex-wrap gap-1.5">
                  {allStyles.map((s) => (
                    <span key={s.id} className="inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => chooseStyle(activeStyleId === s.id ? "" : s.id)}
                        className={`px-2.5 py-1 text-xs font-medium border cursor-pointer ${s.starter ? "rounded-lg" : "rounded-l-lg"} ${
                          activeStyleId === s.id
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {s.name}
                      </button>
                      {!s.starter && (
                        <button
                          type="button"
                          onClick={() => deleteStyle(s.id)}
                          aria-label={`${t("delete")} ${s.name}`}
                          className="px-1.5 py-1 text-xs border border-l-0 border-slate-200 rounded-r-lg bg-white text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="organizer-command" className="text-xs font-semibold text-slate-800">
                  {t("orgAnythingSpecial")}
                </label>
                <textarea
                  id="organizer-command"
                  rows={2}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder={t("orgCommandPlaceholder")}
                  className="w-full p-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-600 resize-y"
                />
              </div>
              <p className="text-xs text-slate-500">
                {privateMode
                  ? t("orgPrivacyPrivate")
                  : photoLook
                    ? t("orgPrivacyWithPhotos")
                    : t("orgPrivacyNoPhotos")}
              </p>
            </div>
          </details>
        </div>
      )}

      {/* STAGE: LOOKING AT THE FILES */}
      {stage === "assessing" && (
        <section className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 flex items-center gap-3">
          <Loader2 className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
          <p className="text-sm font-bold text-slate-900 tabular-nums">
            {t("orgLookingAt")} {records.length.toLocaleString()} {t("orgFileMany")}...
          </p>
        </section>
      )}

      {/* STAGE 2: 5 QUESTIONS */}
      {stage === "questions" && (
        <form onSubmit={handleAgreeAndOrganize} className="max-w-xl mx-auto">
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-slate-900">{t("orgFiveQuestions")}</h2>
              <p className="text-sm text-slate-600">{t("orgFiveQuestionsDesc")}</p>
              {offlineReason && (
                <p role="status" className="text-xs text-slate-500">
                  {offlineReason === "private" ? t("orgOfflinePrivate") : t("orgOfflineAuto")}
                </p>
              )}
            </div>

            <ol className="space-y-5">
              {questions.map((q, idx) => (
                <li key={q.id} className="space-y-2">
                  <label htmlFor={`question-${q.id}`} className="block text-sm font-bold text-slate-900">
                    <span className="text-blue-600 tabular-nums mr-1.5">{idx + 1}.</span>
                    {q.question}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {q.suggestedOptions.map((opt) => {
                      const isSelected = answers[q.id] === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                          aria-pressed={isSelected}
                          className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-blue-600 text-white border-blue-600"
                              : "bg-white text-slate-700 border-slate-300 hover:border-blue-400"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    id={`question-${q.id}`}
                    type="text"
                    value={q.suggestedOptions.includes(answers[q.id] ?? "") ? "" : (answers[q.id] ?? "")}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [q.id]: e.target.value || q.suggestedOptions[0] || "" }))
                    }
                    placeholder={t("orgOwnAnswerPlaceholder")}
                    className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600"
                  />
                </li>
              ))}
            </ol>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={userAgreedToOrganize}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setUserAgreedToOrganize(checked);
                  try {
                    if (checked) localStorage.setItem(TERMS_AGREED_KEY, "1");
                    else localStorage.removeItem(TERMS_AGREED_KEY);
                  } catch {
                    // ignore storage errors
                  }
                }}
                className="mt-0.5 w-4 h-4 accent-blue-600"
              />
              <span>
                <strong className="text-slate-900">{t("orgAgreeStart")}</strong> {t("orgAgreeAnd")}{" "}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    window.dispatchEvent(new CustomEvent("prospers:open", { detail: "terms" }));
                  }}
                  className="underline text-blue-700 cursor-pointer"
                >
                  {t("footerTerms")}
                </button>
                . {t("orgAgreeEnd")}
              </span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStage("select")}
                className="px-3 py-3 text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {t("back")}
              </button>
              <button
                type="submit"
                disabled={!userAgreedToOrganize || !allFiveAnswered}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>{t("orgOrganizeBtn")}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <details className="text-xs text-slate-600 border-t border-slate-100 pt-3">
              <summary className="cursor-pointer font-bold text-slate-500">{t("orgWhatWeFound")}</summary>
              <div className="pt-3 space-y-3">
                {overviewSummary && <p>{overviewSummary}</p>}
                {detectedPatterns.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5">
                    {detectedPatterns.map((pat, i) => (
                      <li key={i}>{pat}</li>
                    ))}
                  </ul>
                )}
                {proposedCategories.length > 0 && (
                  <p className="text-slate-500">
                    {t("orgLikelyFolders")} {proposedCategories.map((c) => `${c.name} (~${c.estimatedCount})`).join(", ")}
                  </p>
                )}
                <div className="flex gap-2">
                  <input
                    id="style-name"
                    type="text"
                    value={styleNameDraft}
                    onChange={(e) => setStyleNameDraft(e.target.value)}
                    placeholder={t("orgSaveStylePlaceholder")}
                    className="flex-1 min-w-0 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={saveCurrentAsStyle}
                    disabled={!styleNameDraft.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {t("save")}
                  </button>
                </div>
                {styleSavedNote && <p className="text-emerald-700">{styleSavedNote}</p>}
              </div>
            </details>
          </section>
        </form>
      )}

      {/* STAGE: SORTING */}
      {stage === "organizing" && (
        <section className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 flex items-center gap-3">
          <Loader2 className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
          <p className="text-sm font-bold text-slate-900 tabular-nums">
            {organizeProgress || `${t("orgSortingFiles")} (${records.length.toLocaleString()})`}
          </p>
        </section>
      )}

      {/* STAGE 3: REVIEW & APPLY ORGANIZED FOLDERS */}
      {stage === "review" && (
        <div className="space-y-4">
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-slate-900">
                {photoRun ? t("orgPhotosSorted") : t("orgFilesSorted")}
              </h2>
              <p className="text-sm text-slate-600 tabular-nums">
                {photoRun && photoBatch
                  ? `Photos ${((photoBatch.part - 1) * PHOTO_BATCH + 1).toLocaleString()}–${Math.min(photoBatch.part * PHOTO_BATCH, photoBatch.total).toLocaleString()} ${t("orgOf")} ${photoBatch.total.toLocaleString()} · `
                  : !photoRun && folderBatch
                    ? `Files ${((folderBatch.part - 1) * MAX_FILES + 1).toLocaleString()}–${Math.min(folderBatch.part * MAX_FILES, folderBatch.total).toLocaleString()} ${t("orgOf")} ${folderBatch.total.toLocaleString()} · `
                    : ""}
                {approvedCount.toLocaleString()} {approvedCount === 1 ? t("orgFileOne") : t("orgFileMany")} · {folderCount}{" "}
                {folderCount === 1 ? t("orgFolderOne") : t("orgFolderMany")}. {t("orgReviewHint")}
              </p>
              {planSummary && (
                <details className="text-xs text-slate-500">
                  <summary className="cursor-pointer font-bold">{t("details")}</summary>
                  <p className="pt-1">{planSummary}</p>
                </details>
              )}
            </div>

            {/* NAME IDEAS (+ optional AI ideas for photos): one slim line. Nothing is renamed unless chosen. */}
            {(() => {
              const ideas = operations.filter((o) => o.approved && o.suggestedName);
              const using = ideas.filter((o) => o.newFileName === o.suggestedName).length;
              const setAllIdeas = (use: boolean) =>
                setOperations((prev) =>
                  prev.map((o) =>
                    o.suggestedName && o.originalName
                      ? { ...o, newFileName: use ? o.suggestedName : o.originalName, wasRenamed: use }
                      : o,
                  ),
                );
              const showAi = photoRun && !privateMode;
              if (ideas.length === 0 && !showAi) return null;
              return (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs">
                  <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  <span className="flex-1 min-w-[10rem] text-slate-800 tabular-nums">
                    {photoAi.state === "working" || photoAi.state === "error" || photoAi.state === "done"
                      ? photoAi.note
                      : ideas.length === 0
                        ? t("orgWantAiPhotoNames")
                        : using === 0
                          ? `${t("orgNameIdeasHint")} ${ideas.length} ${ideas.length === 1 ? t("orgFileOne") : t("orgFileMany")}. ${t("orgNameIdeasStay")}`
                          : `${t("orgUsingIdeas")} ${using} ${t("orgOf")} ${ideas.length} ${t("orgNameIdeasWord")}`}
                  </span>
                  {ideas.length > 0 && using < ideas.length && (
                    <button
                      type="button"
                      onClick={() => setAllIdeas(true)}
                      className="px-3 py-1.5 font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
                    >
                      {t("orgUseAllIdeas")}
                    </button>
                  )}
                  {using > 0 && (
                    <button
                      type="button"
                      onClick={() => setAllIdeas(false)}
                      className="px-3 py-1.5 font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      {t("orgKeepAllOwnNames")}
                    </button>
                  )}
                  {showAi && (photoAi.state === "idle" || photoAi.state === "error") && (
                    <button
                      type="button"
                      onClick={() => void getAiPhotoIdeas()}
                      title="The AI looks at small previews of unclear photos and suggests names. Free preview: may become a paid feature."
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-bold text-white bg-violet-600 hover:bg-violet-700 rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{photoAi.state === "error" ? t("orgTryAgain") : t("orgGetAiNameIdeas")}</span>
                    </button>
                  )}
                  {photoAi.state === "working" && <Loader2 className="w-4 h-4 text-violet-600 animate-spin" />}
                </div>
              );
            })()}

            {/* SELECT ALL */}
            {(() => {
              const inView = filteredOperations;
              const allOn = inView.length > 0 && inView.every((o) => o.approved);
              const setAll = (on: boolean) => {
                const ids = new Set(inView.map((o) => o.fileId));
                setOperations((prev) => {
                  let budget = photoRun ? PHOTO_BATCH - prev.filter((o) => o.approved && !ids.has(o.fileId)).length : Infinity;
                  return prev.map((o) => {
                    if (!ids.has(o.fileId)) return o;
                    if (!on) return { ...o, approved: false };
                    if (budget <= 0) return { ...o, approved: false };
                    budget--;
                    return { ...o, approved: true };
                  });
                });
              };
              return (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setAll(!allOn)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{allOn ? t("orgClearAll") : `${t("orgSelectAll")} (${Math.min(inView.length, photoRun ? PHOTO_BATCH : inView.length)})`}</span>
                  </button>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {approvedCount.toLocaleString()} {t("orgSelected")}
                    {photoRun ? ` · ${PHOTO_BATCH} ${t("orgUpToPerRun")}` : ""}
                  </span>
                </div>
              );
            })()}

            {/* Folders (drag and click) or List */}
            <div className="inline-flex p-1 bg-slate-100 rounded-xl" role="tablist" aria-label="How to show your files">
              {([
                ["folders", t("orgViewFolders")],
                ["list", t("orgViewList")],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={reviewView === key}
                  onClick={() => setReviewView(key)}
                  className={`px-4 py-2 text-sm font-bold rounded-lg cursor-pointer transition-colors ${
                    reviewView === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {reviewView === "folders" ? (
              <FolderBoard
                operations={operations}
                setOperations={setOperations}
                maxApproved={photoRun ? PHOTO_BATCH : Infinity}
                onMessage={setErrorMessage}
                filesById={filesById}
                onPreview={setPreviewOp}
              />
            ) : (
            <>
            {/* Category Folder Filter Bar */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedFolderFilter("ALL")}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors tabular-nums cursor-pointer ${
                  selectedFolderFilter === "ALL"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {t("orgAllFolders")} ({approvedCount})
              </button>
              {categoryCounts.map(([folder, count]) => (
                <button
                  key={folder}
                  type="button"
                  onClick={() => setSelectedFolderFilter(folder)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors tabular-nums cursor-pointer ${
                    selectedFolderFilter === folder
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {folder} ({count})
                </button>
              ))}
            </div>

            {/* Interactive Before -> After Operations Table (paginated for large folders) */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 w-10">{t("orgColInclude")}</th>
                    <th className="py-3 px-4">{t("orgColOriginal")}</th>
                    <th className="py-3 px-4 hidden sm:table-cell">{t("orgColFolder")}</th>
                    <th className="py-3 px-4 hidden sm:table-cell">{t("orgColNewName")}</th>
                    <th className="py-3 px-4 hidden sm:table-cell">{t("orgColReason")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleListOps.map((op) => {
                    const file = filesById.get(op.fileId);
                    const isPhoto = !!file && PHOTO_EXTS.has(getFileExtension(op.originalName || op.newFileName));
                    return (
                    <tr key={op.fileId} className="hover:bg-slate-50/70">
                      <td className="py-1 px-2 sm:py-3 sm:px-4">
                        <label className="flex items-center justify-center min-w-11 min-h-11 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={op.approved}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            if (checked && photoRun && approvedCount >= PHOTO_BATCH) {
                              setErrorMessage(`You can save up to ${PHOTO_BATCH} photos at a time. Clear one first.`);
                              return;
                            }
                            setOperations((prev) =>
                              prev.map((item) =>
                                item.fileId === op.fileId
                                  ? { ...item, approved: checked }
                                  : item,
                              ),
                            );
                          }}
                          aria-label={`Include ${op.originalPath}`}
                          className="w-5 h-5 rounded border-slate-300 text-blue-600 accent-blue-600"
                        />
                        </label>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 sm:max-w-[240px] max-sm:w-full">
                        <div className="flex items-center gap-2 min-w-0">
                          {isPhoto && file && (
                            <PhotoThumb
                              file={file}
                              name={op.newFileName}
                              ariaLabel={`${t("fbPreviewPhoto")} ${op.newFileName}`}
                              onClick={() => setPreviewOp(op)}
                            />
                          )}
                          <span className="block max-sm:break-all sm:truncate min-w-0">{op.originalPath}</span>
                        </div>
                        <span className="sm:hidden mt-1 block font-sans text-sm text-slate-900 break-all">
                          → {op.targetFolder}/
                        </span>
                        <input
                          type="text"
                          value={op.newFileName}
                          aria-label={`New name for ${op.originalPath}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOperations((prev) =>
                              prev.map((item) =>
                                item.fileId === op.fileId ? { ...item, newFileName: val, wasRenamed: true } : item,
                              ),
                            );
                          }}
                          className="sm:hidden mt-1 w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                        <span className="sm:hidden block">
                          <NameIdea op={op} setOperations={setOperations} />
                        </span>
                        <span className="sm:hidden mt-0.5 block font-sans text-xs text-slate-500">
                          {op.reason}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap hidden sm:table-cell">
                        {op.targetFolder}
                      </td>
                      <td className="py-3 px-4 hidden sm:table-cell">
                        <input
                          type="text"
                          value={op.newFileName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOperations((prev) =>
                              prev.map((item) =>
                                item.fileId === op.fileId
                                  ? {
                                      ...item,
                                      newFileName: val,
                                      wasRenamed: true,
                                    }
                                  : item,
                              ),
                            );
                          }}
                          className="w-full min-w-[260px] px-2.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                        <NameIdea op={op} setOperations={setOperations} />
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 hidden sm:table-cell">
                        {op.tag === "duplicate" && (
                          <span className="block font-semibold text-amber-700">{t("orgTagCopy")}</span>
                        )}
                        {op.tag === "similar" && (
                          <span className="block font-semibold text-amber-700">{t("orgTagSimilar")}</span>
                        )}
                        {op.tag === "archive" && (
                          <span className="block font-semibold text-slate-700">{t("orgTagOld")}</span>
                        )}
                        {op.reason}
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>
            {filteredOperations.length > visibleListOps.length && (
              <button
                type="button"
                onClick={() => setListLimit((n) => n + LIST_ROWS_STEP)}
                className="w-full py-2.5 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer tabular-nums"
              >
                {t("showMore")} ({(filteredOperations.length - visibleListOps.length).toLocaleString()} {t("orgMoreFiles")})
              </button>
            )}
            </>
            )}

            <div className="flex items-center justify-between pt-2">
              {photoRun ? (
                <span />
              ) : (
                <button
                  type="button"
                  onClick={() => setStage("questions")}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {t("orgAdjustAnswers")}
                </button>
              )}
              <button
                type="button"
                onClick={resetOrganizer}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{photoRun ? t("orgSortDiffPhotos") : t("orgStartOverFolder")}</span>
              </button>
            </div>
          </section>

          {/* Room so the pinned Save bar never covers the last folder */}
          <div className="h-20" aria-hidden="true" />

          {/* THE FINISH STEP: only rendered when Organizer tab is active so it never covers other views */}
          {isActive && (
          <div
            className="fixed inset-x-0 bottom-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-6px_24px_rgba(15,23,42,0.08)]"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            {showMoreSave && (
              <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-4 pb-1 space-y-3 border-b border-slate-100">
                <p className="text-sm font-bold text-slate-900">{t("orgOtherWaysTitle")}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreSave(false);
                      void handleDownloadOrganizedZip();
                    }}
                    disabled={approvedCount === 0 || isBuildingZip}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isPhoneApp() ? t("orgSaveToPhone") : t("orgDownloadZip")}</span>
                  </button>
                  {rootDirHandle && !photoRun && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMoreSave(false);
                        void handleApplyDirectlyToDisk(rootDirHandle, folderLabel);
                      }}
                      disabled={approvedCount === 0}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                    >
                      <FolderSync className="w-4 h-4" />
                      <span>{t("orgPutInsideFolder")}</span>
                    </button>
                  )}
                  {!photoRun && !isSmallDevice() && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadScripts()}
                      disabled={approvedCount === 0}
                      title="A double-click file for Windows or Mac that organizes your folder in place, plus one that undoes it"
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>{t("orgGetScripts")}</span>
                    </button>
                  )}
                </div>
                {rootDirHandle && !photoRun && (
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeOriginalsOnApply}
                      onChange={(e) => setRemoveOriginalsOnApply(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 accent-blue-600"
                    />
                    <span>{t("orgRemoveOriginals")}</span>
                  </label>
                )}
              </div>
            )}

            <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                {errorMessage ? (
                  <p className="text-xs font-bold text-red-700">{errorMessage}</p>
                ) : (
                  <>
                    <p className="text-sm font-bold text-slate-900 tabular-nums">
                      {approvedCount === 0
                        ? t("orgPickOneFile")
                        : `${approvedCount.toLocaleString()} ${photoRun ? (approvedCount === 1 ? t("orgPhotoOne") : t("orgPhotoMany")) : approvedCount === 1 ? t("orgFileOne") : t("orgFileMany")} · ${folderCount} ${folderCount === 1 ? t("orgFolderOne") : t("orgFolderMany")}`}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {rootDirHandle && !photoRun
                        ? `Saves into a new folder in "${folderLabel}"`
                        : photoRun && (photoSaveRef.current || phonePhotoRunRef.current)
                          ? t("orgSaveHintSamePhotos")
                          : !photoRun && folderBatch && (folderSaveRef.current || phoneFolderRunRef.current)
                            ? t("orgSaveHintSameFolder")
                            : canSaveIntoFolders()
                              ? t("orgSaveHintChoose")
                              : isPhoneApp()
                                ? `${t("orgSaveHintPhone")} ${PHONE_SAVE_FOLDER}`
                                : t("orgSaveHintDownload")}
                      {" · "}{t("orgOriginalsSafe")}
                    </p>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void saveEverything()}
                  disabled={approvedCount === 0 || isBuildingZip}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-45 transition-colors cursor-pointer"
                >
                  {isBuildingZip ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span className="tabular-nums whitespace-nowrap">
                    {isBuildingZip
                      ? applyProgressCount > 0
                        ? `${t("saving")} ${applyProgressCount} ${t("orgOf")} ${approvedCount}`
                        : t("saving")
                      : photoRun
                        ? `${t("save")} ${approvedCount.toLocaleString()} ${approvedCount === 1 ? t("orgSavePhotoOne") : t("orgSavePhotoMany")}`
                        : t("save")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMoreSave((v) => !v)}
                  aria-expanded={showMoreSave}
                  className="shrink-0 text-xs font-bold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                >
                  {showMoreSave ? t("close") : t("more")}
                </button>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* STAGE: APPLYING TO DISK */}
      {stage === "applying" && (
        <section className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <Loader2 className="w-7 h-7 text-emerald-600 animate-spin mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">{t("orgApplyingTitle")}</h2>
          <p className="text-sm text-slate-600 tabular-nums">
            {t("orgProcessed")} {applyProgressCount} {t("orgOf")} {approvedCount} {t("orgFileMany")}
          </p>
        </section>
      )}

      {/* STAGE: DONE */}
      {stage === "done" && (
        <section className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-slate-900">{t("orgSavedTitle")}</h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {appliedSummaryMessage}
            </p>
          </div>
          {whereSteps.length > 0 && undoState !== "done" && (
            <div className="text-left bg-blue-50 border border-blue-200 rounded-2xl p-5 space-y-3">
              <p className="text-base font-bold text-slate-900">{t("orgWhereAreFiles")}</p>
              <ol className="space-y-2.5">
                {whereSteps.map((step, i) => (
                  <li key={i} className="flex items-start gap-3 text-sm sm:text-base text-slate-800">
                    <span className="shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                      {i + 1}
                    </span>
                    <span className="pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {photoRun && photoQueueRef.current.length > 0 && (
            <button
              type="button"
              onClick={() => void sortNextPhotos()}
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-8 py-4 text-base font-bold text-white bg-blue-600 rounded-2xl hover:bg-blue-700 cursor-pointer"
            >
              <Images className="w-5 h-5" />
              <span className="tabular-nums">
                {t("orgSortNextPhotos")} {Math.min(PHOTO_BATCH, photoQueueRef.current.length)} {t("orgSavePhotoMany")}
                {photoBatch ? ` (Part ${photoBatch.part + 1} ${t("orgOf")} ${photoBatch.parts})` : ""}
              </span>
            </button>
          )}
          {!photoRun && folderQueueRef.current.length > 0 && (
            <button
              type="button"
              onClick={() => void organizeNextFiles()}
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-8 py-4 text-base font-bold text-white bg-blue-600 rounded-2xl hover:bg-blue-700 cursor-pointer"
            >
              <FolderInput className="w-5 h-5" />
              <span className="tabular-nums">
                {t("orgOrganizeNextFiles")} {Math.min(MAX_FILES, folderQueueRef.current.length).toLocaleString()} {t("orgFileMany")}
                {folderBatch ? ` (Part ${folderBatch.part + 1} ${t("orgOf")} ${folderBatch.parts})` : ""}
              </span>
            </button>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {appliedRunFolder && undoState !== "done" && (
              <button
                type="button"
                onClick={handleUndoApply}
                disabled={undoState === "working"}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-red-700 bg-white border border-red-300 rounded-xl hover:bg-red-50 disabled:opacity-45 cursor-pointer"
              >
                {undoState === "working" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Undo2 className="w-4 h-4" />
                )}
                <span>{undoState === "working" ? t("orgUndoing") : t("orgUndoEverything")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setStage("review")}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              {t("orgBackToList")}
            </button>
            <button
              type="button"
              onClick={resetOrganizer}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{photoRun ? t("orgSortDiffPhotos") : t("orgOrganizeAnother")}</span>
            </button>
          </div>
        </section>
      )}

      {/* Native photo preview lightbox with light-dismiss (closedby="any") + Safari fallback */}
      <dialog
        ref={previewDialogRef}
        {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
        aria-label={previewOp ? `${t("fbPreviewPhoto")} ${previewOp.newFileName}` : t("fbPreviewPhoto")}
        className="photo-preview-dialog m-auto max-w-2xl w-[calc(100%-2rem)] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        {previewOp && (
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate font-mono">{previewOp.newFileName}</p>
                <p className="text-xs text-slate-500 truncate">
                  {t("fbCurrentFolder")} {previewOp.targetFolder}
                </p>
              </div>
              <button
                type="button"
                onClick={() => previewDialogRef.current?.close()}
                aria-label={t("close")}
                className="shrink-0 inline-flex items-center justify-center p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-950/5 p-3 flex items-center justify-center min-h-[200px]">
              {previewUrl && previewFile ? (
                <img
                  src={previewUrl}
                  alt={previewOp.newFileName}
                  className="max-h-[65vh] w-auto rounded-lg object-contain"
                />
              ) : (
                <p className="text-xs text-slate-500">{previewOp.originalPath}</p>
              )}
            </div>
            <div className="px-4 py-3 space-y-2 border-t border-slate-100">
              <p className="text-xs text-slate-500 break-all">
                {t("fbOriginalPath")} <span className="font-mono">{previewOp.originalPath}</span>
              </p>
              <NameIdea op={previewOp} setOperations={setOperations} />
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
