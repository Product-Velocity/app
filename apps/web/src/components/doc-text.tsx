import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Written text shown as text: Markdown only, never HTML, and pictures are named instead of loaded. */
export function DocText({ text }: { text: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      components={{
        a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>,
        img: ({ alt }) => <span className="muted">[image{alt ? `: ${alt}` : ""}]</span>,
      }}
    >
      {text}
    </Markdown>
  );
}
