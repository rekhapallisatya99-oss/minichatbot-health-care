import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FileText,
  Loader2,
  Search,
} from 'lucide-react';
import { semanticSearchApi } from '../api';
import type { KnowledgeBaseStats, SearchHit } from '../types';

interface PipelineViewProps {
  stats: KnowledgeBaseStats;
  generationModel: string;
  embeddingModel: string;
}

const PIPELINE_STEPS = [
  { number: '01', title: 'PDF Upload', detail: 'Multi-file upload with magic-byte validation and SHA-256 deduplication.' },
  { number: '02', title: 'Text Extraction', detail: 'Page-by-page extraction preserving original page numbers for citations.' },
  { number: '03', title: 'Clean & Chunk', detail: 'Hyphenation repair and overlapping 900-character paragraph chunks.' },
  { number: '04', title: 'Embeddings', detail: 'Dense semantic vectors generated per chunk using Gemini embeddings.' },
  { number: '05', title: 'Vector Store', detail: 'Persisted vector index supporting deletion, filtering, and re-indexing.' },
  { number: '06', title: 'Semantic Retrieval', detail: 'Cosine similarity search retrieves the top matching passages.' },
  { number: '07', title: 'Grounded Answer', detail: 'Strict context-only healthcare prompt prevents invented facts.' },
  { number: '08', title: 'Source Citations', detail: 'Inline markers link directly to document name, page, and excerpt.' },
];

export function PipelineView({
  stats,
  generationModel,
  embeddingModel,
}: PipelineViewProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [lastQuery, setLastQuery] = useState('');

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await semanticSearchApi(trimmed, { topK: 6 });
      setResults(res.results);
      setLastQuery(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto medibot-scroll px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* RAG Workflow Architecture */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0B1F3A]">
                Retrieval-Augmented Generation Workflow
              </h2>
              <p className="text-sm text-[#475569] mt-0.5">
                Every MediBot answer follows this verified pipeline from document ingestion to
                page-cited generation.
              </p>
            </div>
            <div className="text-xs font-mono text-[#64748B]">
              {embeddingModel}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {generationModel}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            {PIPELINE_STEPS.map((step, idx) => (
              <div
                key={step.number}
                className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#1E4D8C] tabular-nums">
                    {step.number}
                  </span>
                  {idx < PIPELINE_STEPS.length - 1 && (
                    <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8]" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#0B1F3A]">
                    {step.title}
                  </h3>
                  <p className="text-xs text-[#475569] leading-relaxed mt-1">{step.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Live Semantic Retrieval Tester */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0B1F3A]">
              Semantic Retrieval Explorer
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Test raw cosine similarity search directly against your {stats.totalChunks} indexed
              chunks without calling the answer generator.
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by meaning, e.g., daily water intake guidance or symptoms..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 bg-[#F8FAFC] text-[15px] text-[#0B1F3A] placeholder:text-[#64748B] focus:bg-white focus:border-[#1E4D8C] focus:outline-none transition-colors"
                disabled={loading}
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim() || stats.totalChunks === 0}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Search chunks</span>
            </button>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-[#991B1B]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {results && (
            <div className="space-y-3 pt-2">
              <div className="text-xs text-[#64748B] tabular-nums">
                Showing top {results.length} matches for &ldquo;{lastQuery}&rdquo;
              </div>

              {results.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-4 py-8 text-center text-sm text-[#64748B]">
                  No indexed chunks matched your query. Upload a PDF document first to run retrieval.
                </div>
              ) : (
                <div className="space-y-3">
                  {results.map((hit) => {
                    const pct = Math.max(0, Math.min(100, Math.round(hit.score * 100)));
                    return (
                      <div
                        key={hit.chunkId}
                        className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 text-sm">
                            <span className="font-mono text-xs font-semibold text-[#1E4D8C] tabular-nums">
                              #{hit.rank}
                            </span>
                            <FileText className="w-4 h-4 text-[#64748B] shrink-0" />
                            <span className="font-medium text-[#0B1F3A] truncate max-w-[300px]">
                              {hit.documentName}
                            </span>
                            <span className="text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                              · Page {hit.pageNumber} · Chunk {hit.chunkIndex + 1}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="w-20 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full bg-[#1E4D8C]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono text-xs font-medium text-[#0B1F3A] tabular-nums w-12 text-right">
                              {hit.score.toFixed(3)}
                            </span>
                          </div>
                        </div>
                        <p className="text-[13px] leading-relaxed text-[#334155] bg-white rounded-md border border-slate-200/80 p-3 whitespace-pre-line">
                          {hit.text}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
