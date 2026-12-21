/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { saveFile, isPhoneApp } from './lib/saveFile';
import { apiFetch, pingServer, readJson } from './lib/api';
import { LANGUAGES, useI18n } from './lib/i18n';
import { App as CapApp } from '@capacitor/app';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Bookmark,
  CircleHelp,
  Settings,
} from 'lucide-react';
import { HelpPage, TermsPage } from './components/InfoPages';
import { FileOrganizerWorkspace } from './components/FileOrganizerWorkspace';
import { MarkdownReport } from './components/MarkdownReport';
import { ResearchProgressPanel } from './components/ResearchProgressPanel';
import type { ResearchPhase } from './components/ResearchProgressPanel';
import type {
  FollowUpEntry,
  GroundingSource,
  ResearchPlanResponse,
  SavedResearchReport,
  SubQuestionItem,
  WorkspacePreferences,
} from './types/research';

type ActiveView = 'research' | 'organizer' | 'history' | 'how-it-works' | 'preferences' | 'terms';
type WorkflowStage = 'idle' | 'planning' | 'awaiting-approval' | 'researching' | 'completed';

const STORAGE_REPORTS_KEY = 'prospers_saved_reports_v1';
const STORAGE_PREFS_KEY = 'prospers_workspace_prefs_v1';

const DEFAULT_PREFS: WorkspacePreferences = {
  defaultMode: 'instant',
  defaultDepth: 'detailed',
  customInstructions: '',
};

function getDomainFromUri(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return uri;
  }
}

function formatReadableDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function App() {
  const { lang, setLang, t } = useI18n();
  const [activeView, setActiveView] = useState<ActiveView>('organizer');
  const [langMenuOpen, setLangMenuOpen] = useState<boolean>(false);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const viewHistoryRef = useRef<ActiveView[]>([]);
  const activeViewRef = useRef<ActiveView>('organizer');
  activeViewRef.current = activeView;

  const navigate = (next: ActiveView, push = true) => {
    if (next === activeViewRef.current) return;
    if (push) viewHistoryRef.current.push(activeViewRef.current);
    setActiveView(next);
    setLangMenuOpen(false);
  };

  // Gently wake Render in the background (skipped in Private Mode / offline)
  useEffect(() => {
    pingServer();
  }, []);

  // Close language menu on outside click or Escape
  useEffect(() => {
    if (!langMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [langMenuOpen]);

  // Every page opens at the top
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeView]);

  // Remember how tall the top bar is, so bars that stick to the top sit just under it
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const set = () => document.documentElement.style.setProperty('--hdr', `${Math.round(el.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const open = (e: Event) => {
      const view = (e as CustomEvent<string>).detail as ActiveView;
      if (view) {
        navigate(view);
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener('prospers:open', open);
    return () => window.removeEventListener('prospers:open', open);
  }, []);

  // Android hardware / gesture Back button: step back through modal/steps/views instead of quitting
  useEffect(() => {
    if (!isPhoneApp()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('backButton', () => {
      if (langMenuRef.current && langMenuOpen) {
        setLangMenuOpen(false);
        return;
      }
      if (activeViewRef.current === 'organizer') {
        const ev = new CustomEvent('prospers:back', { cancelable: true });
        window.dispatchEvent(ev);
        if (ev.defaultPrevented) return;
      }
      const prev = viewHistoryRef.current.pop();
      if (prev) {
        setActiveView(prev);
        return;
      }
      if (activeViewRef.current !== 'organizer') {
        setActiveView('organizer');
        return;
      }
      void CapApp.exitApp();
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, [langMenuOpen]);

  const [organizerResetKey, setOrganizerResetKey] = useState<number>(0);

  // Workspace preferences
  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) {
        return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PREFS;
  });
  const [prefsSavedToast, setPrefsSavedToast] = useState<boolean>(false);

  // Saved reports library
  const [savedReports, setSavedReports] = useState<SavedResearchReport[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_REPORTS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [historySearch, setHistorySearch] = useState<string>('');

  // Current task inputs
  const [topic, setTopic] = useState<string>('');
  const [context, setContext] = useState<string>('');
  const [workflowMode, setWorkflowMode] = useState<'instant' | 'guided'>(prefs.defaultMode);
  const [depth, setDepth] = useState<'concise' | 'detailed'>(prefs.defaultDepth);

  // Active workflow state
  const [stage, setStage] = useState<WorkflowStage>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [reportTitle, setReportTitle] = useState<string>('');
  const [welcomeMessage, setWelcomeMessage] = useState<string>('');
  const [permissionPrompt, setPermissionPrompt] = useState<string>('');
  const [subQuestions, setSubQuestions] = useState<SubQuestionItem[]>([]);
  const [newSubQuestionText, setNewSubQuestionText] = useState<string>('');
  const [clientNote, setClientNote] = useState<string>('');

  // Real-time streaming sub-question progress state
  const [activeSubQIndex, setActiveSubQIndex] = useState<number>(0);
  const [completedSubQIndices, setCompletedSubQIndices] = useState<number[]>([]);
  const [researchPhase, setResearchPhase] = useState<ResearchPhase>('searching');
  const [researchStatusDetail, setResearchStatusDetail] = useState<string>(
    'Searching authoritative primary sources...'
  );
  const [liveSourcesCount, setLiveSourcesCount] = useState<number>(0);

  // Compiled report state
  const [activeReportId, setActiveReportId] = useState<string>('');
  const [reportMarkdown, setReportMarkdown] = useState<string>('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [completedAt, setCompletedAt] = useState<string>('');
  const [followUps, setFollowUps] = useState<FollowUpEntry[]>([]);
  const [followUpInput, setFollowUpInput] = useState<string>('');
  const [isSendingFollowUp, setIsSendingFollowUp] = useState<boolean>(false);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);

  const topicInputRef = useRef<HTMLTextAreaElement | null>(null);

  const starterPrompts = useMemo(
    () => [
      { category: t('resEx1Cat'), title: t('resEx1Title'), prompt: t('resEx1Prompt') },
      { category: t('resEx2Cat'), title: t('resEx2Title'), prompt: t('resEx2Prompt') },
      { category: t('resEx3Cat'), title: t('resEx3Title'), prompt: t('resEx3Prompt') },
      { category: t('resEx4Cat'), title: t('resEx4Title'), prompt: t('resEx4Prompt') },
    ],
    [lang],
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_REPORTS_KEY, JSON.stringify(savedReports));
    } catch {
      // ignore quota errors
    }
  }, [savedReports]);

  const filteredReports = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return savedReports;
    return savedReports.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.reportMarkdown.toLowerCase().includes(q)
    );
  }, [savedReports, historySearch]);

  const saveReportToLibrary = (entry: SavedResearchReport) => {
    setSavedReports((prev) => {
      const existingIndex = prev.findIndex((r) => r.id === entry.id);
      if (existingIndex !== -1) {
        const updated = [...prev];
        updated[existingIndex] = entry;
        return updated;
      }
      return [entry, ...prev];
    });
  };

  const resetForNewTask = () => {
    if (activeView === 'organizer') {
      setOrganizerResetKey((k) => k + 1);
      return;
    }
    navigate('research');
    setStage('idle');
    setErrorMessage('');
    setTopic('');
    setContext('');
    setReportTitle('');
    setWelcomeMessage('');
    setPermissionPrompt('');
    setSubQuestions([]);
    setNewSubQuestionText('');
    setClientNote('');
    setActiveReportId('');
    setReportMarkdown('');
    setSources([]);
    setCompletedAt('');
    setFollowUps([]);
    setFollowUpInput('');
    window.setTimeout(() => {
      topicInputRef.current?.focus();
    }, 50);
  };

  // Real-time NDJSON streaming execution for live per-sub-question status updates
  const runDeepSynthesis = async (
    targetTopic: string,
    targetContext: string,
    targetTitle: string,
    approvedItems: SubQuestionItem[],
    note: string,
    selectedDepth: 'concise' | 'detailed'
  ) => {
    const enabledItems = approvedItems.filter((item) => item.enabled);
    setStage('researching');
    setErrorMessage('');
    setActiveSubQIndex(0);
    setCompletedSubQIndices([]);
    setResearchPhase('searching');
    setResearchStatusDetail(
      `Searching primary sources for sub-question 1 of ${Math.max(1, enabledItems.length)}...`
    );
    setLiveSourcesCount(0);

    // Gentle pacing fallback timer so long searches before the first marker still advance smoothly if needed
    let currentPacedIdx = 0;
    const fallbackTimer = window.setInterval(() => {
      setActiveSubQIndex((prev) => {
        if (prev < 0) return prev; // already in synthesis
        if (currentPacedIdx < enabledItems.length - 1) {
          currentPacedIdx = Math.max(prev, currentPacedIdx) + 1;
          setCompletedSubQIndices((done) =>
            done.includes(currentPacedIdx - 1) ? done : [...done, currentPacedIdx - 1]
          );
          setResearchStatusDetail(
            `Investigating sub-question ${currentPacedIdx + 1} of ${enabledItems.length}...`
          );
          return currentPacedIdx;
        }
        return prev;
      });
    }, 6500);

    try {
      const response = await apiFetch('/api/research/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: targetTopic,
          context: targetContext,
          subQuestions: enabledItems.map((item) => ({
            question: item.question,
            stepDescription: item.stepDescription,
          })),
          clientNote: note,
          depth: selectedDepth,
          customInstructions: prefs.customInstructions,
          stream: true,
          language: lang,
        }),
      });

      const isStream = (response.headers.get('content-type') ?? '').includes('ndjson');
      if (!response.ok || !response.body || !isStream) {
        // readJson turns a web page or outage into a plain-English message
        const errJson = await readJson<{ error?: string }>(response);
        throw new Error(errJson.error || 'Unable to compile the research report.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalPayload: {
        reportMarkdown: string;
        sources: GroundingSource[];
        completedAt: string;
      } | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const trimmed = rawLine.trim();
          if (!trimmed) continue;
          const event = JSON.parse(trimmed) as {
            type: 'progress' | 'sources_count' | 'complete' | 'error';
            activeIndex?: number;
            completedIndices?: number[];
            phase?: ResearchPhase;
            detail?: string;
            count?: number;
            reportMarkdown?: string;
            sources?: GroundingSource[];
            completedAt?: string;
            error?: string;
          };

          if (event.type === 'error') {
            throw new Error(event.error || 'Unable to complete the research report.');
          }

          if (event.type === 'progress') {
            if (typeof event.activeIndex === 'number') {
              currentPacedIdx = Math.max(currentPacedIdx, event.activeIndex);
              setActiveSubQIndex(event.activeIndex);
            }
            if (Array.isArray(event.completedIndices)) {
              setCompletedSubQIndices(event.completedIndices);
            }
            if (event.phase) {
              setResearchPhase(event.phase);
            }
            if (event.detail) {
              setResearchStatusDetail(event.detail);
            }
          } else if (event.type === 'sources_count' && typeof event.count === 'number') {
            setLiveSourcesCount(event.count);
          } else if (event.type === 'complete') {
            finalPayload = {
              reportMarkdown: event.reportMarkdown ?? '',
              sources: Array.isArray(event.sources) ? event.sources : [],
              completedAt: event.completedAt || new Date().toISOString(),
            };
          }
        }
      }

      if (!finalPayload) {
        throw new Error('The research stream closed before completing. Please try again.');
      }

      const id = `report_${Date.now()}`;
      setActiveReportId(id);
      setReportMarkdown(finalPayload.reportMarkdown);
      setSources(finalPayload.sources);
      setCompletedAt(finalPayload.completedAt);
      setFollowUps([]);
      setStage('completed');

      saveReportToLibrary({
        id,
        title: targetTitle || targetTopic.slice(0, 70),
        topic: targetTopic,
        context: targetContext,
        depth: selectedDepth,
        subQuestions: approvedItems,
        reportMarkdown: finalPayload.reportMarkdown,
        sources: finalPayload.sources,
        followUps: [],
        createdAt: finalPayload.completedAt,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Something went wrong during web verification.'
      );
      setStage(approvedItems.length > 0 ? 'awaiting-approval' : 'idle');
    } finally {
      window.clearInterval(fallbackTimer);
    }
  };

  const handleStartResearch = async (overrideTopic?: string) => {
    const chosenTopic = (overrideTopic ?? topic).trim();
    if (!chosenTopic) {
      topicInputRef.current?.focus();
      return;
    }
    if (overrideTopic) {
      setTopic(overrideTopic);
    }

    setErrorMessage('');
    setStage('planning');
    setSubQuestions([]);
    setReportMarkdown('');
    setSources([]);
    setFollowUps([]);

    try {
      const response = await apiFetch('/api/research/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: chosenTopic,
          context: context.trim(),
          customInstructions: prefs.customInstructions,
          language: lang,
        }),
      });

      const data = (await readJson(response)) as unknown as ResearchPlanResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Unable to build the research plan.');
      }

      const mappedSubQuestions: SubQuestionItem[] = (data.subQuestions ?? []).map((sq, idx) => ({
        id: sq.id || `sq_${idx + 1}`,
        question: sq.question,
        stepDescription: sq.stepDescription,
        enabled: true,
      }));

      const resolvedTitle = data.reportTitle || chosenTopic;
      setReportTitle(resolvedTitle);
      setWelcomeMessage(data.welcomeMessage || '');
      setPermissionPrompt(
        data.permissionPrompt || 'Would you like me to proceed with researching these questions?'
      );
      setSubQuestions(mappedSubQuestions);

      if (workflowMode === 'instant') {
        await runDeepSynthesis(
          chosenTopic,
          context.trim(),
          resolvedTitle,
          mappedSubQuestions,
          '',
          depth
        );
      } else {
        setStage('awaiting-approval');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to start research right now. Please try again.'
      );
      setStage('idle');
    }
  };

  const handleAddSubQuestion = () => {
    const trimmed = newSubQuestionText.trim();
    if (!trimmed) return;
    setSubQuestions((prev) => [
      ...prev,
      {
        id: `custom_${Date.now()}`,
        question: trimmed,
        stepDescription: 'Custom question added by client for primary-source verification.',
        enabled: true,
      },
    ]);
    setNewSubQuestionText('');
  };

  const handleFollowUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = followUpInput.trim();
    if (!trimmed || isSendingFollowUp) return;

    setIsSendingFollowUp(true);
    setErrorMessage('');

    try {
      const combinedPriorContext = [
        reportMarkdown,
        ...followUps.map((f) => `Follow-up Q: ${f.question}\n\nAnswer:\n${f.answerMarkdown}`),
      ].join('\n\n---\n\n');

      const response = await apiFetch('/api/research/followup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          previousReport: combinedPriorContext,
          followUpQuestion: trimmed,
          customInstructions: prefs.customInstructions,
          language: lang,
        }),
      });

      const data = await readJson<{ error?: string } & Record<string, any>>(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to complete follow-up check.');
      }

      const newEntry: FollowUpEntry = {
        id: `fu_${Date.now()}`,
        question: trimmed,
        answerMarkdown: data.answerMarkdown || '',
        sources: Array.isArray(data.sources) ? data.sources : [],
        completedAt: data.completedAt || new Date().toISOString(),
      };

      const nextFollowUps = [...followUps, newEntry];
      setFollowUps(nextFollowUps);
      setFollowUpInput('');

      const existingUris = new Set(sources.map((s) => s.uri));
      const mergedSources = [...sources];
      for (const s of newEntry.sources) {
        if (!existingUris.has(s.uri)) {
          existingUris.add(s.uri);
          mergedSources.push(s);
        }
      }
      setSources(mergedSources);

      if (activeReportId) {
        saveReportToLibrary({
          id: activeReportId,
          title: reportTitle || topic.slice(0, 70),
          topic,
          context,
          depth,
          subQuestions,
          reportMarkdown,
          sources: mergedSources,
          followUps: nextFollowUps,
          createdAt: completedAt || new Date().toISOString(),
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to answer follow-up right now.'
      );
    } finally {
      setIsSendingFollowUp(false);
    }
  };

  const buildPlainExportText = () => {
    const lines: string[] = [
      `# ${reportTitle || topic}`,
      `Prepared by Prospers Solutions · ${completedAt ? formatReadableDate(completedAt, lang) : ''}`,
      '',
      `Original Request: ${topic}`,
      '',
      reportMarkdown,
    ];

    if (followUps.length > 0) {
      lines.push('', '---', '## Follow-Up Clarifications');
      for (const item of followUps) {
        lines.push('', `### Question: ${item.question}`, '', item.answerMarkdown);
      }
    }

    if (sources.length > 0) {
      lines.push('', '---', '## Verified Web Sources');
      sources.forEach((src, index) => {
        lines.push(`${index + 1}. ${src.title} — ${src.uri}`);
      });
    }

    return lines.join('\n');
  };

  const handleCopyFullReport = async () => {
    const text = buildPlainExportText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedReport(true);
    window.setTimeout(() => setCopiedReport(false), 1800);
  };

  const handleDownloadReport = () => {
    const text = buildPlainExportText();
    const safeSlug = (reportTitle || topic || 'research-report')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50);
    // .txt opens on every phone and computer with one tap (.md needs special apps)
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    saveFile(blob, `${safeSlug || 'prospers-report'}.txt`).catch((err) => {
      console.error('Could not save report:', err);
    });
  };

  const openSavedReport = (saved: SavedResearchReport) => {
    setTopic(saved.topic);
    setContext(saved.context);
    setDepth(saved.depth);
    setReportTitle(saved.title);
    setSubQuestions(saved.subQuestions);
    setActiveReportId(saved.id);
    setReportMarkdown(saved.reportMarkdown);
    setSources(saved.sources);
    setFollowUps(saved.followUps ?? []);
    setCompletedAt(saved.createdAt);
    setErrorMessage('');
    setStage('completed');
    setActiveView('research');
  };

  const deleteSavedReport = (id: string) => {
    setSavedReports((prev) => prev.filter((r) => r.id !== id));
    if (activeReportId === id) {
      resetForNewTask();
    }
  };

  const handleSavePreferences = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage error
    }
    setWorkflowMode(prefs.defaultMode);
    setDepth(prefs.defaultDepth);
    setPrefsSavedToast(true);
    window.setTimeout(() => setPrefsSavedToast(false), 2000);
  };

  const enabledQuestionCount = subQuestions.filter((q) => q.enabled).length;

  return (
    <div className="app-readable min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Compact Top Bar (hidden when printing PDF) */}
      <header ref={headerRef} className="sticky top-0 z-20 bg-white border-b border-slate-200 px-3 sm:px-6 py-2.5 sm:py-3.5 print:hidden">
        <div className="max-w-[1200px] mx-auto flex items-center justify-between gap-2 sm:gap-6">
          <button
            type="button"
            onClick={() => navigate('organizer')}
            className="inline-flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/icon-192.png"
              alt=""
              aria-hidden="true"
              width={32}
              height={32}
              className="w-8 h-8 rounded-lg shadow-sm shrink-0"
            />
            <span className="sm:hidden">Prospers</span>
            <span className="hidden sm:inline">{t('appName')}</span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigate('organizer')}
              className={`hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'organizer' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              {t('navOrganizer')}
            </button>
            <button
              type="button"
              onClick={() => navigate('research')}
              className={`hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'research' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              {t('navResearch')}
            </button>
            <button
              type="button"
              onClick={() => navigate('history')}
              className={`hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                activeView === 'history' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              {t('navSaved')} ({savedReports.length})
            </button>
            <button
              type="button"
              onClick={() => navigate('how-it-works')}
              className={`hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'how-it-works' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              {t('navHelp')}
            </button>
            <button
              type="button"
              onClick={() => navigate('preferences')}
              className={`hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'preferences' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              {t('navPrefs')}
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* One-tap 4-language switcher */}
            <div ref={langMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={langMenuOpen}
                aria-label={t('language')}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                <span>{lang.toUpperCase()}</span>
              </button>
              {langMenuOpen && (
                <div
                  role="menu"
                  aria-label={t('language')}
                  className="absolute right-0 mt-1.5 w-36 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-40"
                >
                  {LANGUAGES.map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={lang === opt.code}
                      onClick={() => {
                        setLang(opt.code);
                        setLangMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs cursor-pointer ${
                        lang === opt.code
                          ? 'bg-blue-50 text-blue-700 font-bold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="text-[10px] text-slate-400 font-mono">{opt.short}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={resetForNewTask}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{activeView === 'organizer' ? t('startNew') : t('newTask')}</span>
            </button>
          </div>
        </div>

        {/* Phones: five compact buttons with icon and short name */}
        <nav aria-label={t('mainNavLabel')} className="grid md:hidden grid-cols-5 gap-1 pt-1.5 mt-2 border-t border-slate-100">
          {(
            [
              ['organizer', t('navOrganizerShort'), FolderOpen],
              ['research', t('navResearchShort'), Search],
              ['history', `${t('navSavedShort')} (${savedReports.length})`, Bookmark],
              ['how-it-works', t('navHelp'), CircleHelp],
              ['preferences', t('navPrefsShort'), Settings],
            ] as const
          ).map(([view, label, Icon]) => (
            <button
              key={view}
              type="button"
              onClick={() => navigate(view)}
              aria-current={activeView === view ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-bold tabular-nums cursor-pointer ${
                activeView === view ? 'bg-blue-50 text-blue-700' : 'text-slate-600 active:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span className="truncate max-w-full">{label}</span>
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-5 sm:py-9">
        {/* VIEW 1 (DEFAULT): DEVICE FILE ORGANIZER — kept mounted so Help/Terms never wipe progress */}
        <div
          className={activeView === 'organizer' ? '' : 'spa-view-inactive'}
          aria-hidden={activeView !== 'organizer'}
          inert={activeView !== 'organizer'}
        >
          <FileOrganizerWorkspace key={organizerResetKey} isActive={activeView === 'organizer'} />
        </div>

        {/* VIEW 2: STREAMLINED ONE-TAP WEB RESEARCH */}
        {activeView === 'research' && (
          <div className="space-y-6">
            {errorMessage && (
              <div
                role="alert"
                className="max-w-xl mx-auto p-4 bg-red-50 border border-red-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-900 print:hidden"
              >
                <span>{errorMessage}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {topic.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage('');
                        if (stage === 'awaiting-approval' && subQuestions.length > 0) {
                          runDeepSynthesis(
                            topic,
                            context,
                            reportTitle,
                            subQuestions,
                            clientNote,
                            depth
                          );
                        } else {
                          handleStartResearch();
                        }
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t('retryNow')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setErrorMessage('')}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-white border border-red-300 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t('dismiss')}
                  </button>
                </div>
              </div>
            )}

            {/* STAGE: IDLE */}
            {stage === 'idle' && (
              <div className="max-w-xl mx-auto space-y-5">
                <section className="text-center space-y-1.5 pt-1">
                  <p className="text-xs text-slate-500">{t('resEyebrow')}</p>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                    {t('resTitle')}
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {t('resSubtitle')}
                  </p>
                </section>

                {/* One-tap Question Box */}
                <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                  <label htmlFor="research-topic-input" className="sr-only">
                    {t('resTitle')}
                  </label>
                  <textarea
                    ref={topicInputRef}
                    id="research-topic-input"
                    rows={3}
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleStartResearch();
                      }
                    }}
                    placeholder={t('resPlaceholder')}
                    className="w-full p-3 text-sm bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-colors resize-y"
                  />

                  <button
                    type="button"
                    onClick={() => handleStartResearch()}
                    disabled={!topic.trim()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Search className="w-4 h-4" aria-hidden="true" />
                    <span>{t('resSearchBtn')}</span>
                  </button>

                  {/* Extra toggles tucked under Options */}
                  <details className="pt-1 text-sm">
                    <summary className="cursor-pointer text-xs font-bold text-slate-600 hover:text-slate-900">
                      {t('options')}
                    </summary>
                    <div className="pt-3 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setWorkflowMode('instant')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              workflowMode === 'instant'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {t('resModeInstant')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWorkflowMode('guided')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              workflowMode === 'guided'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {t('resModeGuided')}
                          </button>
                        </div>

                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setDepth('detailed')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              depth === 'detailed'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {t('resDepthDetailed')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDepth('concise')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              depth === 'concise'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {t('resDepthConcise')}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="extra-context-input" className="text-xs font-semibold text-slate-700 block">
                          {t('resExtraContextLabel')}
                        </label>
                        <input
                          id="extra-context-input"
                          type="text"
                          value={context}
                          onChange={(e) => setContext(e.target.value)}
                          placeholder={t('resExtraContextPlaceholder')}
                          className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  </details>
                </section>

                {/* One-tap everyday examples */}
                <section className="space-y-2.5">
                  <h2 className="text-xs font-semibold text-slate-500">{t('resExamplesTitle')}</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {starterPrompts.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => handleStartResearch(item.prompt)}
                        className="text-left p-3.5 bg-white border border-slate-200 rounded-xl hover:border-blue-400 hover:bg-blue-50/20 transition-colors space-y-1 cursor-pointer group"
                      >
                        <div className="text-[11px] text-slate-500">{item.category}</div>
                        <div className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                          {item.title}
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {item.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* STAGE: PLANNING SKELETON */}
            {stage === 'planning' && (
              <section className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-blue-700">{t('resPlanningStep')}</div>
                  <h2 className="text-xl font-bold text-slate-900">{t('resPlanningTitle')}</h2>
                  <p className="text-sm text-slate-600">{topic}</p>
                </div>
                <div className="space-y-3 pt-2">
                  {[1, 2, 3, 4].map((num) => (
                    <div key={num} className="h-14 bg-slate-100 rounded-xl animate-pulse" />
                  ))}
                </div>
              </section>
            )}

            {/* STAGE: AWAITING CLIENT APPROVAL */}
            {stage === 'awaiting-approval' && (
              <section className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
                <div className="space-y-2 pb-5 border-b border-slate-200">
                  <div className="text-xs text-slate-500">{t('resApprovalReady')}</div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                    {reportTitle || t('resApprovalTitle')}
                  </h2>
                  {welcomeMessage && (
                    <p className="text-sm sm:text-base text-slate-700 leading-relaxed">
                      {welcomeMessage}
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{t('resPlannedQuestions')}</span>
                    <span className="tabular-nums">
                      {enabledQuestionCount} {t('orgOf')} {subQuestions.length} {t('resSelectedSuffix')}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {subQuestions.map((item, idx) => (
                      <label
                        key={item.id}
                        className="flex items-start gap-3.5 p-4 hover:bg-slate-50/80 transition-colors cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSubQuestions((prev) =>
                              prev.map((q) => (q.id === item.id ? { ...q, enabled: checked } : q))
                            );
                          }}
                          className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900">
                            <span className="font-mono text-xs text-slate-400 mr-2 tabular-nums">
                              0{idx + 1}.
                            </span>
                            {item.question}
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {item.stepDescription}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newSubQuestionText}
                      onChange={(e) => setNewSubQuestionText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSubQuestion();
                        }
                      }}
                      placeholder={t('resAddAnglePlaceholder')}
                      className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={handleAddSubQuestion}
                      disabled={!newSubQuestionText.trim()}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t('resAddStep')}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <label htmlFor="approval-note" className="text-xs font-semibold text-slate-700">
                    {t('resNoteBefore')}
                  </label>
                  <input
                    id="approval-note"
                    type="text"
                    value={clientNote}
                    onChange={(e) => setClientNote(e.target.value)}
                    placeholder={t('resNotePlaceholder')}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <p className="text-xs text-slate-600">{permissionPrompt}</p>
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={resetForNewTask}
                      className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t('resEditQuestion')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runDeepSynthesis(
                          topic,
                          context,
                          reportTitle,
                          subQuestions,
                          clientNote,
                          depth
                        )
                      }
                      disabled={enabledQuestionCount === 0}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{t('resApproveBtn')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* STAGE: REAL-TIME SUB-QUESTION PROGRESS INDICATOR */}
            {stage === 'researching' && (
              <ResearchProgressPanel
                reportTitle={reportTitle}
                subQuestions={subQuestions}
                activeIndex={activeSubQIndex}
                completedIndices={completedSubQIndices}
                phase={researchPhase}
                statusDetail={researchStatusDetail}
                sourcesFoundCount={liveSourcesCount}
              />
            )}

            {/* STAGE: COMPLETED REPORT */}
            {stage === 'completed' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-8 space-y-6">
                  <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 print:hidden">
                    <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                      <span>{t('resVerifiedReport')}</span>
                      {completedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatReadableDate(completedAt, lang)}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{sources.length} {t('resWebSources')}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyFullReport}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedReport ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedReport ? t('resCopied') : t('resCopyReport')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadReport}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t('resDownload')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{t('resPrintPdf')}</span>
                      </button>
                    </div>
                  </div>

                  <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 print:border-none print:p-0 space-y-6">
                    <header className="pb-6 border-b border-slate-200 space-y-2">
                      <div className="text-xs text-slate-500">{t('resBriefLabel')}</div>
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                        {reportTitle || topic}
                      </h1>
                      <p className="text-sm text-slate-600">
                        <strong className="font-semibold text-slate-800">{t('resRequestLabel')}</strong>{' '}
                        {topic}
                      </p>
                    </header>

                    <MarkdownReport content={reportMarkdown} />

                    {followUps.length > 0 && (
                      <div className="pt-6 border-t border-slate-200 space-y-6">
                        <h2 className="text-lg font-bold text-slate-900">{t('resFollowUpHeading')}</h2>
                        {followUps.map((entry) => (
                          <div
                            key={entry.id}
                            className="pt-4 first:pt-0 border-t first:border-t-0 border-slate-100 space-y-3"
                          >
                            <div className="text-sm font-semibold text-blue-800">
                              {t('resFollowUpQ')} {entry.question}
                            </div>
                            <MarkdownReport content={entry.answerMarkdown} />
                          </div>
                        ))}
                      </div>
                    )}
                  </article>

                  <form
                    onSubmit={handleFollowUpSubmit}
                    className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-3 print:hidden"
                  >
                    <div>
                      <label htmlFor="followup-input" className="text-sm font-semibold text-slate-900">
                        {t('resFollowUpLabel')}
                      </label>
                      <p className="text-xs text-slate-500 mt-0.5">{t('resFollowUpHint')}</p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        id="followup-input"
                        type="text"
                        value={followUpInput}
                        onChange={(e) => setFollowUpInput(e.target.value)}
                        disabled={isSendingFollowUp}
                        placeholder={t('resFollowUpPlaceholder')}
                        className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="submit"
                        disabled={!followUpInput.trim() || isSendingFollowUp}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>{isSendingFollowUp ? t('resVerifying') : t('resFollowUpBtn')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </form>
                </div>

                <aside className="lg:col-span-4 space-y-6 print:mt-8">
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-900">{t('resSourcesTitle')}</h2>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {sources.length} {t('resLinksWord')}
                      </span>
                    </div>

                    {sources.length === 0 ? (
                      <p className="text-xs text-slate-500 leading-relaxed">{t('resInlineNote')}</p>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto pr-1">
                        {sources.map((src, idx) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 group"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="text-xs font-medium text-slate-900 group-hover:text-blue-700 transition-colors line-clamp-2">
                                <span className="font-mono text-slate-400 mr-1.5 tabular-nums">
                                  [{idx + 1}]
                                </span>
                                {src.title}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {getDomainFromUri(src.uri)}
                              </div>
                            </div>
                            <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 shrink-0 mt-0.5" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  {subQuestions.filter((q) => q.enabled).length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-3 print:hidden">
                      <h2 className="text-sm font-semibold text-slate-900">{t('resQuestionsChecked')}</h2>
                      <ol className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                        {subQuestions
                          .filter((q) => q.enabled)
                          .map((item, idx) => (
                            <li key={item.id} className="flex items-start gap-2">
                              <span className="font-mono tabular-nums text-slate-400 shrink-0">
                                0{idx + 1}.
                              </span>
                              <span>{item.question}</span>
                            </li>
                          ))}
                      </ol>
                    </div>
                  )}
                </aside>
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: SAVED REPORTS LIBRARY */}
        {activeView === 'history' && (
          <section className="max-w-3xl mx-auto space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('savedTitle')}</h1>
                <p className="text-sm text-slate-600">{t('savedSubtitle')}</p>
              </div>

              {savedReports.length > 0 && (
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder={t('savedFilterPlaceholder')}
                    className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                  />
                </div>
              )}
            </div>

            {savedReports.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3 max-w-md mx-auto">
                <h2 className="text-base font-bold text-slate-900">{t('savedEmptyTitle')}</h2>
                <p className="text-sm text-slate-600 leading-relaxed">{t('savedEmptyDesc')}</p>
                <button
                  type="button"
                  onClick={() => {
                    navigate('research');
                    resetForNewTask();
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  <span>{t('savedStartFirst')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800">
                  {t('savedNoMatch')} &ldquo;{historySearch}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => setHistorySearch('')}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  {t('savedClearFilter')}
                </button>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200 overflow-hidden">
                {filteredReports.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                        <span>{formatReadableDate(item.createdAt, lang)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.sources.length} {t('savedSources')}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.depth === 'concise' ? t('savedQuick') : t('savedDetailed')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openSavedReport(item)}
                        className="text-left text-base font-bold text-slate-900 hover:text-blue-700 transition-colors block truncate w-full cursor-pointer"
                      >
                        {item.title}
                      </button>
                      <p className="text-xs text-slate-600 line-clamp-1">{item.topic}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openSavedReport(item)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t('savedOpen')}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSavedReport(item.id)}
                        aria-label={`${t('delete')} ${item.title}`}
                        className="p-2 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* VIEW 4: HELP */}
        {activeView === 'how-it-works' && (
          <HelpPage go={(v) => { navigate(v); window.scrollTo(0, 0); }} />
        )}

        {/* TERMS AND CONDITIONS */}
        {activeView === 'terms' && (
          <TermsPage go={(v) => { navigate(v); window.scrollTo(0, 0); }} />
        )}

        {/* VIEW 5: WORKSPACE PREFERENCES */}
        {activeView === 'preferences' && (
          <section className="max-w-xl mx-auto space-y-5">
            <div className="space-y-1 pb-4 border-b border-slate-200">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('prefsTitle')}</h1>
              <p className="text-sm text-slate-600">{t('prefsSubtitle')}</p>
            </div>

            <form
              onSubmit={handleSavePreferences}
              className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-800 block">
                  {t('prefsDefaultFlow')}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, defaultMode: 'instant' }))}
                    className={`p-3.5 text-left rounded-xl border transition-colors cursor-pointer ${
                      prefs.defaultMode === 'instant'
                        ? 'border-blue-600 bg-blue-50/40'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">{t('resModeInstant')}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{t('prefsInstantDesc')}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, defaultMode: 'guided' }))}
                    className={`p-3.5 text-left rounded-xl border transition-colors cursor-pointer ${
                      prefs.defaultMode === 'guided'
                        ? 'border-blue-600 bg-blue-50/40'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">{t('resModeGuided')}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{t('prefsGuidedDesc')}</div>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-800 block">
                  {t('prefsDefaultLength')}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, defaultDepth: 'detailed' }))}
                    className={`p-3.5 text-left rounded-xl border transition-colors cursor-pointer ${
                      prefs.defaultDepth === 'detailed'
                        ? 'border-blue-600 bg-blue-50/40'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">{t('savedDetailed')}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{t('prefsDetailedDesc')}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, defaultDepth: 'concise' }))}
                    className={`p-3.5 text-left rounded-xl border transition-colors cursor-pointer ${
                      prefs.defaultDepth === 'concise'
                        ? 'border-blue-600 bg-blue-50/40'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">{t('resDepthConcise')}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{t('prefsConciseDesc')}</div>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="standing-instructions"
                  className="text-xs font-semibold text-slate-800 block"
                >
                  {t('prefsStandingLabel')}
                </label>
                <textarea
                  id="standing-instructions"
                  rows={3}
                  value={prefs.customInstructions}
                  onChange={(e) => setPrefs((p) => ({ ...p, customInstructions: e.target.value }))}
                  placeholder={t('prefsStandingPlaceholder')}
                  className="w-full p-3 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 resize-y"
                />
                <p className="text-xs text-slate-500">{t('prefsStandingHint')}</p>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setPrefs(DEFAULT_PREFS)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('prefsReset')}</span>
                </button>

                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  {prefsSavedToast ? <Check className="w-3.5 h-3.5" /> : null}
                  <span>{prefsSavedToast ? t('prefsSaved') : t('prefsSave')}</span>
                </button>
              </div>
            </form>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 sm:px-6 py-4 mt-auto print:hidden">
        <div className="max-w-[1200px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>{t('footerCopyright')}</span>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => navigate('organizer')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              {t('navOrganizer')}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigate('how-it-works')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              {t('navHelp')}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigate('terms')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              {t('footerTerms')}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigate('history')}
              className="hover:text-slate-900 transition-colors cursor-pointer tabular-nums"
            >
              {t('navSaved')} ({savedReports.length})
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
