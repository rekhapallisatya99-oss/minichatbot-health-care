import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  FileUp,
  Filter,
  Loader2,
  PhoneCall,
  Trash2,
} from 'lucide-react';
import { clearChatHistoryApi, sendChatQuestion } from '../api';
import type { ChatMessageRecord, DocumentRecord } from '../types';
import { CitationCards } from './CitationCards';
import { MarkdownContent } from './MarkdownContent';

interface ChatViewProps {
  messages: ChatMessageRecord[];
  onMessagesChange: (messages: ChatMessageRecord[]) => void;
  documents: DocumentRecord[];
  onNavigateToDocuments: () => void;
}

const WELCOME_IMAGE = '/src/assets/images/medibot_welcome_clinical_1798532460221.jpg';

const SUGGESTED_QUESTIONS_WITH_DOCS = [
  'What are the main topics covered in the uploaded healthcare documents?',
  'What prevention or self-care practices are mentioned?',
  'What warning signs or symptoms are described for when to seek medical care?',
  'Summarize the key recommendations in plain English.',
];

const SUGGESTED_QUESTIONS_EMPTY = [
  'What topics can I ask once I upload a WHO or CDC PDF?',
  'How do you verify that answers stay grounded in my documents?',
];

export function ChatView({
  messages,
  onMessagesChange,
  documents,
  onNavigateToDocuments,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Prune removed document IDs from active filter
  useEffect(() => {
    const valid = new Set(documents.map((d) => d.id));
    setSelectedDocIds((prev) => prev.filter((id) => valid.has(id)));
  }, [documents]);

  const toggleDocFilter = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleSend = async (overrideText?: string) => {
    const question = (overrideText ?? input).trim();
    if (!question || sending) return;

    setError(null);
    setSending(true);
    setInput('');

    // Optimistic user bubble
    const tempUserId = `temp-${Date.now()}`;
    const optimisticUser: ChatMessageRecord = {
      id: tempUserId,
      role: 'user',
      content: question,
      createdAt: new Date().toISOString(),
    };
    const previousMessages = messages;
    onMessagesChange([...previousMessages, optimisticUser]);

    try {
      const result = await sendChatQuestion(
        question,
        selectedDocIds.length > 0 ? selectedDocIds : undefined
      );
      onMessagesChange([...previousMessages, result.userMessage, result.assistantMessage]);
    } catch (err) {
      onMessagesChange(previousMessages);
      setInput(question);
      setError(err instanceof Error ? err.message : 'Unable to process your question.');
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleClearChat = async () => {
    setClearing(true);
    setError(null);
    try {
      await clearChatHistoryApi();
      onMessagesChange([]);
      setConfirmClear(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear chat history.');
    } finally {
      setClearing(false);
    }
  };

  const suggestions =
    documents.length > 0 ? SUGGESTED_QUESTIONS_WITH_DOCS : SUGGESTED_QUESTIONS_EMPTY;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Subtle utility strip: safety note + document scope + clear */}
      <div className="px-4 sm:px-6 lg:px-8 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <p className="text-[12.5px] text-[#475569] leading-snug">
          Educational information grounded strictly in your uploaded PDFs. For emergencies, call{' '}
          <span className="font-semibold text-[#0B1F3A]">911 / 999 / 112</span>.
        </p>
        <div className="flex items-center gap-2 shrink-0">
          {documents.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFilterBar((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                selectedDocIds.length > 0 || showFilterBar
                  ? 'border-[#1E4D8C] bg-[#EEF4FB] text-[#0B1F3A]'
                  : 'border-slate-200 bg-white text-[#334155] hover:bg-slate-50'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>
                {selectedDocIds.length > 0
                  ? `${selectedDocIds.length} of ${documents.length} PDFs`
                  : 'All documents'}
              </span>
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-[#475569] hover:text-[#B91C1C] hover:border-red-200 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Expandable document scope filter bar */}
      {showFilterBar && documents.length > 0 && (
        <div className="px-4 sm:px-6 lg:px-8 py-3 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSelectedDocIds([])}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              selectedDocIds.length === 0
                ? 'bg-[#0B1F3A] text-white'
                : 'bg-white border border-slate-200 text-[#334155] hover:bg-slate-100'
            }`}
          >
            All PDFs ({documents.length})
          </button>
          {documents.map((doc) => {
            const active = selectedDocIds.includes(doc.id);
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => toggleDocFilter(doc.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap max-w-[220px] truncate ${
                  active
                    ? 'bg-[#1E4D8C] text-white'
                    : 'bg-white border border-slate-200 text-[#334155] hover:bg-slate-100'
                }`}
              >
                {doc.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Main conversation scroll region */}
      <div className="flex-1 overflow-y-auto medibot-scroll px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {messages.length === 0 && !sending ? (
            <div className="space-y-6">
              {/* Calm clinical hero card */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
                <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-4">
                  <div className="text-xs font-medium text-[#1E4D8C]">
                    Evidence-Grounded Healthcare Assistant
                  </div>
                  <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0B1F3A] leading-tight">
                    Ask questions verified directly against your medical PDFs.
                  </h2>
                  <p className="text-[15px] text-[#475569] leading-relaxed">
                    Upload trusted guidelines from WHO, NIH, or CDC. MediBot retrieves the most
                    relevant passages, answers strictly from those pages, and shows exact source
                    citations with every response.
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={onNavigateToDocuments}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C] transition-colors whitespace-nowrap"
                    >
                      <FileUp className="w-4 h-4" />
                      <span>{documents.length > 0 ? 'Manage PDFs' : 'Upload Healthcare PDFs'}</span>
                    </button>
                    {documents.length > 0 && (
                      <span className="text-xs text-[#64748B] tabular-nums">
                        {documents.length} {documents.length === 1 ? 'document' : 'documents'} ready
                      </span>
                    )}
                  </div>
                </div>
                <div className="md:col-span-5 relative min-h-[190px] bg-gradient-to-br from-[#0B1F3A] via-[#12335C] to-[#1E4D8C]">
                  {!heroImgFailed ? (
                    <img
                      src={WELCOME_IMAGE}
                      alt="Modern sunlit medical research library with white marble and navy glass accents"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover md:absolute md:inset-0"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-6 text-white/80 text-sm text-center">
                      Clinical Reference Library
                    </div>
                  )}
                  <div
                    className="hidden md:block absolute inset-0 bg-gradient-to-r from-white/15 to-transparent pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </div>

              {/* Suggested questions */}
              <div className="space-y-2.5">
                <div className="text-xs font-medium text-[#64748B]">
                  Suggested questions
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {suggestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void handleSend(q)}
                      className="px-4 py-3 rounded-lg border border-slate-200 bg-white text-left text-[13.5px] text-[#1E293B] hover:border-[#1E4D8C] hover:bg-[#F8FBFF] transition-colors leading-snug"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {isUser ? (
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm bg-[#0B1F3A] text-white px-4 py-3 text-[15px] leading-relaxed">
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      <div className="mt-1.5 text-[11px] text-[#B8CCE4] tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  ) : (
                    <article className="w-full max-w-[94%] sm:max-w-[90%] rounded-xl rounded-tl-sm border border-slate-200 bg-white px-5 py-4">
                      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-100">
                        <div className="flex items-center gap-2 text-xs text-[#475569]">
                          <span className="font-display font-semibold text-[#0B1F3A] text-[13px]">
                            MediBot
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {msg.grounded
                              ? 'Grounded in uploaded PDFs'
                              : 'Insufficient document context'}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#64748B] tabular-nums shrink-0">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {msg.emergency && (
                        <div className="mb-3.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-start gap-2.5 text-[13px] text-[#7F1D1D]">
                          <PhoneCall className="w-4 h-4 shrink-0 mt-0.5 text-[#B91C1C]" />
                          <div>
                            <strong>Possible emergency symptoms mentioned.</strong> If this is
                            urgent, call local emergency services immediately (911 US/Canada, 999 UK,
                            or 112 EU/India).
                          </div>
                        </div>
                      )}

                      <MarkdownContent content={msg.content} />

                      {msg.sources && msg.sources.length > 0 && (
                        <CitationCards sources={msg.sources} />
                      )}
                    </article>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-xl rounded-tl-sm border border-slate-200 bg-white px-5 py-4 flex items-center gap-3 text-sm text-[#475569]">
                <Loader2 className="w-4 h-4 animate-spin text-[#1E4D8C] shrink-0" />
                <span>Searching uploaded documents and drafting a cited answer...</span>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-[#991B1B]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="px-4 sm:px-6 lg:px-8 py-4 bg-white border-t border-slate-200 shrink-0">
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex items-end gap-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] p-2 focus-within:border-[#1E4D8C] focus-within:bg-white transition-colors">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                documents.length > 0
                  ? 'Ask a question about your uploaded healthcare PDFs...'
                  : 'Ask a question (upload PDFs in Documents for cited answers)...'
              }
              aria-label="Ask MediBot a healthcare question"
              className="flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none max-h-36 overflow-y-auto medibot-scroll"
              style={{ minHeight: '40px' }}
              disabled={sending}
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="w-10 h-10 rounded-lg bg-[#0B1F3A] text-white flex items-center justify-center shrink-0 hover:bg-[#1E4D8C] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowUp className="w-4 h-4" />
              )}
            </button>
          </div>
          <div className="flex items-center justify-between text-[11.5px] text-[#64748B] px-1">
            <span>Press Enter to send · Shift+Enter for new line</span>
            <span>Not a substitute for professional medical advice</span>
          </div>
        </div>
      </div>

      {/* Clear chat confirmation modal */}
      {confirmClear && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1F3A]/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-[#0B1F3A]">
              Clear conversation history?
            </h3>
            <p className="text-sm text-[#475569]">
              This removes all saved chat messages. Your uploaded PDF documents and embeddings will
              stay intact.
            </p>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                disabled={clearing}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-[#334155] hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleClearChat()}
                disabled={clearing}
                className="px-4 py-2 rounded-lg bg-[#B91C1C] text-white text-sm font-medium hover:bg-[#991B1B] disabled:opacity-60 transition-colors"
              >
                {clearing ? 'Clearing...' : 'Clear chat'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
