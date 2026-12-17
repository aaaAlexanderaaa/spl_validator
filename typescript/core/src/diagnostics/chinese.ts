// Role: Chinese templates for syntax, macro and schema diagnostics. No English-message matching or fallback.
import type { ValidationIssue } from "../models/result.js";
import type { Copy } from "./advice.js";
import { defaultReason } from "./reasons.js";

function render(reason: string, issue: ValidationIssue): Copy | undefined {
  const p = issue.params ?? {};
  const command = p.command ?? (reason === "command.unknown" ? "" : "该命令");
  const target = p.target ?? p.field ?? "";
  const name = p.key ?? p.target ?? "";
  const fields = p.fields?.join("、") || p.field || p.target || "所引用的字段";
  const profile = issue.profile ? ` ${issue.profile}` : "";
  const count = p.count === undefined ? "" : `，当前为 ${p.count} 个`;
  switch (reason) {
    case "command.first":
      return ["首条命令需要输入数据", "查询不能以需要已有结果的命令开头。", "请先检索事件或使用生成类命令。"];
    case "source.unclosedString":
      return ["引号未闭合", "缺少与起始引号对应的结束引号。", "检查引号类型和转义字符。"];
    case "source.empty":
    case "pipeline.empty":
      return ["查询内容为空", "当前没有可解析的 SPL 语句。", "输入一条完整查询。"];
    case "source.invalidChar":
      return ["无法识别的字符", "标记位置不是有效的 SPL 词元。", "检查引号、全角符号与转义。"];
    case "source.unclosedComment":
      return ["注释或围栏未闭合", "三反引号标记没有成对出现。", "补全结束标记或删除多余的起始标记。"];
    case "source.editorFence":
      return ["检测到外层 Markdown 围栏", "整段查询被代码块标记包裹，围栏不是 SPL 语法。", "提交前确认并移除外层围栏。"];
    case "source.leadingComment":
      return ["首条生成命令前的注释有风险", "管道开头的生成命令前放置三反引号注释可能导致错误或产生错误结果。", "把注释放到首条生成命令之后。"];
    case "source.mapPayload":
      return ["map 内部搜索未深入解析", "字符串中的搜索内容没有作为单独的管道校验。", "如需核对内部语法，请单独检查该搜索。"];
    case "command.missing":
      return ["管道符 | 后缺少命令名", "本段为空或没有以命令名开头。", "在管道符后补全命令，或移除多余的管道符。"];
    case "command.unknown":
      return [`未识别的命令${command || target ? `：${command || target}` : ""}`, `当前活动目录${profile} 中未登记该命令，无法据此确认目标实例是否支持它。`, "核对拼写，或导入自定义命令定义。"];
    case "command.missingPipe":
      return ["可能缺少管道分隔符", "标记位置可能是下一段命令，也可能是检索词。", "先核对查询意图，再决定是否添加管道符。"];
    case "command.unexpected":
      return ["出现多余或位置错误的词元", "词元不符合当前命令的参数格式。", "检查拼写、顺序和分隔符。"];
    case "command.required":
      return [`${command} 缺少必需参数`, name ? `未提供参数 ${name}。` : "命令所需的参数不完整。", "补全本命令要求的参数。"];
    case "command.branch":
      return [`${command} 的分支数量有误`, `子搜索数量不满足该命令的要求${count}。`, "按命令需要提供独立的方括号分支。"];
    case "command.format":
      return ["format 输出格式不完整", "自定义格式分隔符必须完整提供。", "使用默认格式，或按顺序补全所需的分隔符。"];
    case "command.dataset":
      return [`${command} 缺少有效的数据集`, "没有识别到必要的输入数据。", "核对命名数据集或子搜索语法。"];
    case "command.syntax":
      return ["命令语法不符合预期", "命令参数的结构不完整。", "核对必需参数、顺序和分隔符。"];
    case "eval.assignment":
      return ["eval 缺少赋值表达式", "每个赋值都需要目标字段、等号和表达式。", "例如：eval a=1。"];
    case "eval.separator":
      return ["eval 赋值之间缺少逗号", "同一段中的相邻赋值需要用逗号分隔。", "例如：eval a=1, b=2。"];
    case "eval.trailingComma":
      return ["eval 末尾有多余逗号", "逗号之后没有下一条赋值。", "删除末尾逗号或补全后续赋值。"];
    case "where.missingOperand":
      return ["where 缺少右侧操作数", `运算符 ${p.operator ?? ""} 后缺少用于判断的值或表达式。`, "请补全右侧表达式，或移除多余的运算符。"];
    case "where.trailing":
      return ["where 条件后有多余内容", "部分词元没有接入条件表达式。", "检查逻辑运算符和括号。"];
    case "expression.booleanAssignment":
      return ["eval 不能直接给字段赋布尔值", "赋值表达式的结果是布尔值。", "用 if 等函数把结果转换成需要的值。"];
    case "expression.predicate":
      return ["where 需要布尔条件", "这里的表达式不能给出条件判断结果。", "改为比较表达式或布尔函数。"];
    case "syntax.expression":
      return ["表达式不完整或格式有误", "标记位置附近的操作数、运算符或括号不匹配。", "检查缺失的操作数、分隔符和配对括号。"];
    case "syntax.partial":
      return ["只能完成部分静态校验", "缺少确定此处行为所需的信息。", "结合目标实例和运行时上下文核对。"];
    case "sequence.aggregate":
    case "sequence.raw":
    case "sequence.bin":
      return [`${command} 所需字段在上游已不可用`, `上游转换没有保留 ${p.field ?? (reason === "sequence.raw" ? "_raw" : "所需的事件数据")}。`, "检查上游投影，或将命令调整到仍有输入字段的位置。"];
    case "sequence.appendcols":
      return ["appendcols 需要表格输入", "当前上游结果还不具备按行拼列的形状。", "先生成表格结果，并核对两侧行的对应顺序。"];
    case "sequence.map":
      return ["map 不能跟在追加命令之后", "当前管道在 map 之前使用了 append 或 appendpipe。", "重新安排分支，避免把追加结果直接交给 map。"];
    case "bin.target":
      return ["bin 缺少目标字段", "没有可用于分桶的字段。", "例如：bin span=1d _time。"];
    case "bin.alias":
      return ["bin 的别名格式不完整", "目标字段和输出名称没有正确配对。", "核对 AS 前后的字段名称。"];
    case "stats.unclosed":
      return ["聚合表达式括号未闭合", "聚合函数缺少匹配的右括号。", "补全括号并检查参数。"];
    case "stats.group":
      return ["聚合分组语法不完整", "检查聚合函数和分组字段是否齐全。", "例如：stats count BY host。"];
    case "stats.duplicate":
      return ["聚合子句重复", "同一段出现了不允许重复的分组子句。", "把同组字段列在一个子句中。"];
    case "stats.wildcard":
      return ["此处不能使用字段通配符", "该聚合位置要求具体的字段名。", "请明确列出参与统计的字段。"];
    case "tstats.nested":
      return ["tstats 不支持嵌套表达式", "此处聚合需要直接引用可用字段。", "核对索引字段，或在适用时使用 stats。"];
    case "tstats.span":
      return ["tstats 时间粒度无效", "tstats 不支持小于一秒的分组时间跨度。", "使用受支持的时间单位和跨度。"];
    case "rename.wildcard":
      return ["rename 两端的通配符数量不匹配", "无法将原字段模式的各部分映射到目标名称。", "让两侧通配符逐一对应。"];
    case "rename.duplicate":
      return ["rename 重复指定同一来源", "一个来源字段不能同时重命名为多个目标。", "若需要保留副本，请显式创建新字段。"];
    case "option.invalid":
      return [`${command} 选项无效`, name ? `${name} 的用法或取值不符合要求。` : "选项的格式、取值或组合不符合命令要求。", "检查允许的值以及互斥条件。"];
    case "subsearch.bracket":
      return ["子搜索方括号不匹配", "子搜索的起始或结束标记不完整。", "核对方括号的配对和嵌套关系。"];
    case "subsearch.empty":
      return ["空子搜索", "方括号内没有查询内容。", "补全子搜索或删除空分支。"];
    case "subsearch.first":
      return ["子搜索缺少生成类首命令", "这个分支不继承主搜索的结果。", "请从 search、inputlookup 等生成命令开始。"];
    case "subsearch.streaming":
      return ["分支包含非流式命令", "当前分支要求逐行处理，不支持这个命令。", "检查各分支的数据处理方式。"];
    case "foreach.mode":
      return ["foreach 模板不符合当前模式", "模板中的命令类型或数量不符合所选模式。", "核对 mode 和模板内的命令。"];
    case "function.arity":
      return [`函数参数数量有误${name ? `：${name}` : ""}`, `实参数量与当前函数签名不符${count}。`, "核对函数的必需参数和可选参数。"];
    case "function.pairs":
      return [`${name} 的成对参数不完整`, "参数列表中有缺失的配对项。", "按函数要求补全键值对或条件与返回值。"];
    case "function.array":
      return [`${name} 需要数组参数`, "此处提供的常量不是数组。", "检查传入值的类型。"];
    case "function.mvfilter":
      return ["mvfilter 引用了多个字段", "筛选表达式应只引用一个多值字段。", "把其他字段的处理拆到独立的赋值中。"];
    case "function.context":
      return ["函数使用场景不匹配", `${name || "该函数"} 不能用于当前表达式或聚合上下文。`, "核对函数适用的命令类型。"];
    case "function.unknown":
      return [`未识别的函数${name ? `：${name}` : ""}`, `当前活动目录${profile} 中没有匹配的函数签名。`, "核对函数名，或确认当前是否已加载所需的扩展。"];
    case "json.exactConflict":
      return ["json_set_exact 多对参数的返回形状待确认", "官方说明分别提到对象和数组，无法据此确定多对参数的结果。", "把该路径视为未确定，不要仅凭静态推断假定为对象。"];
    case "search.inEmpty":
      return ["IN (...) 值列表不能为空", "列表里没有可用的匹配值。", "至少提供一个匹配值。"];
    case "search.inSeparator":
      return ["IN (...) 缺少逗号或右括号", "列表中的相邻值没有正确分隔或闭合。", '例如：field IN ("a", "b")。'];
    case "search.inEmptyItem":
      return ["IN (...) 存在空项或多余逗号", "列表开头、结尾或两个逗号之间缺少值。", "补全值或移除多余逗号。"];
    case "search.inUnclosed":
      return ["IN (...) 列表未闭合", "没有找到与列表开头配对的右括号。", "补全右括号。"];
    case "search.inValue":
      return ["IN (...) 列表项无效", "列表内缺少格式正确的值。", "核对值、引号和逗号。"];
    case "search.inNegation":
      return ["IN 否定关键字位置有误", "搜索条件的 NOT 应放在字段名之前。", "使用 NOT field IN (...)。"];
    case "search.lowerIn":
      return ["请核对集合关键字 IN 的大小写", "若要匹配列表中的值，应明确使用集合关键字。", "确认意图后使用大写 IN。"];
    case "search.lowerNot":
      return ["布尔否定必须使用大写 NOT", "小写 not 可能只是普通检索词，不等同于逻辑否定。", "仅在确实需要排除匹配项时才改为 NOT。"];
    case "search.unclosedGroup":
    case "search.unexpectedClose":
      return ["搜索条件括号不匹配", "逻辑分组的左右括号没有配对。", "检查条件分组和括号。"];
    case "search.missingOperand":
      return ["搜索条件缺少操作数", `${p.operator ?? "运算符"} 缺少对应的条件。`, "补全条件或移除多余运算符。"];
    case "search.missingValue":
      return ["比较条件缺少值", `字段 ${p.field ?? ""} 没有完整的比较值。`, "请补全右侧的值。"];
    case "search.invalidTime":
      return ["时间范围格式有误", `${target || "当前时间修饰符"} 不是有效的相对时间表达式。`, "检查时间偏移量、单位和取整标记。"];
    case "search.dynamicList":
      return ["动态列表只能部分校验", "列表的实际内容依赖子搜索或宏的结果。", "核对动态结果的格式和数量。"];
    case "macro.expression":
      return ["表达式含未展开的宏", "无法静态确认宏所提供的表达式。", "补充宏定义后重新校验。"];
    case "macro.undefined":
      return [`未找到宏定义${target ? `：${target}` : ""}`, "当前宏目录没有匹配定义，无法确定展开后的命令和字段。", "补充对应的宏定义后重新校验。"];
    case "macro.arity":
      return ["宏参数个数不匹配", `${target || "该宏"} 的调用参数数量与定义不一致。`, "核对宏定义和调用参数个数。"];
    case "macro.binding":
      return ["宏实参无法绑定", "参数缺失、重复或不匹配，无法确定替换关系。", "检查具名参数和定义中的参数名。"];
    case "macro.cycle":
      return ["宏定义存在循环引用", "展开过程中再次遇到当前调用链上的宏。", "检查调用链并解除循环引用。"];
    case "macro.iseval":
      return ["动态求值宏无法静态展开", "宏的实际结果依赖运行时计算。", "核对宏的运行时输出。"];
    case "macro.validationFailed":
      return ["宏的参数校验未通过", "调用不满足宏定义中的校验条件。", "核对参数和校验表达式。"];
    case "macro.validationPartial":
      return ["宏的校验结果未确定", "无法静态求出动态校验表达式的结果。", "核对宏参数和动态校验条件。"];
    case "macro.instanceDepth":
      return ["超过实例宏展开深度", p.value == null && p.limit == null ? "宏调用链超过实例设置的层数。" : `宏调用链超过实例设置的 ${p.value ?? p.limit} 层。`, "检查调用链和实例限额。"];
    case "macro.budget":
      return ["达到本地宏校验预算", "静态分析在完成全部展开前停止，不能据此断言存在循环。", "核对宏调用规模或本地分析预算。"];
    case "field.missing":
      return [`字段未登记：${fields}`, "当前字段目录和上游结果中找不到所引用的字段。", "检查字段拼写、上游投影和已导入的字段目录。"];
    case "field.maybeMissing":
      return [`字段来源待确认：${fields}`, "当前上下文不完整，无法确定上游是否提供该字段。", "核对未展开的宏、动态命令或输入目录。"];
    case "field.dropped":
      return [`上游已移除字段：${fields}`, `上游${p.droppedByCommand ? ` ${p.droppedByCommand} ` : ""}没有保留该字段。`, "在上游保留所需列，或将引用移到移除字段之前。"];
    case "lookup.missingColumn":
      return [`查找表未定义列${p.field ? `：${p.field}` : ""}`, `输入列或输出列不在查找表 ${target} 的表头中。`, "核对列名以及 AS 两侧的映射方向。"];
    default: return undefined;
  }
}

export function chineseCopy(issue: ValidationIssue, reason: string): Copy {
  return render(reason, issue) ?? render(defaultReason(issue.code, issue.severity), issue)
    ?? ["此处需要核对", "当前规则无法确定该片段是否符合预期。", "请检查标记位置和相关配置。"];
}
