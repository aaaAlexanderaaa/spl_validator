// Role: Scan SPL text for top-level backtick macro calls and split nested/quoted argument lists.
export interface ParsedMacroCall {
  name: string;
  args: string[];
  raw: string;
  start: number;
  end: number;
}

export function parseMacroCallContent(inner: string, start: number, end: number, raw: string): ParsedMacroCall {
  const trimmed = inner.trim();
  const parenIdx = trimmed.indexOf("(");
  if (parenIdx === -1 || !trimmed.endsWith(")")) {
    return { name: trimmed, args: [], raw, start, end };
  }
  const name = trimmed.slice(0, parenIdx).trim();
  const argBody = trimmed.slice(parenIdx + 1, -1);
  if (!argBody.trim()) {
    return { name, args: [], raw, start, end };
  }
  const args: string[] = [];
  let cur = "";
  let inDouble = false;
  let inSingle = false;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < argBody.length; i++) {
    const ch = argBody[i]!;
    if (ch === "\\" && i + 1 < argBody.length) {
      const next = argBody[i + 1]!;
      if (next === "," && !inDouble && !inSingle) {
        cur += ",";
        i += 1;
        continue;
      }
      cur += ch + next;
      i += 1;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (!inDouble && !inSingle) {
      if (ch === "(") parenDepth += 1;
      else if (ch === ")" && parenDepth > 0) parenDepth -= 1;
      else if (ch === "[") bracketDepth += 1;
      else if (ch === "]" && bracketDepth > 0) bracketDepth -= 1;
      else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
        args.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  args.push(cur.trim());
  return { name, args, raw, start, end };
}

export function scanTopLevelMacroCalls(spl: string): ParsedMacroCall[] {
  const calls: ParsedMacroCall[] = [];
  let i = 0;
  let inDouble = false;
  let inSingle = false;

  while (i < spl.length) {
    const ch = spl[i]!;
    if (!inDouble && !inSingle && spl.startsWith("```", i)) {
      const close = spl.indexOf("```", i + 3);
      i = close === -1 ? spl.length : close + 3;
      continue;
    }
    if (ch === "\\" && (inDouble || inSingle) && i + 1 < spl.length) {
      i += 2;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      i += 1;
      continue;
    }
    if (!inDouble && !inSingle && ch === "`") {
      let j = i + 1;
      let innerDouble = false;
      let innerSingle = false;
      while (j < spl.length) {
        const cj = spl[j]!;
        if (cj === "\\" && j + 1 < spl.length) {
          j += 2;
          continue;
        }
        if (cj === '"' && !innerSingle) innerDouble = !innerDouble;
        else if (cj === "'" && !innerDouble) innerSingle = !innerSingle;
        else if (cj === "`" && !innerDouble && !innerSingle) break;
        j += 1;
      }
      if (j < spl.length && spl[j] === "`") {
        const inner = spl.slice(i + 1, j);
        if (inner.trim()) {
          calls.push(parseMacroCallContent(inner, i, j + 1, spl.slice(i, j + 1)));
        }
        i = j + 1;
        continue;
      }
    }
    i += 1;
  }
  return calls;
}
