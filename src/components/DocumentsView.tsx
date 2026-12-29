import { useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteDocument,
  fetchDocumentChunks,
  reindexDocument,
  summarizeDocumentApi,
  uploadPdfs,
} from '../api';
import type {
  DocumentChunkSummary,
  DocumentRecord,
  KnowledgeBaseStats,
} from '../types';
import { MarkdownContent } from './MarkdownContent';

interface DocumentsViewProps {
  documents: DocumentRecord[];
  stats: KnowledgeBaseStats;
  onDocumentsUpdated: (docs: DocumentRecord[], stats: KnowledgeBaseStats) => void;
  onAskAboutDocuments: () => void;
}

const TRUSTED_PORTALS = [
  {
    name: 'World Health Organization (WHO)',
    description: 'Fact sheets, global public health guidelines, and downloadable educational briefs.',
    url: 'https://www.who.int/publications',
  },
  {
    name: 'Centers for Disease Control (CDC)',
    description: 'Disease prevention handbooks, immunization guides, and public health fact sheets.',
    url: 'https://www.cdc.gov/publications/index.html',
  },
  {
    name: 'NIH MedlinePlus',
    description: 'Easy-to-read patient education guides reviewed by medical specialists.',
    url: 'https://medlineplus.gov/',
  },
  {
    name: 'WHO Health Topics',
    description: 'Evidence-based educational pages covering conditions, vaccines, and wellness.',
    url: 'https://www.who.int/health-topics',
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsView({
  documents,
  stats,
  onDocumentsUpdated,
  onAskAboutDocuments,
}: DocumentsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    fileName: string;
    percent: number;
    phase: 'uploading' | 'processing';
  } | null>(null);
  const [uploadNotice, setUploadNotice] = useState<{
    ingested: string[];
    duplicates: string[];
    errors: Array<{ fileName: string; reason: string }>;
  } | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'summarize' | 'reindex' | 'delete' | null>(null);

  const [summaryModalDoc, setSummaryModalDoc] = useState<DocumentRecord | null>(null);
  const [chunkModalData, setChunkModalData] = useState<{
    doc: DocumentRecord;
    chunks: DocumentChunkSummary[];
  } | null>(null);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<DocumentRecord | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setUploading(true);
    setUploadProgress(null);
    setUploadNotice(null);
    setGlobalError(null);

    try {
      const result = await uploadPdfs(files, (info) => setUploadProgress(info));
      onDocumentsUpdated(result.documents, result.stats);
      setUploadNotice({
        ingested: result.ingested.map((d) => `${d.name} (${d.pageCount} pages, ${d.chunkCount} chunks)`),
        duplicates: result.duplicates.map((d) => `${d.fileName} (already indexed as "${d.existingName}")`),
        errors: result.errors,
      });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'PDF upload failed.');
    } finally {
      setUploading(false);
      setUploadProgress(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const handleSummarize = async (doc: DocumentRecord) => {
    if (doc.summary) {
      setSummaryModalDoc(doc);
      return;
    }
    setBusyDocId(doc.id);
    setBusyAction('summarize');
    setGlobalError(null);
    try {
      const result = await summarizeDocumentApi(doc.id);
      const updatedDocs = result.documents;
      onDocumentsUpdated(updatedDocs, stats);
      const fresh = updatedDocs.find((d) => d.id === doc.id) ?? { ...doc, summary: result.summary };
      setSummaryModalDoc(fresh);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not summarize this document.');
    } finally {
      setBusyDocId(null);
      setBusyAction(null);
    }
  };

  const handleRegenerateSummary = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    setBusyAction('summarize');
    setGlobalError(null);
    try {
      const result = await summarizeDocumentApi(doc.id);
      onDocumentsUpdated(result.documents, stats);
      const fresh = result.documents.find((d) => d.id === doc.id) ?? { ...doc, summary: result.summary };
      setSummaryModalDoc(fresh);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not regenerate summary.');
    } finally {
      setBusyDocId(null);
      setBusyAction(null);
    }
  };

  const handleReindex = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    setBusyAction('reindex');
    setGlobalError(null);
    try {
      const result = await reindexDocument(doc.id);
      onDocumentsUpdated(result.documents, result.stats);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Re-indexing failed.');
    } finally {
      setBusyDocId(null);
      setBusyAction(null);
    }
  };

  const handleInspectChunks = async (doc: DocumentRecord) => {
    setLoadingChunks(true);
    setGlobalError(null);
    try {
      const result = await fetchDocumentChunks(doc.id);
      setChunkModalData({ doc: result.document, chunks: result.chunks });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not load document chunks.');
    } finally {
      setLoadingChunks(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteDoc) return;
    setBusyDocId(pendingDeleteDoc.id);
    setBusyAction('delete');
    setGlobalError(null);
    try {
      const result = await deleteDocument(pendingDeleteDoc.id);
      onDocumentsUpdated(result.documents, result.stats);
      setPendingDeleteDoc(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not remove document.');
    } finally {
      setBusyDocId(null);
      setBusyAction(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto medibot-scroll px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Compact summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-[#64748B]">Documents indexed</div>
            <div className="font-mono text-2xl font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
              {stats.documentCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-[#64748B]">Pages extracted</div>
            <div className="font-mono text-2xl font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
              {stats.totalPages}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-[#64748B]">Vector chunks</div>
            <div className="font-mono text-2xl font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
              {stats.totalChunks}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-[#64748B]">Text indexed</div>
            <div className="font-mono text-2xl font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
              {stats.totalChars > 0 ? `${Math.max(1, Math.round(stats.totalChars / 1000))}k` : '0'}
              <span className="text-xs font-sans font-normal text-[#64748B] ml-1">chars</span>
            </div>
          </div>
        </div>

        {/* Drag-and-drop upload panel */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            dragging
              ? 'border-[#1E4D8C] bg-[#EEF4FB]'
              : 'border-slate-300 bg-white hover:border-[#1E4D8C]/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <div className="w-12 h-12 rounded-xl bg-[#EEF4FB] text-[#1E4D8C] mx-auto flex items-center justify-center mb-3">
            {uploading ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <FileUp className="w-6 h-6" />
            )}
          </div>
          <h2 className="font-display text-lg font-semibold text-[#0B1F3A]">
            {uploading
              ? uploadProgress?.phase === 'uploading'
                ? `Uploading ${uploadProgress.fileName} (${uploadProgress.percent}%)`
                : 'Extracting, chunking, and embedding PDFs...'
              : 'Upload healthcare PDF documents'}
          </h2>
          <p className="text-sm text-[#475569] mt-1.5 max-w-md mx-auto">
            Drag and drop one or more PDF files of any size. Large files upload in chunks
            automatically, and duplicate files are skipped.
          </p>
          {uploading && uploadProgress && (
            <div className="max-w-sm mx-auto mt-4 space-y-1.5">
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-[#1E4D8C] transition-[width] duration-200"
                  style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                />
              </div>
              <div className="text-xs text-[#64748B] tabular-nums">
                {uploadProgress.phase === 'uploading'
                  ? `${uploadProgress.percent}% uploaded`
                  : 'Indexing pages and generating embeddings...'}
              </div>
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <FileUp className="w-4 h-4" />
              <span>{uploading ? 'Processing...' : 'Select PDF files'}</span>
            </button>
            {documents.length > 0 && (
              <button
                type="button"
                onClick={onAskAboutDocuments}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-[#0B1F3A] hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <span>Ask questions in chat</span>
              </button>
            )}
          </div>
        </div>

        {/* Upload results feedback */}
        {uploadNotice && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 text-sm">
            {uploadNotice.ingested.length > 0 && (
              <div className="flex items-start gap-2.5 text-[#166534]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-medium">Indexed successfully: </span>
                  {uploadNotice.ingested.join(', ')}
                </div>
              </div>
            )}
            {uploadNotice.duplicates.length > 0 && (
              <div className="flex items-start gap-2.5 text-[#92400E]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-medium">Skipped duplicate: </span>
                  {uploadNotice.duplicates.join(', ')}
                </div>
              </div>
            )}
            {uploadNotice.errors.map((errItem) => (
              <div key={errItem.fileName} className="flex items-start gap-2.5 text-[#991B1B]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-medium">{errItem.fileName}: </span>
                  {errItem.reason}
                </div>
              </div>
            ))}
          </div>
        )}

        {globalError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{globalError}</span>
          </div>
        )}

        {/* Indexed documents table */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h3 className="font-display text-base font-semibold text-[#0B1F3A]">
              Indexed Knowledge Base
            </h3>
            <span className="text-xs text-[#64748B] tabular-nums">
              {documents.length} {documents.length === 1 ? 'file' : 'files'}
            </span>
          </div>

          {documents.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-[#0B1F3A]">No documents uploaded yet</p>
              <p className="text-sm text-[#64748B] max-w-md mx-auto">
                Upload a healthcare PDF above to extract its pages, generate semantic embeddings,
                and unlock cited Q&amp;A.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                    <th className="py-3 px-5">Document</th>
                    <th className="py-3 px-3 text-right">Pages</th>
                    <th className="py-3 px-3 text-right">Chunks</th>
                    <th className="py-3 px-3 text-right">Size</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {documents.map((doc) => {
                    const isBusy = busyDocId === doc.id;
                    return (
                      <tr key={doc.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3.5 px-5 min-w-[220px]">
                          <div className="flex items-start gap-2.5">
                            <FileText className="w-4 h-4 text-[#1E4D8C] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <div className="font-medium text-[#0B1F3A] truncate max-w-[300px]">
                                {doc.name}
                              </div>
                              <div className="text-xs text-[#64748B] tabular-nums mt-0.5">
                                Added {new Date(doc.uploadedAt).toLocaleDateString()}
                                {doc.summary && (
                                  <>
                                    <span aria-hidden="true" className="mx-1.5">·</span>
                                    <span>Summary saved</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-[13px] text-[#334155] tabular-nums">
                          {doc.pageCount}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-[13px] text-[#334155] tabular-nums">
                          {doc.chunkCount}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-[13px] text-[#334155] tabular-nums whitespace-nowrap">
                          {formatBytes(doc.fileSize)}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSummarize(doc)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-[#0B1F3A] hover:bg-[#EEF4FB] hover:border-[#1E4D8C]/40 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              {isBusy && busyAction === 'summarize' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5 text-[#1E4D8C]" />
                              )}
                              <span>Summarize</span>
                            </button>
                            <button
                              type="button"
                              disabled={loadingChunks || isBusy}
                              onClick={() => void handleInspectChunks(doc)}
                              aria-label={`Inspect chunks for ${doc.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-[#334155] hover:bg-slate-100 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Chunks</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReindex(doc)}
                              aria-label={`Re-index ${doc.name}`}
                              className="p-1.5 rounded-md border border-slate-200 bg-white text-[#475569] hover:text-[#0B1F3A] hover:bg-slate-100 transition-colors disabled:opacity-50"
                              title="Re-index PDF"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  isBusy && busyAction === 'reindex' ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setPendingDeleteDoc(doc)}
                              aria-label={`Remove ${doc.name}`}
                              className="p-1.5 rounded-md border border-slate-200 bg-white text-[#64748B] hover:text-[#B91C1C] hover:border-red-200 hover:bg-red-50 transition-colors disabled:opacity-50"
                              title="Remove PDF"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Honest external reference directory */}
        <section className="space-y-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#0B1F3A]">
              Trusted Public Health Reference Portals
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Official external sites where you can download legally accessible educational PDFs to
              upload into MediBot.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {TRUSTED_PORTALS.map((portal) => (
              <a
                key={portal.url}
                href={portal.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-slate-200 bg-white p-4 hover:border-[#1E4D8C] transition-colors group flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-sm font-medium text-[#0B1F3A] group-hover:text-[#1E4D8C]">
                    {portal.name}
                  </div>
                  <p className="text-xs text-[#64748B] leading-relaxed">{portal.description}</p>
                </div>
                <ExternalLink className="w-4 h-4 text-[#94A3B8] group-hover:text-[#1E4D8C] shrink-0 mt-0.5" />
              </a>
            ))}
          </div>
        </section>
      </div>

      {/* Document Summary Modal */}
      {summaryModalDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1F3A]/55"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-semibold text-[#0B1F3A] truncate">
                  {summaryModalDoc.name}
                </h3>
                <div className="text-xs text-[#64748B] tabular-nums">
                  {summaryModalDoc.pageCount} pages
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  Grounded document summary
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSummaryModalDoc(null)}
                aria-label="Close summary"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-6 py-5 overflow-y-auto medibot-scroll flex-1">
              <MarkdownContent content={summaryModalDoc.summary || 'No summary generated yet.'} />
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={busyDocId === summaryModalDoc.id}
                onClick={() => void handleRegenerateSummary(summaryModalDoc)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#334155] hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    busyDocId === summaryModalDoc.id && busyAction === 'summarize'
                      ? 'animate-spin'
                      : ''
                  }`}
                />
                <span>Regenerate</span>
              </button>
              <button
                type="button"
                onClick={() => setSummaryModalDoc(null)}
                className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chunk Inspector Modal */}
      {chunkModalData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1F3A]/55"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-semibold text-[#0B1F3A] truncate">
                  Indexed Chunks — {chunkModalData.doc.name}
                </h3>
                <div className="text-xs text-[#64748B] tabular-nums">
                  {chunkModalData.chunks.length} chunks
                  {chunkModalData.chunks[0] && (
                    <>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      {chunkModalData.chunks[0].embeddingDims}-dim embeddings
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChunkModalData(null)}
                aria-label="Close chunk inspector"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-6 py-4 overflow-y-auto medibot-scroll flex-1 space-y-3 bg-[#F4F7FA]">
              {chunkModalData.chunks.map((chunk) => (
                <div
                  key={chunk.id}
                  className="rounded-lg border border-slate-200 bg-white p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs text-[#64748B] tabular-nums">
                    <span className="font-mono font-medium text-[#1E4D8C]">
                      Chunk #{chunk.chunkIndex + 1} · Page {chunk.pageNumber}
                    </span>
                    <span>{chunk.charCount} characters</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[#334155] whitespace-pre-line">
                    {chunk.text}
                  </p>
                </div>
              ))}
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={() => setChunkModalData(null)}
                className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {pendingDeleteDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1F3A]/55"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-[#0B1F3A]">
              Remove PDF document?
            </h3>
            <p className="text-sm text-[#475569]">
              This will permanently remove <strong className="text-[#0B1F3A]">{pendingDeleteDoc.name}</strong>{' '}
              and all {pendingDeleteDoc.chunkCount} indexed vector chunks from MediBot.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingDeleteDoc(null)}
                disabled={busyAction === 'delete'}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-[#334155] hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={busyAction === 'delete'}
                className="px-4 py-2 rounded-lg bg-[#B91C1C] text-white text-sm font-medium hover:bg-[#991B1B] disabled:opacity-60"
              >
                {busyAction === 'delete' ? 'Removing...' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
