import {
  BookOpen,
  FileText,
  Layers,
  MessageSquareText,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { KnowledgeBaseStats, NavView } from '../types';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  stats: KnowledgeBaseStats;
  onOpenSafety: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  description: string;
  icon: typeof MessageSquareText;
}> = [
  {
    id: 'chat',
    label: 'Chat Assistant',
    description: 'Grounded Q&A with citations',
    icon: MessageSquareText,
  },
  {
    id: 'documents',
    label: 'Documents',
    description: 'Upload & manage PDFs',
    icon: FileText,
  },
  {
    id: 'glossary',
    label: 'Medical Glossary',
    description: 'Plain-English term lookup',
    icon: BookOpen,
  },
  {
    id: 'pipeline',
    label: 'Retrieval Explorer',
    description: 'Inspect workflow & chunks',
    icon: Layers,
  },
];

function MediBotMark() {
  return (
    <div className="w-9 h-9 rounded-lg bg-[#1E4D8C] flex items-center justify-center shrink-0 border border-white/15">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M10 4.5C10 3.67157 10.6716 3 11.5 3H12.5C13.3284 3 14 3.67157 14 4.5V10H19.5C20.3284 10 21 10.6716 21 11.5V12.5C21 13.3284 20.3284 14 19.5 14H14V19.5C14 20.3284 13.3284 21 12.5 21H11.5C10.6716 21 10 20.3284 10 19.5V14H4.5C3.67157 14 3 13.3284 3 12.5V11.5C3 10.6716 3.67157 10 4.5 10H10V4.5Z"
          fill="white"
        />
      </svg>
    </div>
  );
}

export function Sidebar({
  activeView,
  onSelectView,
  stats,
  onOpenSafety,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const sidebarBody = (
    <aside className="flex flex-col h-full w-[264px] bg-[#0B1F3A] text-white shrink-0 select-none">
      {/* Brand Area */}
      <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <MediBotMark />
          <div className="min-w-0">
            <div className="font-display text-lg font-bold tracking-tight text-white leading-tight truncate">
              MediBot
            </div>
            <div className="text-[12px] text-[#B8CCE4] leading-tight truncate">
              Healthcare Information
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-md text-[#B8CCE4] hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto medibot-scroll-dark" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-left transition-colors ${
                active
                  ? 'bg-[#1E4D8C] text-white'
                  : 'text-[#C8D7EA] hover:bg-white/8 hover:text-white'
              }`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium whitespace-nowrap truncate leading-snug">
                  {item.label}
                </div>
                <div
                  className={`text-[12px] truncate leading-snug ${
                    active ? 'text-[#DCE9F9]' : 'text-[#8FA8C8]'
                  }`}
                >
                  {item.description}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Knowledge Base Summary */}
      <div className="px-5 py-4 border-t border-white/10 space-y-3">
        <div className="text-[12px] font-medium text-[#9BB3D0]">
          Knowledge Base
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <div className="font-mono text-lg font-semibold text-white tabular-nums leading-tight">
              {stats.documentCount}
            </div>
            <div className="text-[11px] text-[#9BB3D0]">PDFs</div>
          </div>
          <div>
            <div className="font-mono text-lg font-semibold text-white tabular-nums leading-tight">
              {stats.totalPages}
            </div>
            <div className="text-[11px] text-[#9BB3D0]">Pages</div>
          </div>
          <div>
            <div className="font-mono text-lg font-semibold text-white tabular-nums leading-tight">
              {stats.totalChunks}
            </div>
            <div className="text-[11px] text-[#9BB3D0]">Chunks</div>
          </div>
        </div>
      </div>

      {/* Safety Notice Link */}
      <div className="px-4 py-4 border-t border-white/10">
        <button
          type="button"
          onClick={() => {
            onOpenSafety();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium text-[#C8D7EA] hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap"
        >
          <ShieldCheck className="w-4 h-4 shrink-0 text-[#7FB3EE]" />
          <span>Safety &amp; Disclaimer</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block h-full shrink-0">{sidebarBody}</div>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#0B1F3A]/50 backdrop-blur-[1px]"
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}
