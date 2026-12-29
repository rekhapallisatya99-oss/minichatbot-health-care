import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, FileUp, Menu, RefreshCw, ShieldCheck } from 'lucide-react';
import { fetchChatHistory, fetchDocuments, fetchHealth } from './api';
import { ChatView } from './components/ChatView';
import { DocumentsView } from './components/DocumentsView';
import { GlossaryView } from './components/GlossaryView';
import { PipelineView } from './components/PipelineView';
import { SafetyModal } from './components/SafetyModal';
import { Sidebar } from './components/Sidebar';
import type {
  ChatMessageRecord,
  DocumentRecord,
  KnowledgeBaseStats,
  NavView,
} from './types';

const VIEW_META: Record<NavView, { title: string; subtitle: string }> = {
  chat: {
    title: 'Chat Assistant',
    subtitle: 'Evidence-grounded Q&A',
  },
  documents: {
    title: 'Documents',
    subtitle: 'PDF knowledge base',
  },
  glossary: {
    title: 'Medical Glossary',
    subtitle: 'Plain-English term lookup',
  },
  pipeline: {
    title: 'Retrieval Explorer',
    subtitle: 'RAG pipeline & semantic search',
  },
};

const EMPTY_STATS: KnowledgeBaseStats = {
  documentCount: 0,
  totalPages: 0,
  totalChunks: 0,
  totalChars: 0,
};

export default function App() {
  const [activeView, setActiveView] = useState<NavView>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [stats, setStats] = useState<KnowledgeBaseStats>(EMPTY_STATS);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [models, setModels] = useState({
    generation: 'gemini-helium',
    embedding: 'gemini-embedding-2',
  });
  const [bootLoading, setBootLoading] = useState(true);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const loadWorkspace = useCallback(async (isManualRetry = false) => {
    if (isManualRetry) {
      setRetrying(true);
    }
    try {
      const [health, docsRes, historyRes] = await Promise.all([
        fetchHealth(),
        fetchDocuments(),
        fetchChatHistory(),
      ]);
      setModels(health.models);
      setDocuments(docsRes.documents);
      setStats(docsRes.stats);
      setMessages(historyRes.messages);
      setApiNotice(null);
      return true;
    } catch (err) {
      setApiNotice(
        err instanceof Error ? err.message : 'Unable to reach the MediBot backend API.'
      );
      return false;
    } finally {
      setBootLoading(false);
      if (isManualRetry) {
        setRetrying(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initialConnect(attempt = 1) {
      const ok = await loadWorkspace(false);
      if (!ok && !cancelled && attempt < 2) {
        setTimeout(() => {
          if (!cancelled) {
            void initialConnect(attempt + 1);
          }
        }, 700);
      }
    }
    void initialConnect();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspace]);

  const handleDocumentsUpdated = (docs: DocumentRecord[], nextStats: KnowledgeBaseStats) => {
    setDocuments(docs);
    setStats(nextStats);
    setApiNotice(null);
  };

  const currentMeta = VIEW_META[activeView];

  return (
    <div className="h-dvh w-screen overflow-hidden flex bg-[#F4F7FA] text-[#0B1F3A]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        stats={stats}
        onOpenSafety={() => setSafetyOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Clean 1-row Top Header */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#334155] hover:bg-slate-100 transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h1 className="font-display text-lg font-semibold text-[#0B1F3A] whitespace-nowrap truncate">
                {currentMeta.title}
              </h1>
              <span className="hidden sm:inline text-sm text-[#64748B] whitespace-nowrap truncate">
                / {currentMeta.subtitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSafetyOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#334155] hover:text-[#0B1F3A] hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-[#1E4D8C]" />
              <span>Educational use</span>
            </button>
            {activeView !== 'documents' && (
              <button
                type="button"
                onClick={() => setActiveView('documents')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-medium hover:bg-[#12335C] transition-colors whitespace-nowrap shrink-0"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>Upload PDF</span>
              </button>
            )}
          </div>
        </header>

        {/* Non-blocking API notice banner if backend API is unavailable */}
        {apiNotice && (
          <div
            role="alert"
            className="px-4 sm:px-6 lg:px-8 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] flex flex-wrap items-center justify-between gap-3 shrink-0"
          >
            <div className="flex items-start gap-2.5 text-[13px] text-[#78350F] min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
              <span className="leading-snug">{apiNotice}</span>
            </div>
            <button
              type="button"
              disabled={retrying}
              onClick={() => void loadWorkspace(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#F59E0B]/40 bg-white text-xs font-medium text-[#78350F] hover:bg-[#FEF3C7] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
              <span>{retrying ? 'Checking...' : 'Retry connection'}</span>
            </button>
          </div>
        )}

        {/* Main Workspace Body */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {bootLoading ? (
            <div className="h-full flex items-center justify-center text-sm text-[#64748B]">
              Loading MediBot workspace...
            </div>
          ) : activeView === 'chat' ? (
            <ChatView
              messages={messages}
              onMessagesChange={setMessages}
              documents={documents}
              onNavigateToDocuments={() => setActiveView('documents')}
            />
          ) : activeView === 'documents' ? (
            <DocumentsView
              documents={documents}
              stats={stats}
              onDocumentsUpdated={handleDocumentsUpdated}
              onAskAboutDocuments={() => setActiveView('chat')}
            />
          ) : activeView === 'glossary' ? (
            <GlossaryView
              documents={documents}
              onNavigateToDocuments={() => setActiveView('documents')}
            />
          ) : (
            <PipelineView
              stats={stats}
              generationModel={models.generation}
              embeddingModel={models.embedding}
            />
          )}
        </main>
      </div>

      <SafetyModal open={safetyOpen} onClose={() => setSafetyOpen(false)} />
    </div>
  );
}
