// "Where am I?" line at the top of the File Organizer: 1 Pick → 2 Answer → 3 Save.
import React from "react";
import { Check } from "lucide-react";
import { useI18n } from "../lib/i18n";

interface Props {
  /** 1, 2 or 3 = the step you're on; steps.length + 1 = all done */
  current: number;
  steps: string[];
}

export function StepLine({ current, steps }: Props) {
  const { t } = useI18n();
  const allDone = current > steps.length;
  return (
    <nav aria-label={t("progressLabel")} className="max-w-3xl mx-auto">
      <ol className="flex items-center gap-1.5 sm:gap-3">
        {steps.map((label, i) => {
          const n = i + 1;
          const done = n < current;
          const now = n === current;
          return (
            <React.Fragment key={label}>
              {i > 0 && (
                <li aria-hidden="true" className={`flex-1 h-0.5 min-w-3 rounded ${done || now ? "bg-blue-600" : "bg-slate-200"}`} />
              )}
              <li
                aria-current={now ? "step" : undefined}
                className="flex items-center gap-2 shrink-0"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-bold tabular-nums shrink-0 ${
                    done
                      ? "bg-emerald-600 text-white"
                      : now
                        ? "bg-blue-600 text-white ring-4 ring-blue-100"
                        : "bg-white text-slate-400 border-2 border-slate-200"
                  }`}
                >
                  {done ? <Check className="w-4 h-4" strokeWidth={3} /> : n}
                </span>
                <span
                  className={`text-xs sm:text-sm font-bold ${now ? "text-slate-900" : done ? "text-emerald-700" : "text-slate-400"} ${
                    now ? "" : "hidden sm:inline"
                  }`}
                >
                  {label}
                  {done && <span className="sr-only"> {t("doneBadge")}</span>}
                </span>
              </li>
            </React.Fragment>
          );
        })}
      </ol>
      {allDone && (
        <p className="mt-2 text-center text-sm font-bold text-emerald-700">{t("allDone")}</p>
      )}
    </nav>
  );
}
