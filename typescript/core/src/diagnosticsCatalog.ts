// Role: Bilingual (zh-CN default + EN) plain-language diagnostic catalog and root-cause grouper hiding internal codes.
import type { Pipeline } from "./ast.js";
import type { Position } from "./tokens.js";
import type { Severity, ValidationIssue, ValidationResult } from "./models/result.js";

export type Locale = "zh-CN" | "en";

export type DiagnosticCategory =
  | "syntax"
  | "macro"
  | "field"
  | "semantic"
  | "limit"
  | "lookup"
  | "style";

export interface PresentedDiagnostic {
  id: string;
  /** Internal stable rule identifier kept for tests/SARIF; hidden in user-facing UI. */
  ruleId: string;
  severity: Severity;
  category: DiagnosticCategory;
  categoryLabel: string;
  title: string;
  problem: string;
  suggestion?: string;
  stageIndex: number;
  start: Position;
  end: Position;
}

export interface DiagnosticGroup {
  root: PresentedDiagnostic;
  children: PresentedDiagnostic[];
  derivedCount: number;
  rootCauseReason?: string;
}

const CATEGORY_LABELS: Record<Locale, Record<DiagnosticCategory, string>> = {
  "zh-CN": {
    syntax: "语法错误",
    macro: "宏展开",
    field: "字段谱系",
    semantic: "逻辑语义",
    limit: "集群限额",
    lookup: "Lookup 表头",
    style: "写法与性能",
  },
  en: {
    syntax: "Syntax",
    macro: "Macro",
    field: "Field Lineage",
    semantic: "Semantics",
    limit: "Limits",
    lookup: "Lookup Schema",
    style: "Style & Best Practice",
  },
};

function classifyCategory(code: string): DiagnosticCategory {
  if (code.startsWith("MAC")) return "macro";
  if (code.startsWith("FLD") || code.startsWith("LIN")) return "field";
  if (code.startsWith("LKP")) return "lookup";
  if (code.startsWith("LIM")) return "limit";
  if (code.startsWith("SEM")) return "semantic";
  if (code.startsWith("BEST")) return "style";
  return "syntax";
}

function locateStageIndex(issue: ValidationIssue, pipeline: Pipeline | null): number {
  if (!pipeline?.commands.length) return -1;
  const off = issue.expandedStart?.offset ?? issue.start.offset;
  for (let i = 0; i < pipeline.commands.length; i++) {
    const cmd = pipeline.commands[i]!;
    if (off >= cmd.start.offset && off <= Math.max(cmd.end.offset, cmd.start.offset + 1)) {
      return i;
    }
  }
  // Fallback: match by line number
  const line = issue.expandedStart?.line ?? issue.start.line;
  for (let i = 0; i < pipeline.commands.length; i++) {
    const cmd = pipeline.commands[i]!;
    if (line >= cmd.start.line && line <= cmd.end.line) return i;
  }
  return -1;
}

function translateIssueZh(issue: ValidationIssue): { title: string; problem: string; suggestion?: string } {
  const { code, message, suggestion } = issue;
  const quoteMatch = /'([^']+)'/.exec(message);
  const target = quoteMatch?.[1];

  switch (code) {
    case "SPL001":
      return {
        title: "管道首位不能直接接非生成类命令",
        problem: message.includes("must be") ? "以管道符 | 开头的查询，第一条必须是生成类命令（如 tstats、makeresults、inputlookup、search）。" : message,
        suggestion: "在最前面补上 search / index=...，或改用生成类命令开头。",
      };
    case "SPL004":
      return { title: "引号未闭合", problem: "字符串缺少配对的结束引号。", suggestion: "补全对应的双引号或单引号。" };
    case "SPL005":
      return { title: "查询内容为空", problem: "当前没有可解析的 SPL 语句。", suggestion: "输入一条完整查询或从实战案例库加载示例。" };
    case "SPL007":
      return { title: "存在无法识别的字符", problem: message, suggestion: "检查是否混入了全角符号、未转义字符或残缺的语法片段。" };
    case "SPL010":
      return { title: "缺少管道分隔符 |", problem: message, suggestion: "在两条命令之间补充管道符 |。" };
    case "SPL011":
      return { title: "Markdown 代码块围栏未闭合", problem: "检测到未配对的 ``` 标记。", suggestion: "删除多余的 ``` 代码块标记再运行。" };
    case "SPL013":
      return {
        title: target ? `未识别的命令：${target}` : "未识别的命令",
        problem: target ? `命令 "${target}" 不在 Splunk 10.0 官方命令集与当前自定义命令配置中。` : message,
        suggestion: "检查命令拼写；若为集群自定义命令，请在『配置文件覆盖』的 local/commands.conf 中登记。",
      };
    case "SPL020":
    case "SPL021":
      return {
        title: target ? `函数用法有误：${target}` : "函数名或参数数量不正确",
        problem: message,
        suggestion: suggestion ?? "核对函数拼写、适用范围（eval 还是 stats）及参数个数。",
      };
    case "SPL022":
      return { title: "空子搜索 []", problem: "方括号子搜索内没有查询内容。", suggestion: "补充子搜索语句或删除空的 []。" };
    case "SPL023":
      return { title: "缺少 eval 赋值目标", problem: "eval 表达式需要写成 字段名=表达式 的形式。", suggestion: "补充左侧的目标字段名与等号。" };
    case "SPL050":
      return {
        title: "起始搜索缺少 index / sourcetype 限定",
        problem: "首段查询未显式指定 index= 或 sourcetype=，可能扫描默认可见的全部索引并拉慢查询。",
        suggestion: "在首段显式补充 index=<索引名> sourcetype=<日志类型>。",
      };
    case "SPL052":
      return {
        title: "检测到 ```...``` 内联注释或围栏块",
        problem: "Splunk 允许用 ```...``` 写内联注释，分析器已自动保留注释说明并跳过其内部片段；若这是从 Markdown 复制的外层代码块围栏，运行前请移除。",
        suggestion: "如属于 Splunk 正常内联注释可忽略；若为外层 Markdown 围栏，可用一键修复剥离。",
      };
    case "SPL054":
      return { title: "map 内部搜索字符串未深入解析", problem: "map search=\"...\" 内部字符串在静态阶段不展开，但 Splunk 运行时会逐条执行。", suggestion: "如只需按分组聚合，建议优先评估能否用 stats 替代 map。" };
    case "MAC001":
      return {
        title: target ? `未找到宏定义：\`${target}\`` : "存在未定义的宏",
        problem: target
          ? `查询引用了宏 \`${target}\`，但当前未导入它的定义，导致无法还原真实管道与字段。`
          : message,
        suggestion: "在『环境与索引字段』粘贴 Splunk 导出的宏，或在『配置文件覆盖』的 local/macros.conf 中补充定义。",
      };
    case "MAC002":
      return { title: "宏参数个数不匹配", problem: message, suggestion: "核对 macros.conf 中该宏 stanza 的参数数量（如 name(2)）与调用时传入的参数个数。" };
    case "MAC003":
      return { title: "宏存在循环递归引用", problem: message, suggestion: "检查宏定义链路，消除互相调用的死循环。" };
    case "MAC004":
      return {
        title: target ? `动态求值宏无法静态展开：\`${target}\`` : "iseval 动态宏无法静态求值",
        problem: "该宏在 macros.conf 中配置了 iseval=1，其实际展开结果依赖运行时 eval 计算。",
        suggestion: "如需静态校验后续字段，可临时在 local/macros.conf 覆盖为等价静态表达式。",
      };
    case "FLD001":
      return {
        title: target ? `字段未在目录中登记：${target}` : "引用了未登记的字段",
        problem: target ? `字段 "${target}" 不在当前已知的索引字段目录、props.conf 或上游生成字段中。` : message,
        suggestion: "确认字段拼写无误；如该字段真实存在，请到『环境与索引字段』导入对应索引的字段列表。",
      };
    case "LIN001":
      return {
        title: target ? `上游已丢弃该字段：${target}` : "下游引用了上游已丢弃的字段",
        problem: target
          ? `字段 "${target}" 在上游聚合或列裁剪阶段已被移除，后续命令引用它会始终为空。`
          : "下游命令引用了前面 stats / table / fields / rename 已经丢弃的字段。",
        suggestion: "在上游 stats 的 BY 或 values(...) 中保留该字段，或改用 eventstats 保留原事件字段。",
      };
    case "LKP001":
      return {
        title: "Lookup 表头中不存在该列",
        problem: message,
        suggestion: "核对 CSV Lookup 的首行表头列名或修正 lookup 语句中的字段名。",
      };
    case "BEST001":
      return { title: "dedup 前未排序，保留结果不确定", problem: "dedup 默认保留最先到达的事件，未先排序会导致每次保留的行不一致。", suggestion: "在 dedup 前加上 | sort -_time 或使用 sortby 参数。" };
    case "BEST002":
      return { title: "join 未指定连接类型（默认内连接会丢行）", problem: "默认 type=inner 会过滤掉未匹配到子搜索的主搜索事件。", suggestion: "若需保留主表全部记录请显式写 type=left，或改用 lookup / stats。" };
    case "BEST003":
      return { title: "transaction 未设置时间或事件上限", problem: "不设边界会堆积大量打开的事务并触发默认 1,000 条截断。", suggestion: "补充 maxspan=... maxpause=... 或改用 stats 聚合。" };
    case "BEST004":
      return { title: "管道中存在多次 stats 聚合", problem: "同一条查询里串联多个 stats 会带来重复汇总开销。", suggestion: "如逻辑允许，优先合并为单次 stats 聚合。" };
    case "BEST005":
      return { title: "sort 后接 head，但 sort 未限定条数", problem: "未设上限的 sort 会先对大量结果排序再被 head 截断，浪费内存与 CPU。", suggestion: "在 sort 上直接指定与 head 一致的条数（如 | sort 20 - field）。" };
    case "BEST006":
      return message.includes("limit=0")
        ? { title: "sort 0 取消了排序行数限制", problem: "将全部结果拉回 Search Head 排序会占用大量内存与网络带宽。", suggestion: "尽量指定明确条数（如 sort 100），或在聚合后再排序。" }
        : { title: "sort 未显式指定返回条数", problem: "大结果集直接排序开销较高（默认仅保留前 10,000 行）。", suggestion: "按实际需要指定 | sort <N> ...，或先聚合再排序。" };
    case "BEST007":
      return { title: "table * 会关闭字段按需提取优化", problem: "输出全部字段会迫使 Splunk 提取并传输大量无用字段。", suggestion: "改为明确列出需要展示的字段名。" };
    case "BEST008":
      return { title: "存在连续多段 eval，可合并简化", problem: "相邻的 eval 命令可以直接用逗号合并，减少阶段跳转并提升可读性。", suggestion: "合并为单条 eval a=..., b=...（支持一键修复）。" };
    case "BEST009":
      return { title: "字段提取命令位于过滤条件之前", problem: "在过滤前执行 rex / spath 会对后续会被丢弃的事件做无用解析。", suggestion: "若后续过滤不依赖提取出的字段，优先把 search / where 过滤前移。" };
    case "BEST010":
      return { title: "join 资源开销高且受子搜索上限约束", problem: "join 会触发独立子搜索，默认受 50,000 行和 60 秒超时截断。", suggestion: "维表关联优先改用 lookup，跨来源关联优先改用 stats；如必须用 join，请精简子搜索输出字段。" };
    case "BEST011":
      return { title: "注意 regex / rex 正则回溯开销", problem: "宽泛的正则表达式在大事件集上会显著消耗 CPU。", suggestion: "先用简单字段条件缩小结果集，再执行正则匹配或提取。" };
    case "BEST012":
      return { title: "建议在起始搜索限定时间范围或索引", problem: "缺少范围限定容易导致跨大时间窗全量扫描。", suggestion: "在查询首段明确 index 与时间范围。" };
    case "BEST013":
      return { title: "mvexpand 存在内存膨胀风险", problem: "将多值字段展开为多行可能使数据量倍增并触发 500MB 内存上限。", suggestion: "先通过 search / where 尽量缩减行数，再执行 mvexpand。" };
    case "BEST014":
      return { title: "spath 逐条解析 JSON/XML 开销较高", problem: "在大规模原始事件集上运行 spath 会显著增加 CPU 负载。", suggestion: "先用基础过滤缩小事件量，并用 path=/output= 只提取必需路径。" };
    case "BEST016":
      return { title: "双侧通配符（如 *foo*）难以走索引加速", problem: "前置通配符会跳过索引词典前缀查找，迫使 Indexer 扫描大量原始事件。", suggestion: "尽量改为精确词项或前缀匹配（prefix*），并先用 index / sourcetype 收窄范围。" };
    default:
      if (code.startsWith("LIM")) {
        const capMatch = /(\d[\d,]*(?:\s*(?:MB|results|rows|events|fields))?)/i.exec(message);
        return {
          title: "存在集群默认限额截断风险",
          problem: capMatch
            ? `该命令受 Splunk limits.conf 默认上限约束（当前生效阈值约 ${capMatch[1]}），大数据量下可能发生截断或触发内存限制。`
            : "该命令受 Splunk limits.conf 默认阈值约束，数据量较大时可能截断结果。",
          suggestion: "可在命令参数显式声明上限，或在『配置覆盖 → local/limits.conf』填入当前集群的实际限额。",
        };
      }
      if (code.startsWith("SEM")) {
        return {
          title: message.includes("BY")
            ? "BY 分组会静默丢弃空值事件"
            : message.toLowerCase().includes("join")
              ? "join 默认内连接会丢弃未匹配事件"
              : message.toLowerCase().includes("lookup")
                ? "lookup 未匹配行不会补充输出列"
                : message.toLowerCase().includes("filter")
                  ? "该阶段会过滤掉不匹配的事件"
                  : "命令存在隐含语义行为",
          problem: message.includes("BY")
            ? "分组字段为空或缺失的事件会被自动排除在聚合结果之外。"
            : message.toLowerCase().includes("join")
              ? "默认 type=inner 只保留主搜索与子搜索同时命中的记录。"
              : message.toLowerCase().includes("filter")
                ? "不满足当前条件的事件会在此阶段被移除，可打开『过滤全景』核对保留与排除明细。"
                : "请结合上下游字段确认该命令的过滤或空值处理是否符合预期。",
          suggestion: message.includes("BY")
            ? "如需保留空值记录，请在聚合前添加 | fillnull value=\"unknown\"。"
            : message.toLowerCase().includes("join")
              ? "如需保留全部主搜索记录请显式指定 type=left，或改用 lookup / stats。"
              : "点击顶部『过滤全景』核对被过滤掉的条件分支。",
        };
      }
      return { title: message.slice(0, 60), problem: message, suggestion };
  }
}

export function presentDiagnostic(
  issue: ValidationIssue,
  index: number,
  pipeline: Pipeline | null,
  locale: Locale = "zh-CN",
): PresentedDiagnostic {
  const category = classifyCategory(issue.code);
  const stageIndex = locateStageIndex(issue, pipeline);
  const categoryLabel = CATEGORY_LABELS[locale][category];

  if (locale === "en") {
    const title = issue.message.length > 76 ? `${issue.message.slice(0, 73)}…` : issue.message;
    return {
      id: `d-${index}`,
      ruleId: issue.code,
      severity: issue.severity,
      category,
      categoryLabel,
      title,
      problem: issue.message,
      ...(issue.suggestion ? { suggestion: issue.suggestion } : {}),
      stageIndex,
      start: issue.start,
      end: issue.end,
    };
  }

  const zh = translateIssueZh(issue);
  return {
    id: `d-${index}`,
    ruleId: issue.code,
    severity: issue.severity,
    category,
    categoryLabel,
    title: zh.title,
    problem: zh.problem,
    ...(zh.suggestion ? { suggestion: zh.suggestion } : {}),
    stageIndex,
    start: issue.start,
    end: issue.end,
  };
}

/**
 * Group diagnostics by root cause so complex queries with 10-20 warnings collapse cascading symptoms
 * under their real root cause (unexpanded macro or missing index field catalog).
 */
export function groupDiagnosticsByRootCause(
  result: ValidationResult,
  locale: Locale = "zh-CN",
): DiagnosticGroup[] {
  const presented = result.issues.map((iss, idx) => presentDiagnostic(iss, idx, result.ast, locale));
  const used = new Set<string>();
  const groups: DiagnosticGroup[] = [];

  // 1. Fold unknown-field warnings caused by unexpanded macros under the first unexpanded macro root
  const macroRoots = presented.filter((d) => d.ruleId === "MAC001" || d.ruleId === "MAC002" || d.ruleId === "MAC004");
  const missingFieldDiags = presented.filter((d) => d.ruleId === "FLD001");

  if (macroRoots.length > 0 && missingFieldDiags.length > 0) {
    const firstMacro = macroRoots[0]!;
    used.add(firstMacro.id);
    const children: PresentedDiagnostic[] = [];
    for (const extraMacro of macroRoots.slice(1)) {
      used.add(extraMacro.id);
      children.push(extraMacro);
    }
    for (const fld of missingFieldDiags) {
      used.add(fld.id);
      children.push(fld);
    }
    groups.push({
      root: firstMacro,
      children,
      derivedCount: children.length,
      rootCauseReason:
        locale === "zh-CN"
          ? `已自动归并 ${children.length} 条衍生提示（其余未定义宏与未知字段均受宏未展开影响，导入宏定义后将自动复检）`
          : `Collapsed ${children.length} cascading items caused by unexpanded macros`,
    });
  } else if (missingFieldDiags.length >= 3) {
    // 2. Collapse 3+ missing catalog fields into one root card
    const first = missingFieldDiags[0]!;
    const rest = missingFieldDiags.slice(1);
    for (const f of missingFieldDiags) used.add(f.id);
    groups.push({
      root: {
        ...first,
        title:
          locale === "zh-CN"
            ? `有 ${missingFieldDiags.length} 个字段尚未登记到索引字段目录`
            : `${missingFieldDiags.length} fields are not registered in the index field catalog`,
        problem:
          locale === "zh-CN"
            ? "这些字段不在当前已导入的索引字段目录或上游生成字段中，可能只是尚未同步环境字段。"
            : "These fields are absent from the loaded index catalog or upstream generated fields.",
        suggestion:
          locale === "zh-CN"
            ? "打开『环境与索引字段』复制字段发现语句在 Splunk 中运行，把结果粘贴回来即可消除此类误报。"
            : "Paste fieldsummary output in Environment & Index Fields to register your index schema.",
      },
      children: missingFieldDiags,
      derivedCount: rest.length,
      rootCauseReason:
        locale === "zh-CN"
          ? `共涉及 ${missingFieldDiags.length} 个未登记字段，展开查看逐个位置`
          : `${missingFieldDiags.length} unregistered fields grouped together`,
    });
  }

  // 3. Emit remaining diagnostics (folding duplicate secondary notices on the exact same stage & category)
  const remaining = presented.filter((d) => !used.has(d.id));
  const stageBucket = new Map<string, DiagnosticGroup>();

  for (const diag of remaining) {
    if (diag.stageIndex >= 0 && (diag.category === "semantic" || diag.category === "limit")) {
      const bucketKey = `${diag.stageIndex}::${diag.category}`;
      const existing = stageBucket.get(bucketKey);
      if (existing) {
        existing.children.push(diag);
        existing.derivedCount = existing.children.length;
        continue;
      }
      const grp: DiagnosticGroup = { root: diag, children: [], derivedCount: 0 };
      stageBucket.set(bucketKey, grp);
      groups.push(grp);
      continue;
    }
    groups.push({ root: diag, children: [], derivedCount: 0 });
  }

  // Sort: errors first, then warnings, then info, preserving source order within severity
  const rank = (s: Severity) => (s === "error" ? 0 : s === "warning" ? 1 : 2);
  groups.sort((a, b) => rank(a.root.severity) - rank(b.root.severity) || a.root.start.offset - b.root.start.offset);
  return groups;
}
