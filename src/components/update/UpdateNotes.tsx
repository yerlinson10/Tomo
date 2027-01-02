import { parseUpdateNotes } from "../../lib/updateNotes";

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).filter(Boolean);
  return parts.map((part, index) => {
    const bold = part.match(/^\*\*([^*]+)\*\*$/);
    if (bold) {
      return (
        <strong key={index} className="font-semibold text-fg">
          {bold[1]}
        </strong>
      );
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      return <span key={index}>{link[1]}</span>;
    }
    return <span key={index}>{part}</span>;
  });
}

export function UpdateNotes({ notes }: { notes: string }) {
  const blocks = parseUpdateNotes(notes);
  if (blocks.length === 0) return null;

  return (
    <div className="max-h-48 overflow-y-auto rounded-2xl border border-line bg-surface px-3 py-2.5 text-sm leading-relaxed text-fg">
      <div className="space-y-2.5">
        {blocks.map((block, index) => {
          if (block.type === "heading") {
            return (
              <h3 key={index} className="text-sm font-semibold text-fg">
                {renderInline(block.text)}
              </h3>
            );
          }
          if (block.type === "list") {
            return (
              <ul key={index} className="list-disc space-y-1 pl-4 text-sm text-fg">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          }
          return (
            <p key={index} className="text-sm leading-relaxed text-muted">
              {renderInline(block.text)}
            </p>
          );
        })}
      </div>
    </div>
  );
}
