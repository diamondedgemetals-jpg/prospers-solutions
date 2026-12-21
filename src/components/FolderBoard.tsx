// The drag-and-click folder view on the review screen.
// Computer: drag any file into any folder. Phone: tap files to pick them, then tap a folder.
// Includes lazy photo thumbnails, inline custom filename editing, and capped rendering for large folders.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Folder, FolderPlus, Hand, Pencil, Plus, X } from "lucide-react";
import type { FileOrganizationOperation } from "../types/files";
import { LEFT_OUT, boardFolders, moveFiles, renameFolder } from "../lib/folderBoard";
import { cleanFileName } from "../lib/organizerSafety";
import { PHOTO_EXTS } from "../lib/photoTools";
import { useI18n } from "../lib/i18n";
import { NameIdea } from "./NameIdea";

const INITIAL_CHIPS_PER_FOLDER = 60;
const CHIPS_STEP = 120;

interface Props {
  operations: FileOrganizationOperation[];
  setOperations: React.Dispatch<React.SetStateAction<FileOrganizationOperation[]>>;
  /** Most files that can be included at once (photo runs: 500) */
  maxApproved?: number;
  onMessage: (message: string) => void;
  /** Underlying File objects for lazy photo thumbnails & lightbox previews */
  filesById?: Map<string, File>;
  onPreview?: (op: FileOrganizationOperation) => void;
}

const showPath = (folder: string) => folder.split("/").join(" › ");

function fileExt(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Lazy object-URL thumbnail: allocates only while the chip is mounted and revokes on unmount. */
export function PhotoThumb({
  file,
  name,
  onClick,
  ariaLabel,
  className = "w-8 h-8 rounded-md object-cover",
}: {
  file: File;
  name: string;
  onClick?: (e: React.MouseEvent) => void;
  ariaLabel: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string>("");

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!src) {
    return <FileText className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
      aria-label={ariaLabel}
      className="shrink-0 p-0 rounded-md overflow-hidden border border-slate-200 hover:border-blue-500 cursor-pointer flex items-center justify-center bg-slate-100"
    >
      <img src={src} alt={name} loading="lazy" decoding="async" className={className} />
    </button>
  );
}

export function FolderBoard({
  operations,
  setOperations,
  maxApproved = Infinity,
  onMessage,
  filesById,
  onPreview,
}: Props) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [hoverFolder, setHoverFolder] = useState<string>("");
  const [newFolders, setNewFolders] = useState<string[]>([]);
  const [newName, setNewName] = useState<string>("");
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [editingFile, setEditingFile] = useState<{ id: string; value: string } | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, number>>({});
  const dragIds = useRef<string[]>([]);

  // While dragging, scroll the page when the pointer nears the top or bottom edge, so far-away
  // folders can be reached (the Save bar covers the bottom, so that zone is taller).
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (dragIds.current.length === 0) return;
      if (e.clientY < 90) window.scrollBy(0, -20);
      else if (e.clientY > window.innerHeight - 160) window.scrollBy(0, 20);
    };
    window.addEventListener("dragover", onDragOver);
    return () => window.removeEventListener("dragover", onDragOver);
  }, []);

  const folders = useMemo(() => boardFolders(operations, newFolders), [operations, newFolders]);
  const leftOut = useMemo(() => operations.filter((o) => !o.approved), [operations]);

  const move = (ids: string[], destination: string) => {
    if (ids.length === 0) return;
    setOperations((prev) => {
      const { ops, blocked } = moveFiles(prev, ids, destination, maxApproved);
      if (blocked > 0) {
        onMessage(`You can save up to ${maxApproved} files at a time. ${blocked} stayed where they were.`);
      }
      return ops;
    });
    setPicked(new Set());
    dragIds.current = [];
  };

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addFolder = (moveIntoIt: string[] = []) => {
    const name = newName.trim() || "New Folder";
    let unique = name;
    let n = 2;
    const taken = new Set(folders.map((f) => f.folder.toLowerCase()));
    while (taken.has(unique.toLowerCase())) unique = `${name} (${n++})`;
    setNewFolders((prev) => [...prev, unique]);
    setNewName("");
    if (moveIntoIt.length) move(moveIntoIt, unique);
  };

  const saveRename = () => {
    if (!renaming) return;
    const { from, to } = renaming;
    setOperations((prev) => renameFolder(prev, from, to));
    setNewFolders((prev) => prev.map((f) => (f === from ? to.trim() || f : f)));
    setRenaming(null);
  };

  const saveFileRename = () => {
    if (!editingFile) return;
    const { id, value } = editingFile;
    setOperations((prev) =>
      prev.map((o) => {
        if (o.fileId !== id) return o;
        const original = o.originalName || o.newFileName;
        const cleaned = cleanFileName(value, original);
        return {
          ...o,
          newFileName: cleaned,
          wasRenamed: cleaned !== original,
        };
      }),
    );
    setEditingFile(null);
  };

  // Shared drop-target behaviour for folder cards, the New Folder card and the Left Out tray
  const dropTarget = (key: string, onDrop: (ids: string[]) => void) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (hoverFolder !== key) setHoverFolder(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setHoverFolder("");
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setHoverFolder("");
      onDrop(dragIds.current);
    },
    onClick: () => {
      if (picked.size > 0) onDrop(Array.from(picked));
    },
  });

  const fileChip = (op: FileOrganizationOperation, inLeftOut = false) => {
    const isPicked = picked.has(op.fileId);
    const isEditing = editingFile?.id === op.fileId;
    const file = filesById?.get(op.fileId);
    const isPhoto = !!file && PHOTO_EXTS.has(fileExt(op.originalName || op.newFileName));

    return (
      <li
        key={op.fileId}
        draggable={!isEditing}
        onDragStart={(e) => {
          dragIds.current = isPicked ? Array.from(picked) : [op.fileId];
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", op.newFileName);
        }}
        onDragEnd={() => {
          setHoverFolder("");
          dragIds.current = [];
        }}
        onClick={(e) => {
          if (isEditing) {
            e.stopPropagation();
            return;
          }
          e.stopPropagation();
          togglePick(op.fileId);
        }}
        title={`${op.originalPath}\n${op.reason}`}
        className={`group min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-lg border text-sm select-none transition-colors ${
          isEditing ? "cursor-default" : "cursor-grab active:cursor-grabbing"
        } ${
          isPicked
            ? "bg-blue-600 border-blue-600 text-white"
            : inLeftOut
              ? "bg-white border-slate-200 text-slate-400 line-through"
              : "bg-white border-slate-200 text-slate-900 hover:border-blue-400"
        }`}
      >
        {isPhoto && file && !isPicked ? (
          <PhotoThumb
            file={file}
            name={op.newFileName}
            ariaLabel={`${t("fbPreviewPhoto")} ${op.newFileName}`}
            onClick={() => onPreview?.(op)}
          />
        ) : (
          <FileText className={`w-4 h-4 shrink-0 ${isPicked ? "text-white" : "text-slate-400"}`} />
        )}

        <span className="flex-1 min-w-0">
          {isEditing ? (
            <input
              autoFocus
              type="text"
              value={editingFile.value}
              aria-label={`${t("fbRenameFile")} ${op.newFileName}`}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setEditingFile({ id: op.fileId, value: e.target.value })}
              onBlur={saveFileRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  saveFileRename();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setEditingFile(null);
                }
              }}
              className="w-full px-2 py-1 font-mono text-xs bg-white text-slate-900 border border-blue-600 rounded focus:outline-none"
            />
          ) : (
            <span className="block truncate font-mono text-xs">{op.newFileName}</span>
          )}
          {!inLeftOut && !isPicked && !isEditing && <NameIdea op={op} setOperations={setOperations} compact />}
        </span>

        {!isPicked && !isEditing && op.tag === "duplicate" && (
          <span className="text-[11px] text-amber-700 shrink-0">{t("orgTagCopy")}</span>
        )}
        {!isPicked && !isEditing && op.tag === "similar" && (
          <span className="text-[11px] text-amber-700 shrink-0">{t("orgTagSimilar")}</span>
        )}
        {!isPicked && !isEditing && op.tag === "archive" && (
          <span className="text-[11px] text-slate-500 shrink-0">{t("orgTagOld")}</span>
        )}

        {!inLeftOut && !isPicked && !isEditing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEditingFile({ id: op.fileId, value: op.newFileName });
            }}
            aria-label={`${t("fbRenameFile")} ${op.newFileName}`}
            title={t("fbRenameFile")}
            className="shrink-0 p-1 rounded-md text-slate-400 hover:text-blue-700 hover:bg-blue-50 cursor-pointer flex items-center justify-center"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        )}

        {!isEditing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              move([op.fileId], inLeftOut ? op.targetFolder : LEFT_OUT);
            }}
            aria-label={inLeftOut ? `Put back ${op.newFileName}` : `Leave out ${op.newFileName}`}
            title={inLeftOut ? "Put it back" : "Don't save this file"}
            className={`shrink-0 p-1 rounded-md cursor-pointer flex items-center justify-center ${
              isPicked ? "hover:bg-blue-500" : "text-slate-400 hover:text-slate-900 hover:bg-slate-100"
            }`}
          >
            {inLeftOut ? <Plus className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
          </button>
        )}
      </li>
    );
  };

  const cardClass = (key: string, base: string) =>
    `${base} ${hoverFolder === key ? "border-blue-600 bg-blue-50 ring-2 ring-blue-200" : ""} ${
      picked.size > 0 ? "cursor-pointer hover:border-blue-500" : ""
    }`;

  const leftOutLimit = expandedFolders[LEFT_OUT] ?? INITIAL_CHIPS_PER_FOLDER;

  return (
    <div className="space-y-4 min-w-0">
      {/* What to do, in one line. Turns into a "move them" bar once files are picked. */}
      {picked.size === 0 ? (
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <Hand className="w-4 h-4 text-blue-600 shrink-0" />
          <span>{t("fbHint")}</span>
        </p>
      ) : (
        <div
          style={{ top: "calc(var(--hdr, 0px) + 8px)" }}
          className="sticky z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-blue-600 text-white rounded-xl shadow-lg"
        >
          <span className="text-sm font-bold tabular-nums">
            {picked.size} {picked.size === 1 ? t("orgFileOne") : t("orgFileMany")} {t("fbPickedSuffix")}{" "}
            {picked.size === 1 ? t("fbMoveIt") : t("fbMoveThem")}
          </span>
          <button
            type="button"
            onClick={() => setPicked(new Set())}
            className="px-3 py-1.5 text-xs font-bold bg-white/15 hover:bg-white/25 rounded-lg cursor-pointer"
          >
            {t("cancel")}
          </button>
        </div>
      )}

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {folders.map(({ folder, files }, idx) => {
          const limit = expandedFolders[folder] ?? INITIAL_CHIPS_PER_FOLDER;
          const visibleFiles = files.slice(0, limit);
          const remaining = files.length - visibleFiles.length;
          return (
            <section
              key={folder}
              {...dropTarget(folder, (ids) => move(ids, folder))}
              className={cardClass(
                folder,
                `min-w-0 flex flex-col bg-slate-50 border border-slate-200 rounded-xl transition-colors ${
                  idx >= 6 ? "folder-card-deferred" : ""
                }`,
              )}
            >
              <header className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-200">
                <Folder className="w-5 h-5 text-blue-600 shrink-0" fill="currentColor" fillOpacity={0.15} />
                {renaming?.from === folder ? (
                  <input
                    autoFocus
                    value={renaming.to}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenaming({ from: folder, to: e.target.value })}
                    onBlur={saveRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveRename();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    className="flex-1 min-w-0 px-2 py-1 text-sm font-bold bg-white border border-blue-600 rounded-md focus:outline-none"
                  />
                ) : (
                  <h3 className="flex-1 min-w-0 truncate text-sm font-bold text-slate-900" title={folder}>
                    {showPath(folder)}
                  </h3>
                )}
                <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">{files.length}</span>
                {renaming?.from !== folder && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenaming({ from: folder, to: folder });
                    }}
                    aria-label={`Rename ${folder}`}
                    title={t("fbRenameFolder")}
                    className="p-1 text-slate-400 hover:text-slate-900 hover:bg-white rounded-md cursor-pointer flex items-center justify-center"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </header>
              {files.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs font-semibold text-slate-400">{t("fbDropHere")}</p>
              ) : (
                <ul className="p-2 space-y-1.5 max-h-80 overflow-y-auto">
                  {visibleFiles.map((op) => fileChip(op))}
                  {remaining > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedFolders((prev) => ({ ...prev, [folder]: limit + CHIPS_STEP }));
                        }}
                        className="w-full py-2 text-xs font-bold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer tabular-nums"
                      >
                        {t("showMore")} ({remaining} {t("fbShowMoreCount")})
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </section>
          );
        })}

        {/* New folder: type a name, or just drop files on it */}
        <section
          {...dropTarget("__new__", (ids) => addFolder(ids))}
          className={cardClass(
            "__new__",
            "min-w-0 flex flex-col justify-center gap-3 p-4 border-2 border-dashed border-slate-300 rounded-xl transition-colors",
          )}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
            <FolderPlus className="w-5 h-5 text-blue-600" />
            <span>{t("fbMakeNewFolder")}</span>
          </div>
          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addFolder()}
              placeholder={t("fbFolderNamePlaceholder")}
              className="flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                addFolder(Array.from(picked));
              }}
              className="px-3 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              {t("add")}
            </button>
          </div>
          <p className="text-xs text-slate-500">{t("fbDropToMake")}</p>
        </section>
      </div>

      {/* Left Out tray: anything here is not saved */}
      <section
        {...dropTarget(LEFT_OUT, (ids) => move(ids, LEFT_OUT))}
        className={cardClass(LEFT_OUT, "border-2 border-dashed border-slate-300 rounded-xl transition-colors")}
      >
        <header className="flex items-center gap-2 px-4 py-3">
          <X className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-bold text-slate-700">{t("fbLeftOutTitle")}</h3>
          <span className="text-xs font-bold text-slate-500 tabular-nums">{leftOut.length}</span>
        </header>
        {leftOut.length === 0 ? (
          <p className="px-4 pb-4 text-xs text-slate-500">{t("fbLeftOutHint")}</p>
        ) : (
          <ul className="px-2 pb-2 grid gap-1.5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 max-h-60 overflow-y-auto">
            {leftOut.slice(0, leftOutLimit).map((op) => fileChip(op, true))}
            {leftOut.length > leftOutLimit && (
              <li>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedFolders((prev) => ({ ...prev, [LEFT_OUT]: leftOutLimit + CHIPS_STEP }));
                  }}
                  className="w-full py-2 text-xs font-bold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer tabular-nums"
                >
                  {t("showMore")} ({leftOut.length - leftOutLimit} {t("fbShowMoreCount")})
                </button>
              </li>
            )}
          </ul>
        )}
      </section>
    </div>
  );
}
