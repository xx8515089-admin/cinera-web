import { records, type Row } from "./client";

// The graph entry may be an editor preview in a later chapter.
export function storyOpening(doc: Row): string | undefined {
  const first = records(doc.chapters)[0];
  const nodes = records(doc.nodes);
  if (!first) return nodes.find(node => node.id === doc.entryNodeId)?.id;
  const chapter = nodes.filter(node => node.chapterId === first.id);
  const entry = first.entryNodeId;
  if (entry != null && !(typeof entry === "string" && !entry.trim()))
    return chapter.find(node => node.id === entry)?.id;
  if (chapter.some(node => node.id === doc.entryNodeId)) return doc.entryNodeId;
  const incoming = new Set<string>();
  for (const node of chapter) {
    const exits = [...records(node.edges), ...records(node.options),
      node.qte?.success, node.qte?.failure, node.sort?.success];
    for (const exit of exits) if (exit?.targetNodeId) incoming.add(exit.targetNodeId);
  }
  const roots = chapter.filter(node => !incoming.has(node.id));
  return roots.length === 1 ? roots[0].id : undefined;
}
