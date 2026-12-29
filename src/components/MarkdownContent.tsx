import ReactMarkdown from 'react-markdown';

interface MarkdownContentProps {
  content: string;
  className?: string;
}

export function MarkdownContent({ content, className = '' }: MarkdownContentProps) {
  return (
    <div className={`space-y-3 text-[15px] leading-relaxed text-[#0B1F3A] ${className}`}>
      <ReactMarkdown
        components={{
          h1: ({ children }) => (
            <h3 className="font-display text-base font-semibold text-[#0B1F3A] pt-1">{children}</h3>
          ),
          h2: ({ children }) => (
            <h4 className="font-display text-[15px] font-semibold text-[#0B1F3A] pt-1">{children}</h4>
          ),
          h3: ({ children }) => (
            <h5 className="font-display text-sm font-semibold text-[#12335C] pt-1">{children}</h5>
          ),
          p: ({ children }) => <p className="leading-[1.65] text-[#1E293B]">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1.5 text-[#1E293B]">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 text-[#1E293B]">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-[1.6]">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#0B1F3A]">{children}</strong>
          ),
          em: ({ children }) => <em className="text-[#475569] italic">{children}</em>,
          hr: () => <hr className="border-slate-200 my-3" />,
          blockquote: ({ children }) => (
            <blockquote className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-[#334155]">
              {children}
            </blockquote>
          ),
          code: ({ children }) => (
            <code className="font-mono text-[13px] bg-slate-100 text-[#0B1F3A] px-1.5 py-0.5 rounded">
              {children}
            </code>
          ),
          a: ({ href, children }) => {
            const safeHref =
              typeof href === 'string' && (href.startsWith('https://') || href.startsWith('http://'))
                ? href
                : undefined;
            if (!safeHref) return <span>{children}</span>;
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#1E4D8C] underline underline-offset-2 hover:text-[#0B1F3A]"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
