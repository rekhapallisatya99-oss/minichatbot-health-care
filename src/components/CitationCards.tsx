import { useState } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import type { CitationSource } from '../types';

interface CitationCardsProps {
  sources: CitationSource[];
  defaultExpanded?: boolean;
}

export function CitationCards({ sources, defaultExpanded = false }: CitationCardsProps) {
  const [expandedAll, setExpandedAll] = useState(defaultExpanded);
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  if (!sources || sources.length === 0) return null;

  const toggleOne = (chunkId: string) => {
    setOpenIds((prev) => ({ ...prev, [chunkId]: !prev[chunkId] }));
  };

  return (
    <div className="mt-4 pt-3.5 border-t border-slate-200/80 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-medium text-[#475569]">
          Sources cited ({sources.length})
        </div>
        <button
          type="button"
          onClick={() => setExpandedAll((v) => !v)}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#1E4D8C] hover:text-[#0B1F3A] transition-colors whitespace-nowrap"
        >
          <span>{expandedAll ? 'Hide excerpts' : 'Show excerpts'}</span>
          {expandedAll ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {sources.map((src) => {
          const isOpen = expandedAll || Boolean(openIds[src.chunkId]);
          const matchPct = Math.round(src.score * 100);
          return (
            <div
              key={`${src.chunkId}-${src.sourceIndex}`}
              className="rounded-lg border border-slate-200 bg-[#F8FAFC] overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleOne(src.chunkId)}
                className="w-full px-3.5 py-2.5 flex items-start justify-between gap-2 text-left hover:bg-[#F1F5F9] transition-colors"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className="font-mono text-[11px] font-semibold text-[#1E4D8C] shrink-0 pt-0.5 tabular-nums">
                    [{src.sourceIndex}]
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#0B1F3A] truncate">
                      <FileText className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                      <span className="truncate">{src.documentName}</span>
                    </div>
                    <div className="text-[12px] text-[#64748B] mt-0.5 tabular-nums">
                      Page {src.pageNumber}
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      {matchPct}% match
                    </div>
                  </div>
                </div>
                {isOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" />
                )}
              </button>
              {isOpen && (
                <div className="px-3.5 pb-3 pt-1.5 border-t border-slate-200/70 bg-white text-[12.5px] leading-relaxed text-[#334155] whitespace-pre-line max-h-48 overflow-y-auto medibot-scroll">
                  {src.excerpt}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
