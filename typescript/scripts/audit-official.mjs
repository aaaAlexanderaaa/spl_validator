#!/usr/bin/env node
// Role: Deterministically reconcile the SPL validator registry against official Splunk 10.0.1 searchbnf.conf, limits.conf, and help.splunk.com 10.0 snapshots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const confDir = path.join(repoRoot, 'data', 'official_conf');
const registryDir = path.join(repoRoot, 'data', 'registry');

function parseIniStanzas(filePath) {
  const stanzas = new Map();
  let current = null;
  let currentKey = null;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const headerMatch = /^\[([^\]]+)\]$/.exec(trimmed);
    if (headerMatch) {
      current = new Map();
      stanzas.set(headerMatch[1].trim(), current);
      currentKey = null;
      continue;
    }
    if (!current) continue;
    const kv = /^([A-Za-z0-9_.\- ]+?)\s*=\s*(.*)$/.exec(raw);
    if (kv && !raw.startsWith(' ') && !raw.startsWith('\t')) {
      currentKey = kv[1].trim().toLowerCase();
      current.set(currentKey, kv[2].trim());
    } else if (currentKey) {
      current.set(currentKey, `${current.get(currentKey) ?? ''} ${trimmed}`.trim());
    }
  }
  return stanzas;
}

function parseSearchBnf(bnfPath) {
  const stanzas = parseIniStanzas(bnfPath);
  const commands = new Map(); // name -> { aliases, usage, category, syntax, tags }
  const aliasToTarget = new Map();

  for (const [name, kv] of stanzas.entries()) {
    if (!name.endsWith('-command')) continue;
    const cmd = name.slice(0, -'-command'.length).toLowerCase();
    const usage = (kv.get('usage') ?? '').toLowerCase();
    const aliasRaw = kv.get('alias') ?? '';
    const aliases = aliasRaw
      .split(/[,\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    commands.set(cmd, {
      aliases,
      usage,
      category: kv.get('category') ?? kv.get('external category') ?? '',
      syntax: kv.get('syntax') ?? '',
      tags: kv.get('tags') ?? '',
    });
    for (const a of aliases) {
      aliasToTarget.set(a, cmd);
    }
  }
  return { commands, aliasToTarget };
}

function loadCurrentRegistry() {
  const coreCommandsPath = path.join(registryDir, 'commands.core.json');
  if (fs.existsSync(coreCommandsPath)) {
    const coreCmds = JSON.parse(fs.readFileSync(coreCommandsPath, 'utf8'));
    const coreFuncs = JSON.parse(fs.readFileSync(path.join(registryDir, 'functions.core.json'), 'utf8'));
    const coreLimits = JSON.parse(fs.readFileSync(path.join(registryDir, 'limits.core.json'), 'utf8'));
    const packsDir = path.join(registryDir, 'packs');
    const packCommands = new Set();
    if (fs.existsSync(packsDir)) {
      for (const file of fs.readdirSync(packsDir).filter((f) => f.endsWith('.json')).sort()) {
        const pack = JSON.parse(fs.readFileSync(path.join(packsDir, file), 'utf8'));
        for (const name of Object.keys(pack.commands ?? {})) packCommands.add(name.toLowerCase());
      }
    }
    const evalFunctions = new Set();
    const statsFunctions = new Set();
    for (const [fnName, def] of Object.entries(coreFuncs.functions ?? {})) {
      const k = fnName.toLowerCase();
      if (def.context === 'eval' || def.context === 'both') evalFunctions.add(k);
      if (def.context === 'stats' || def.context === 'both') statsFunctions.add(k);
    }
    return {
      source: 'native data/registry/*.json',
      commands: new Set(Object.keys(coreCmds.commands ?? {}).map((s) => s.toLowerCase())),
      packCommands,
      aliases: coreCmds.aliases ?? {},
      evalFunctions,
      statsFunctions,
      limits: coreLimits.limits ?? {},
    };
  }

  // Fallback before T-03 migrates native JSON registry: read generated registryData.json
  const genPath = path.join(repoRoot, 'typescript', 'core', 'src', 'generated', 'registryData.json');
  const gen = JSON.parse(fs.readFileSync(genPath, 'utf8'));
  return {
    source: 'transitional generated/registryData.json',
    commands: new Set(Object.keys(gen.commands ?? {}).map((s) => s.toLowerCase())),
    packCommands: new Set(),
    aliases: {},
    evalFunctions: new Set(Object.keys(gen.eval_functions ?? {}).map((s) => s.toLowerCase())),
    statsFunctions: new Set(Object.keys(gen.stats_functions ?? {}).map((s) => s.toLowerCase())),
    limits: {},
  };
}

function main() {
  const strict = process.argv.includes('--strict');
  const jsonOut = process.argv.includes('--json');

  const bnfPath = path.join(confDir, 'searchbnf.conf');
  const limitsPath = path.join(confDir, 'limits.conf');
  const helpSnapPath = path.join(confDir, 'help_splunk_10_0_snapshot.json');

  if (!fs.existsSync(bnfPath) || !fs.existsSync(limitsPath)) {
    console.error('Missing official_conf files under data/official_conf/');
    process.exit(2);
  }

  const { commands: bnfCommands, aliasToTarget } = parseSearchBnf(bnfPath);
  const limitsStanzas = parseIniStanzas(limitsPath);
  const helpSnap = fs.existsSync(helpSnapPath)
    ? JSON.parse(fs.readFileSync(helpSnapPath, 'utf8'))
    : null;
  const reg = loadCurrentRegistry();
  const allRegCommands = new Set([...reg.commands, ...reg.packCommands, ...Object.keys(reg.aliases).map((s) => s.toLowerCase())]);

  const publicBnfCommands = [...bnfCommands.entries()]
    .filter(([, meta]) => !meta.usage.includes('deprecated') && !meta.usage.includes('private'))
    .map(([name]) => name)
    .sort();

  const missingPublicBnfCommands = publicBnfCommands.filter((c) => !allRegCommands.has(c));
  const missingBnfAliases = [...aliasToTarget.entries()]
    .filter(([alias, target]) => !bnfCommands.get(target)?.usage.includes('private') && !allRegCommands.has(alias))
    .map(([alias, target]) => ({ alias, target }))
    .sort((a, b) => a.alias.localeCompare(b.alias));

  const missingHelpCommands = helpSnap
    ? helpSnap.commands.filter((c) => !allRegCommands.has(c.toLowerCase())).sort()
    : [];

  const missingEvalFunctions = helpSnap
    ? helpSnap.eval_functions
        .filter((f) => !f.includes('<') && !reg.evalFunctions.has(f.toLowerCase()))
        .sort()
    : [];

  const missingStatsFunctions = helpSnap
    ? helpSnap.stats_functions
        .filter((f) => !f.includes('<') && !reg.statsFunctions.has(f.toLowerCase()))
        .sort()
    : [];

  // Reconcile key limits.conf numeric defaults
  const officialLimits = {
    'subsearch.maxout': Number(limitsStanzas.get('subsearch')?.get('maxout') ?? 10000),
    'subsearch.maxtime': Number(limitsStanzas.get('subsearch')?.get('maxtime') ?? 60),
    'join.subsearch_maxout': Number(limitsStanzas.get('join')?.get('subsearch_maxout') ?? 50000),
    'join.subsearch_maxtime': Number(limitsStanzas.get('join')?.get('subsearch_maxtime') ?? 60),
    'mvexpand.max_mem_usage_mb': Number(limitsStanzas.get('mvexpand')?.get('max_mem_usage_mb') ?? 500),
    'default.max_mem_usage_mb': Number(limitsStanzas.get('default')?.get('max_mem_usage_mb') ?? 200),
    'sort.max_mem_usage_mb': Number(limitsStanzas.get('sort')?.get('max_mem_usage_mb') ?? limitsStanzas.get('default')?.get('max_mem_usage_mb') ?? 200),
    'stats.maxvalues': Number(limitsStanzas.get('stats')?.get('maxvalues') ?? 0),
    'stats.maxvaluesize': Number(limitsStanzas.get('stats')?.get('maxvaluesize') ?? 0),
    'transaction.maxevents': Number(limitsStanzas.get('transaction')?.get('maxevents') ?? 1000),
    'transaction.maxopentxn': Number(limitsStanzas.get('transaction')?.get('maxopentxn') ?? 5000),
    'correlate.maxfields': Number(limitsStanzas.get('correlate')?.get('maxfields') ?? 1000),
    'append.maxout': Number(limitsStanzas.get('subsearch')?.get('maxout') ?? 10000),
  };

  const limitMismatches = [];
  for (const [key, officialVal] of Object.entries(officialLimits)) {
    if (key in reg.limits && reg.limits[key] !== officialVal) {
      limitMismatches.push({ key, registry: reg.limits[key], official: officialVal });
    }
  }

  const report = {
    registry_source: reg.source,
    counts: {
      registry_core_commands: reg.commands.size,
      registry_pack_commands: reg.packCommands.size,
      registry_eval_functions: reg.evalFunctions.size,
      registry_stats_functions: reg.statsFunctions.size,
      official_bnf_commands_total: bnfCommands.size,
      official_bnf_public_commands: publicBnfCommands.length,
      official_help_commands: helpSnap?.commands.length ?? 0,
      official_help_eval_functions: helpSnap?.eval_functions.length ?? 0,
      official_help_stats_functions: helpSnap?.stats_functions.length ?? 0,
    },
    gaps: {
      missing_public_bnf_commands: missingPublicBnfCommands,
      missing_bnf_aliases: missingBnfAliases,
      missing_help_commands: missingHelpCommands,
      missing_eval_functions: missingEvalFunctions,
      missing_stats_functions: missingStatsFunctions,
      limit_mismatches: limitMismatches,
    },
    official_limits_defaults: officialLimits,
  };

  if (jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Official Splunk 10.0 Reconciliation (${report.registry_source})`);
    console.log(`  Registry commands: ${reg.commands.size} core + ${reg.packCommands.size} pack | BNF public: ${publicBnfCommands.length} | help.splunk.com: ${report.counts.official_help_commands}`);
    console.log(`  Registry functions: ${reg.evalFunctions.size} eval, ${reg.statsFunctions.size} stats | help.splunk.com: ${report.counts.official_help_eval_functions} eval, ${report.counts.official_help_stats_functions} stats`);
    console.log(`  Missing public BNF commands (${missingPublicBnfCommands.length}): ${missingPublicBnfCommands.join(', ') || 'none'}`);
    console.log(`  Missing BNF aliases (${missingBnfAliases.length}): ${missingBnfAliases.map((x) => `${x.alias}->${x.target}`).join(', ') || 'none'}`);
    console.log(`  Missing help.splunk.com commands (${missingHelpCommands.length}): ${missingHelpCommands.join(', ') || 'none'}`);
    console.log(`  Missing eval functions (${missingEvalFunctions.length}): ${missingEvalFunctions.join(', ') || 'none'}`);
    console.log(`  Missing stats functions (${missingStatsFunctions.length}): ${missingStatsFunctions.join(', ') || 'none'}`);
    console.log(`  Limit mismatches (${limitMismatches.length}): ${limitMismatches.length ? JSON.stringify(limitMismatches) : 'none'}`);
  }

  const totalGaps =
    missingPublicBnfCommands.length +
    missingBnfAliases.length +
    missingHelpCommands.length +
    missingEvalFunctions.length +
    missingStatsFunctions.length +
    limitMismatches.length;

  if (strict && totalGaps > 0) {
    process.exit(1);
  }
}

main();
