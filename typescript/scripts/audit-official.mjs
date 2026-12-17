#!/usr/bin/env node
// Role: Audit archived 10.0 inventories, reviewed classic 10.4.4 changes and generated registry consistency.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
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
    coreCmds, coreFuncs, coreLimits,
    commands: new Set(Object.keys(coreCmds.commands ?? {}).map((s) => s.toLowerCase())),
    packCommands,
    aliases: coreCmds.aliases ?? {},
    evalFunctions,
    statsFunctions,
    limits: coreLimits.limits ?? {},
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
  const helpSnap = JSON.parse(fs.readFileSync(helpSnapPath, 'utf8'));
  const review = JSON.parse(fs.readFileSync(path.join(confDir, 'classic_10_4_4.review.json'), 'utf8'));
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

  // Unchanged numeric facts are read from the archived file. No fallback numbers:
  // an absent setting must fail, not turn into its own expected value.
  const officialLimits = {};
  const limitMismatches = [], profileGaps = [];
  for (const key of [
    'subsearch.maxout', 'subsearch.maxtime', 'join.subsearch_maxout', 'join.subsearch_maxtime',
    'searchresults.maxresultrows', 'mvexpand.max_mem_usage_mb', 'default.max_mem_usage_mb',
    'stats.maxvalues', 'stats.maxvaluesize', 'stats.list_maxsize', 'stats.max_stream_window',
    'search.max_macro_depth', 'search.max_subsearch_depth', 'transactions.maxopentxn',
    'transactions.maxopenevents', 'correlate.maxfields', 'spath.extraction_cutoff',
  ]) {
    const [stanza, option] = key.split('.');
    officialLimits[key] = Number(limitsStanzas.get(stanza)?.get(option));
  }
  officialLimits['sort.max_mem_usage_mb'] = Number(limitsStanzas.get('sort')?.get('max_mem_usage_mb')
    ?? limitsStanzas.get('default')?.get('max_mem_usage_mb'));
  const check = (name, actual, expected) => {
    if (!equal(actual, expected)) profileGaps.push({ name, actual, expected });
  };
  for (const entry of review.config) Object.assign(officialLimits, entry.values);
  for (const [name, rule] of Object.entries(review.commands)) {
    const command = reg.coreCmds.commands[name];
    if (rule.limit) check(name + '.limit_key', command?.limit_key, rule.limit);
    for (const option of rule.options) check(name + '.' + option, !!command?.optional_args?.[option], true);
    for (const [k, v] of Object.entries(rule.defaults ?? {})) {
      const key = name + '.' + k;
      check(key + '.isCommandDefault', reg.coreLimits.commandDefaults.includes(key), true);
      officialLimits[key] = v;
    }
  }
  for (const key of new Set([...Object.keys(officialLimits), ...Object.keys(reg.limits)])) {
    const official = officialLimits[key];
    if (!Number.isFinite(official) || reg.limits[key] !== official) {
      limitMismatches.push({ key, registry: reg.limits[key], official });
    }
  }
  for (const entry of review.signatures) {
    for (const [name, bounds] of Object.entries(entry.arity ?? {})) {
      const f = reg.coreFuncs.functions[name];
      check(name + '.arity', [f?.min_args, f?.max_args], bounds);
    }
    for (const [name, offset] of Object.entries(entry.pairOffset ?? {})) {
      check(name + '.pair_offset', reg.coreFuncs.functions[name]?.pair_offset, offset);
    }
  }
  check('percentiles', reg.coreFuncs.percentiles, review.percentiles);
  check('profile', review.profile, '10.4.4');
  check('dialect', review.dialect, 'classic');
  for (const key of ['manual', 'spec']) {
    check('subsearch.' + key, reg.coreLimits.conflicts['subsearch.maxout'][key], review.conflicts['subsearch.maxout'][key]);
  }
  for (const [k, v] of Object.entries({ append: 'append.maxout', transaction: 'transaction.maxevents',
    subsearch: 'subsearch.maxout', makeresults: 'makeresults.maxresultrows', mvexpand: 'mvexpand.max_mem_usage_mb',
    stats_memory: 'default.max_mem_usage_mb', join_subsearch: 'join.subsearch_maxout' })) {
    check('limitWarnings.' + k, reg.coreLimits.limitWarnings[k]?.limit, officialLimits[v]);
  }
  for (const key of ['coreCmds', 'coreFuncs', 'coreLimits']) check(key + '.version', reg[key].splunk_version, review.profile);
  const tsRoot = path.join(repoRoot, 'typescript');
  const src = path.join(tsRoot, 'core', 'src');
  const generated = path.join(src, 'generated', 'registryData');
  const text = fs.readFileSync(generated + '.json', 'utf8');
  const compiled = JSON.parse(text);
  check('generated TS matches JSON', fs.readFileSync(generated + '.ts', 'utf8')
    .endsWith('const data = ' + text.trimEnd() + ' as const;\nexport default data;\n'), true);
  for (const [key, expected] of Object.entries({
    dialect: review.dialect, splunkVersion: review.profile,
    coreCommands: reg.coreCmds.commands, coreAliases: reg.coreCmds.aliases, functions: reg.coreFuncs.functions,
    statsArityOverrides: reg.coreFuncs.statsArityOverrides, percentiles: reg.coreFuncs.percentiles,
    limits: reg.limits, limitWarnings: reg.coreLimits.limitWarnings, semanticWarnings: reg.coreLimits.semanticWarnings,
    conflicts: reg.coreLimits.conflicts, profile10_0: reg.coreLimits.profile10_0, commandDefaults: reg.coreLimits.commandDefaults,
    booleanSettings: reg.coreLimits.booleanSettings,
  })) check('generated.' + key, equal(compiled[key], expected), true);
  const version = fs.readFileSync(path.join(src, 'contract.ts'), 'utf8').match(/PACKAGE_VERSION = "([^"]+)"/)?.[1];
  const lock = JSON.parse(fs.readFileSync(path.join(tsRoot, 'package-lock.json'), 'utf8'));
  for (const ws of ['core', 'workbench']) {
    const pkg = JSON.parse(fs.readFileSync(path.join(tsRoot, ws, 'package.json'), 'utf8'));
    check(ws + '.version', pkg.version, version);
    check(ws + '.lockfile', lock.packages[ws].version, version);
  }

  const report = {
    registry_source: reg.source, profile: review.profile, dialect: review.dialect,
    scope: review.scope, documented_conflicts: review.conflicts,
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
      profile_gaps: profileGaps,
    },
    official_limits_defaults: officialLimits,
  };

  if (jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Offline reconciliation: Enterprise ${review.profile} classic + archived 10.0 inventory (${report.registry_source})`);
    console.log(`  Profile/signature/build mismatches (${profileGaps.length}): ${profileGaps.length ? JSON.stringify(profileGaps) : 'none'}`);
    console.log('  Document conflicts isolated: subsearch.maxout 10,000 vs 100; json_set_exact multi-pair shape.');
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
    limitMismatches.length + profileGaps.length;

  if (strict && totalGaps > 0) {
    process.exit(1);
  }
}

main();
