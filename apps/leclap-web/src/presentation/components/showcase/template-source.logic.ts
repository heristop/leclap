// What the template screen shows before the reader asks for more (template-source-screen.tsx).

/** A source path as its folders and its file name: the name stays whole, the folders give way first. */
export const splitSourcePath = (path: string): { folder: string; file: string } => {
  const cut = path.lastIndexOf('/') + 1;

  return { folder: path.slice(0, cut), file: path.slice(cut) };
};

// Folding away fewer lines than this costs the reader more than showing them.
const FOLD_SLACK = 8;

/**
 * A template's first `limit` lines, with the count of lines left out. A long template opens on its head, so the
 * dialog stays light and the reader sees its shape before choosing to read on; a short one opens whole.
 */
export const sourcePreview = (text: string, limit: number): { code: string; total: number; hidden: number } => {
  const lines = text.replace(/\n$/, '').split('\n');
  const total = lines.length;

  if (total <= limit + FOLD_SLACK) return { code: lines.join('\n'), total, hidden: 0 };

  return { code: lines.slice(0, limit).join('\n'), total, hidden: total - limit };
};
