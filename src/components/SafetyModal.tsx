import { AlertTriangle, PhoneCall, ShieldCheck, X } from 'lucide-react';

interface SafetyModalProps {
  open: boolean;
  onClose: () => void;
}

export function SafetyModal({ open, onClose }: SafetyModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1F3A]/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-modal-title"
    >
      <div className="w-full max-w-xl bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#1E4D8C]" />
            <h2 id="safety-modal-title" className="font-display text-lg font-semibold text-[#0B1F3A]">
              Healthcare Safety &amp; Limitations
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety notice"
            className="p-1.5 rounded-lg text-slate-500 hover:text-[#0B1F3A] hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5 text-sm text-[#334155] leading-relaxed max-h-[75vh] overflow-y-auto medibot-scroll">
          <p>
            <strong className="text-[#0B1F3A]">MediBot is for healthcare education only.</strong>{' '}
            Every response is generated strictly from the PDF documents uploaded into this workspace
            using Retrieval-Augmented Generation (RAG).
          </p>

          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[#0B1F3A]">
              <PhoneCall className="w-4 h-4 text-[#1E4D8C]" />
              <span>Medical Emergencies</span>
            </div>
            <p className="text-[13px] leading-relaxed">
              If you or someone nearby experiences chest pain, difficulty breathing, sudden weakness
              or slurred speech, severe bleeding, overdose, severe allergic reaction, or thoughts of
              self-harm, contact local emergency services immediately: <strong>911</strong> (US &amp; Canada),{' '}
              <strong>999</strong> (UK), or <strong>112</strong> (EU &amp; India).
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[#0B1F3A]">
              <AlertTriangle className="w-4 h-4 text-[#B45309]" />
              <span>What MediBot Will Not Do</span>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-[13px]">
              <li>It will not diagnose diseases or medical conditions.</li>
              <li>It will not prescribe medicines or recommend personal dosages.</li>
              <li>It will not create individualized treatment plans.</li>
              <li>It will not invent medical facts that are absent from your uploaded PDFs.</li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-[#0B1F3A]">Source Verification &amp; Privacy</div>
            <p className="text-[13px]">
              Always inspect the cited PDF name and page number attached to each answer, and consult
              a licensed physician, pharmacist, or qualified healthcare provider for personal medical
              decisions. Do not upload PDFs containing confidential patient records or personal
              protected health information.
            </p>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-sm font-medium hover:bg-[#12335C] transition-colors whitespace-nowrap"
          >
            Understood
          </button>
        </div>
      </div>
    </div>
  );
}
