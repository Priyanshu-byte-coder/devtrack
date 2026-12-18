import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

// Model output is untrusted: render only plain formatting elements.
// Any other element is unwrapped (its text kept) or, like images, dropped.
const ALLOWED_ELEMENTS = [
  "p",
  "br",
  "strong",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "code",
  "pre",
  "hr",
  "a",
  "del",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
];

const headingClass =
  "font-pixel text-xs uppercase tracking-[0.12em] text-[var(--foreground)]";

// Model headings sit inside a card under the page's h1, so they are
// demoted to h3/h4 to keep the document outline valid.
const COMPONENTS: Components = {
  h1: ({ children }) => <h3 className={headingClass}>{children}</h3>,
  h2: ({ children }) => <h3 className={headingClass}>{children}</h3>,
  h3: ({ children }) => <h4 className={headingClass}>{children}</h4>,
  h4: ({ children }) => <h4 className={headingClass}>{children}</h4>,
  h5: ({ children }) => <h4 className={headingClass}>{children}</h4>,
  h6: ({ children }) => <h4 className={headingClass}>{children}</h4>,
  ul: ({ children }) => (
    <ul className="list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="list-decimal space-y-1 pl-5">
      {children}
    </ol>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-[var(--border)] pl-3 text-[var(--muted-foreground)]">
      {children}
    </blockquote>
  ),
  code: ({ children }) => (
    <code className="bg-[var(--card-muted)] px-1 font-mono text-[0.9em]">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto bg-[var(--card-muted)] p-3">{children}</pre>
  ),
  // Wide tables scroll inside their card instead of stretching the page.
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th
      scope="col"
      style={style}
      className="min-w-32 border border-[var(--border)] bg-[var(--card-muted)] px-3 py-2 font-semibold"
    >
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td
      style={style}
      className="min-w-32 border border-[var(--border)] px-3 py-2 align-top"
    >
      {children}
    </td>
  ),
  hr: () => <hr className="border-[var(--border)]" />,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="text-[var(--accent)] underline underline-offset-2"
    >
      {children}
    </a>
  ),
};

/** Renders Markdown written by an AI model as sanitized, theme-styled HTML. */
export default function AiMarkdown({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-3 break-words", className)}>
      <ReactMarkdown
        // A single "~" means "about" in model text, not strikethrough.
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        rehypePlugins={[rehypeSanitize]}
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
