import type { Chapter, Course, MoveNode } from '../domain/types';
import { playMove } from './position';

export function findNode(chapter: Chapter, nodeId: string): MoveNode | null {
  let children = chapter.children;
  let found: MoveNode | null = null;
  let id = '';
  for (const uci of nodeId.split(' ')) {
    id = id ? `${id} ${uci}` : uci;
    found = children.find((n) => n.id === id) ?? null;
    if (!found) return null;
    children = found.children;
  }
  return found;
}

/** Copies only the nodes on the way to `nodeId`; `edit` returns the replacement, or null to remove it. */
function editNode(children: MoveNode[], nodeId: string, edit: (node: MoveNode) => MoveNode | null): MoveNode[] {
  return children.flatMap((node) => {
    if (node.id === nodeId) return edit(node) ?? [];
    return nodeId.startsWith(`${node.id} `) ? { ...node, children: editNode(node.children, nodeId, edit) } : node;
  });
}

function getChapter(course: Course, chapterId: string): Chapter {
  const chapter = course.chapters.find((c) => c.id === chapterId);
  if (!chapter) throw new Error(`No chapter ${chapterId} in this course`);
  return chapter;
}

function requireNode(chapter: Chapter, nodeId: string): MoveNode {
  const node = findNode(chapter, nodeId);
  if (!node) throw new Error(`No move ${nodeId} in ${chapter.name}`);
  return node;
}

const withChildren = (course: Course, chapterId: string, children: MoveNode[]): Course => ({
  ...course,
  chapters: course.chapters.map((c) => (c.id === chapterId ? { ...c, children } : c)),
});

export function setComment(course: Course, chapterId: string, nodeId: string, comment: string): Course {
  const chapter = getChapter(course, chapterId);
  const text = comment.trim();
  if ((requireNode(chapter, nodeId).comment ?? '') === text) return course;
  return withChildren(course, chapterId, editNode(chapter.children, nodeId, ({ comment: _old, ...node }) => (text ? { ...node, comment: text, userAdded: true } : node)));
}

export function removeMove(course: Course, chapterId: string, nodeId: string): Course {
  const chapter = getChapter(course, chapterId);
  requireNode(chapter, nodeId);
  return withChildren(course, chapterId, editNode(chapter.children, nodeId, () => null));
}

/** Throws when the move is illegal or the parent doesn't exist. */
export function addMove(course: Course, chapterId: string, parentId: string | null, uci: string, comment?: string): { course: Course; nodeId: string } {
  const chapter = getChapter(course, chapterId);
  const parent = parentId ? requireNode(chapter, parentId) : null;
  const played = playMove(parent ? parent.fenAfter : chapter.startFen, uci);
  if (!played) throw new Error(`Illegal move: ${uci}`);
  const nodeId = parent ? `${parent.id} ${played.uci}` : played.uci;
  if (findNode(chapter, nodeId)) return { course: comment === undefined ? course : setComment(course, chapterId, nodeId, comment), nodeId };

  const node: MoveNode = { id: nodeId, ...played, userAdded: true, nags: [], shapes: [], children: [] };
  const text = comment?.trim();
  if (text) node.comment = text;
  const children = parent
    ? editNode(chapter.children, parent.id, (p) => ({ ...p, children: [...p.children, node] }))
    : [...chapter.children, node];
  return { course: withChildren(course, chapterId, children), nodeId };
}
