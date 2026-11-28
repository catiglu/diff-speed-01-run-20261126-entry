// solve.js — a faster drop-in for makefun-diff 1.0.0 (make.fun's reference line diff).
// Same rule, same bytes: a text is cut after every "\n" (the only separator; a "\r" is part of
// its line, and a last line with no "\n" is a line too); the common prefix of lines is kept, then
// the common suffix of the lines left; between them Myers's greedy search runs from the first
// lines with make.fun's tie-break (the candidate further into the old text, the deletion when both
// reach the same point, no move past either text's end, no pruning of edge diagonals, every run
// of lines equal in both followed as far as it goes); the patch is a first line "makefun-diff/1
// old=N new=M hunks=H deleted=D inserted=I", then each hunk's "@ os ol ns nl" and one line per
// line it covers ("=" kept, "-" deleted, "+" inserted, each run's deletions before its
// insertions, up to 3 kept lines of context and two runs at most 6 kept lines apart sharing a
// hunk), a line that ends its text with no newline written with one and followed by "%".
// Identical texts are the first line alone.
//
// The speed: every line is interned to an integer id once, so each comparison the search makes
// is an int compare; the search keeps the furthest point reached on each diagonal in Int32Array
// rows (no path objects, no component lists); the edit script is read back from those rows.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Intern every line of `text` (cut after each "\n") into `map`; returns { strs, ids }. */
function linesOf(text, map) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const strs = [];
  const ids = [];
  for (let i = 0; i < last; i++) {
    const s = parts[i] + '\n';
    strs.push(s);
    let id = map.get(s);
    if (id === undefined) { id = map.size; map.set(s, id); }
    ids.push(id);
  }
  if (parts[last] !== '') {
    const s = parts[last];
    strs.push(s);
    let id = map.get(s);
    if (id === undefined) { id = map.size; map.set(s, id); }
    ids.push(id);
  }
  return { strs, ids };
}

/**
 * The edit script of a into b (integer ids) as runs [{ kind, count }] in order, by Myers's greedy
 * search with make.fun's tie-break. rows[d] holds, for each diagonal k = -d..d (step 2, index
 * (k + d) >> 1), the furthest old line x reached at d edits, stored as x + 2 (0 = unset).
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // All the search's rows live in one growable buffer: row d starts at rowOff(d) and holds
  // d + 1 entries (the diagonals k = -d..d step 2), diagonal k at (k + d) >> 1. One
  // allocation, no per-row arrays.
  let buf = new Int32Array(1024);
  // d = 0: the first path, then its run of lines equal in both.
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) { x++; y++; }
  buf[0] = x + 2;
  if (x + 1 >= n && y + 1 >= m) return readBack(buf, 0, x - y, n, m);
  const maxEdit = n + m;
  for (let d = 1; d <= maxEdit; d++) {
    const o = rowOff(d);
    const need = o + d + 1;
    if (need > buf.length) {
      let cap = buf.length;
      while (cap < need) cap *= 2;
      const nb = new Int32Array(cap);
      nb.set(buf);
      buf = nb;
    }
    const po = rowOff(d - 1);
    for (let k = -d; k <= d; k += 2) {
      const ri = (k + d - 2) >> 1; // prev's index for diagonal k - 1 (then k + 1 at ri + 1)
      let xr = -2; // oldPos of the (d-1)-path on k - 1, -2 when there is none
      let xa = -2; // ... on k + 1
      if (k > -d) { const v = buf[po + ri]; if (v !== 0) xr = v - 2; }
      if (k < d) { const v = buf[po + ri + 1]; if (v !== 0) xa = v - 2; }
      const canRemove = xr !== -2 && xr + 1 < n; // -2: no (d-1)-path on k - 1
      const canAdd = xa !== -2 && xa - k < m; // -2: no (d-1)-path on k + 1
      if (!canRemove && !canAdd) continue; // no candidate: this diagonal stays unset at d
      // make.fun's tie-break: further into the old text, the deletion when both reach one point.
      const byDeletion = canRemove ? xr + 1 : -2;
      const byInsertion = canAdd ? xa : -2;
      if (byDeletion >= byInsertion) {
        x = xr + 1;
        y = x - k;
      } else {
        x = xa;
        y = x - k;
      }
      while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) { x++; y++; }
      buf[o + ((k + d) >> 1)] = x + 2;
      if (x + 1 >= n && y + 1 >= m) return readBack(buf, d, k, n, m);
    }
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/** Row d's start in the shared buffer (row i holds i + 1 entries). */
function rowOff(d) {
  return (d * (d + 1)) >> 1;
}

/** The runs of the edit script, read back from the search's buffer (the first path to both ends). */
function readBack(buf, d, k, n, m) {
  const moves = []; // [kind, count], built backwards then reversed
  while (d > 0) {
    const o = rowOff(d);
    const po = rowOff(d - 1);
    const x = buf[o + ((k + d) >> 1)] - 2;
    const ri = (k + d - 2) >> 1;
    let xr = -2;
    let xa = -2;
    if (k > -d) { const v = buf[po + ri]; if (v !== 0) xr = v - 2; }
    if (k < d) { const v = buf[po + ri + 1]; if (v !== 0) xa = v - 2; }
    const canRemove = xr !== -2 && xr + 1 < n; // -2: no (d-1)-path on k - 1
    const canAdd = xa !== -2 && xa - k < m; // -2: no (d-1)-path on k + 1
    const byDeletion = canRemove ? xr + 1 : -2;
    const byInsertion = canAdd ? xa : -2;
    let px; // the x the step started from, before its run of equal lines
    let kind;
    if (byDeletion >= byInsertion) {
      px = xr + 1;
      kind = DELETE;
      k -= 1;
    } else {
      px = xa;
      kind = INSERT;
      k += 1;
    }
    if (x - px > 0) moves.push([KEEP, x - px]); // the step's run, read back before the step itself
    moves.push([kind, 1]);
    d -= 1;
  }
  if (buf[0] - 2 > 0) moves.push([KEEP, buf[0] - 2]); // the lines kept before the middle (the d = 0 row started at x0 + 2)
  moves.reverse();
  // Merge adjacent runs of one kind (the script's runs alternate).
  const runs = [];
  for (const mv of moves) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === mv[0]) last.count += mv[1];
    else runs.push({ kind: mv[0], count: mv[1] });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new (the header), for interned lines. */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const map = new Map();
  const A = linesOf(input.old, map);
  const B = linesOf(input.new, map);
  const a = A.ids;
  const b = B.ids;
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  if (n - prefix - suffix > 0 || m - prefix - suffix > 0) {
    for (const r of editRuns(a.slice(prefix, n - suffix), b.slice(prefix, m - suffix))) runs.push(r);
  }
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', A.strs[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', A.strs[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', B.strs[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', A.strs[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}