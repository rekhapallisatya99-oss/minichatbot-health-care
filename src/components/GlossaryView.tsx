import { useState, type FormEvent } from 'react';
import { AlertCircle, BookOpen, FileUp, Loader2, Search } from 'lucide-react';
import { explainTermApi } from '../api';
import type { DocumentRecord, GlossaryResult } from '../types';
import { CitationCards } from './CitationCards';
import { MarkdownContent } from './MarkdownContent';

interface GlossaryViewProps {
  documents: DocumentRecord[];
  onNavigateToDocuments: () => void;
}

const EXAMPLE_TERMS = [
  'Hypertension',
  'Vaccination',
  'Antibiotic resistance',
  'Insulin',
  'Inflammation',
  'Hydration',
];

export function GlossaryView({ documents, onNavigateToDocuments }: GlossaryViewProps) {
  const [term, setTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ term: string; data: GlossaryResult } | null>(null);

  const handleLookup = async (override?: string) => {
    const target = (override ?? term).trim();
    if (!target || loading) return;
    setTerm(target);
    setLoading(true);
    setError(null);

    try {
      const data = await explainTermApi(target);
      setResult({ term: target, data });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to look up this medical term.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleLookup();
  };

  return (
    <div className="h-full overflow-y-auto medibot-scroll px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#EEF4FB] text-[#1E4D8C] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0B1F3A]">
                Medical Terminology Explainer
              </h2>
              <p className="text-sm text-[#475569] mt-0.5 leading-relaxed">
                Enter any medical term to translate it into plain English using only passages
                retrieved from your uploaded PDF documents.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="e.g., Hypertension, Antigen, Spirometry..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 bg-[#F8FAFC] text-[15px] text-[#0B1F3A] placeholder:text-[#64748B] focus:bg-white focus:border-[#1E4D8C] focus:outline-none transition-colors"
                disabled={loading}
              />
            </div>
            <button
              type="submit"
              disabled={loading || !term.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Explain term</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-[#64748B]">Try:</span>
            {EXAMPLE_TERMS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => void handleLookup(item)}
                disabled={loading}
                className="px-2.5 py-1 rounded-md border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-[#334155] hover:border-[#1E4D8C] hover:text-[#0B1F3A] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {documents.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-[#0B1F3A]">
                No PDF documents uploaded yet
              </div>
              <p className="text-xs text-[#64748B]">
                Upload a healthcare PDF so explanations are grounded directly in your reference text.
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateToDocuments}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-medium hover:bg-[#12335C] whitespace-nowrap shrink-0"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Upload PDFs</span>
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <article className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h3 className="font-display text-lg font-semibold text-[#0B1F3A]">
                {result.term}
              </h3>
              <span className="text-xs text-[#64748B]">
                {result.data.found ? 'Found in uploaded PDFs' : 'Not covered in uploaded PDFs'}
              </span>
            </div>
            <MarkdownContent content={result.data.explanation} />
            {result.data.sources.length > 0 && (
              <CitationCards sources={result.data.sources} defaultExpanded />
            )}
          </article>
        )}
      </div>
    </div>
  );
}
