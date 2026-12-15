(() => {
  const MAX_RULES = 2_000;
  const MAX_SELECTORS = 2_000;
  const MAX_DECLARATIONS = 512;
  const MAX_VALUE_LENGTH = 4_096;
  const variableName = /^--[A-Za-z_][A-Za-z0-9_-]{0,125}$/;
  const variableCall = /^var\(\s*(--[A-Za-z_][A-Za-z0-9_-]{0,125})\s*(?:,\s*([\s\S]+))?\)$/i;
  const containsVariable = /\bvar\s*\(/i;
  function backgroundReference(value) {
    const match = /^url\(\s*(?:"([^"\\\r\n]+)"|'([^'\\\r\n]+)'|([A-Za-z0-9_./-]+))\s*\)$/i.exec(value);
    const source = match && (match[1] || match[2] || match[3]);
    if (!source || source.length > 256) return null;
    if (/^[A-Za-z0-9_./ -]+\.(png|svg)$/i.test(source) && !source.includes('//')) return source;
    return /^project:(?:\/\/database|\/\/)?\/(?:Assets|Packages)\/[^?#]+\.(png|svg)(?:\?fileID=-?\d+&guid=[0-9a-f]{32}&type=\d+(?:#[^?#]*)?)?$/i.test(source)
      ? source : null;
  }

  function stripComments(value) {
    let result = '', quote = '', escaped = false;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (escaped) { result += ch; escaped = false; continue; }
      if (ch === '\\') { result += ch; escaped = true; continue; }
      if (quote) { result += ch; if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; result += ch; continue; }
      if (ch === '/' && value[i + 1] === '*') {
        const end = value.indexOf('*/', i + 2);
        if (end < 0) return null;
        result += ' ';
        i = end + 1;
      } else result += ch;
    }
    return quote || escaped ? null : result;
  }

  function splitOutside(value, delimiter, limit = MAX_SELECTORS) {
    const output = [];
    let start = 0, quote = '', escaped = false, brackets = 0, parens = 0;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '[') brackets++;
      else if (ch === ']' && brackets) brackets--;
      else if (!brackets && ch === '(') parens++;
      else if (!brackets && ch === ')' && parens) parens--;
      else if (!brackets && !parens && ch === delimiter) {
        if (output.length >= limit) return output;
        output.push(value.slice(start, i)); start = i + 1;
      }
    }
    output.push(value.slice(start));
    return output;
  }

  function splitDeclarations(value) {
    const parts = [];
    let start = 0, quote = '', escaped = false, depth = 0, comment = false;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (comment) { if (ch === '*' && value[i + 1] === '/') { comment = false; i++; } continue; }
      if (escaped) { escaped = false; continue; }
      if (!quote && ch === '/' && value[i + 1] === '*') { comment = true; i++; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')' && depth) depth--;
      else if (ch === ';' && depth === 0) { if (parts.length < MAX_DECLARATIONS) parts.push(value.slice(start, i)); start = i + 1; }
    }
    if (parts.length < MAX_DECLARATIONS && value.slice(start).trim()) parts.push(value.slice(start));
    return parts;
  }

  function inlineBackgroundValue(style) {
    if (typeof style !== 'string' || style.length > 16_384) return undefined;
    let value;
    for (const raw of splitDeclarations(style)) {
      const match = /^background-image\s*:\s*(.+)$/is.exec(stripComments(raw)?.trim() || '');
      const candidate = match?.[1].trim();
      if (candidate && (backgroundReference(candidate) || /^(none|initial|unset)$/i.test(candidate))) value = candidate;
    }
    return value;
  }

  function parseCompound(source) {
    let rest = source.trim();
    const compound = { type: '', name: '', classes: [], attributes: [] };
    const type = /^(\*|[A-Za-z_][A-Za-z0-9_-]*)/.exec(rest);
    if (type) { compound.type = type[1] === '*' ? '' : type[1]; rest = rest.slice(type[0].length); }
    const specificity = { ids: 0, classes: 0, types: compound.type ? 1 : 0 };
    while (rest) {
      let match;
      if ((match = /^#([A-Za-z_][A-Za-z0-9_-]*)/.exec(rest))) {
        if (compound.name) return null;
        compound.name = match[1]; specificity.ids++;
      } else if ((match = /^\.([A-Za-z_][A-Za-z0-9_-]*)/.exec(rest))) {
        compound.classes.push(match[1]); specificity.classes++;
      } else if ((match = /^\[\s*([A-Za-z_][A-Za-z0-9_-]*)(?:\s*=\s*(?:"([A-Za-z0-9_. -]{0,128})"|'([A-Za-z0-9_. -]{0,128})'|([A-Za-z0-9_.-]{1,128})))?\s*\]/.exec(rest))) {
        compound.attributes.push({ name: match[1], value: match[2] ?? match[3] ?? match[4], hasValue: match[2] !== undefined || match[3] !== undefined || match[4] !== undefined });
        specificity.classes++;
      } else return null;
      if (specificity.classes + specificity.ids > 64) return null;
      rest = rest.slice(match[0].length);
    }
    if (!compound.type && !compound.name && !compound.classes.length && !compound.attributes.length) return null;
    return { compound, specificity };
  }

  function parseSelector(source) {
    if (source.length > 4_096) return null;
    if (source.trim() === ':root') return { root: true, specificity: { ids: 0, classes: 1, types: 0 } };
    const tokens = [];
    let current = '', quote = '', escaped = false, brackets = 0, pending = null;
    const push = () => {
      if (!current.trim()) return false;
      const parsed = parseCompound(current);
      if (!parsed || tokens.length >= 64) return false;
      tokens.push({ ...parsed, combinator: tokens.length ? (pending || ' ') : '' });
      current = ''; pending = null;
      return true;
    };
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (escaped) return null;
      if (ch === '\\') { escaped = true; continue; }
      if (quote) { current += ch; if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
      if (ch === '[') brackets++;
      else if (ch === ']' && brackets) brackets--;
      if (!brackets && (ch === '>' || /\s/.test(ch))) {
        if (current.trim() && !push()) return null;
        if (ch === '>') {
          if (!tokens.length || pending === '>') return null;
          pending = '>';
        } else if (tokens.length && pending !== '>') pending = ' ';
      } else current += ch;
    }
    if (quote || brackets || escaped || !push() || pending) return null;
    const specificity = tokens.reduce((sum, token) => ({
      ids: sum.ids + token.specificity.ids,
      classes: sum.classes + token.specificity.classes,
      types: sum.types + token.specificity.types,
    }), { ids: 0, classes: 0, types: 0 });
    return { parts: tokens, specificity };
  }

  function parse(source, allowedProperties, imports, syntax) {
    const rules = [];
    if (typeof source !== 'string' || source.length > 512_000) return rules;
    let seenBlock = false;
    let quote = '', escaped = false, comment = false, parens = 0, open = -1, depth = 0, start = 0, geometryStart = -1;
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (comment) { if (ch === '*' && source[i + 1] === '/') { comment = false; i++; } continue; }
      if (escaped) { escaped = false; continue; }
      if (!quote && ch === '/' && source[i + 1] === '*') {
        if (syntax && open < 0 && !parens && source.startsWith(geometryMarker, i)) geometryStart = i;
        comment = true; i++; continue;
      }
      if (ch === '\\') { escaped = true; continue; }
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(') parens++;
      else if (ch === ')') {
        if (parens) parens--;
        else if (syntax) syntax.invalid = true;
      }
      else if (parens === 0 && ch === ';' && open < 0) {
        if (imports && !seenBlock && imports.length < 17) {
          const statement = stripComments(source.slice(start, i))?.trim() || '';
          const match = /^@import[ \t\r\n]+url\(\s*(?:"([^"\\\r\n]+)"|'([^'\\\r\n]+)'|([^\s"'\\()]+))\s*\)$/i.exec(statement);
          const reference = match && (match[1] || match[2] || match[3]);
          if (reference && reference.length <= 256) imports.push(reference);
        }
        start = i + 1;
        geometryStart = -1;
      } else if (parens === 0 && ch === '{') {
        if (open < 0) { open = i; seenBlock = true; }
        depth++;
      } else if (parens === 0 && ch === '}' && open >= 0) {
        depth--;
        if (depth > 0) continue;
        const selectors = stripComments(source.slice(start, open))?.trim() || '';
        const body = source.slice(open + 1, i);
        if (selectors && !selectors.startsWith('@') && rules.length < MAX_RULES) {
          const declarations = new Map();
          for (const raw of splitDeclarations(body)) {
            const normalized = stripComments(raw);
            if (!normalized) continue;
            const colon = normalized.indexOf(':');
            if (colon < 1) continue;
            const name = normalized.slice(0, colon).trim();
            const property = name.startsWith('--') ? name : name.toLowerCase();
            const value = normalized.slice(colon + 1).trim();
            if ((variableName.test(property) || allowedProperties.has(property)) && value.length <= MAX_VALUE_LENGTH &&
              (isSafeValue(value) || property === 'background-image' && backgroundReference(value))) declarations.set(property, value);
          }
          if (declarations.size) {
            const allEntries = [...declarations];
            const variableEntries = allEntries.filter(([property]) => variableName.test(property));
            for (const rawSelector of splitOutside(selectors, ',')) {
              if (rules.length >= MAX_SELECTORS) break;
              const selector = parseSelector(rawSelector);
              if (selector) {
                const entries = selector.root ? variableEntries : allEntries;
                if (entries.length) rules.push({ ...selector, declarations: entries, order: rules.length });
              }
            }
          }
        }
        if (syntax) syntax.lastRule = { geometryStart, end: i + 1 };
        start = i + 1; open = -1; geometryStart = -1;
      } else if (ch === '}' && parens === 0 && syntax) syntax.invalid = true;
    }
    if (syntax) syntax.complete = !syntax.invalid && !quote && !escaped && !comment && !parens && open < 0 &&
      stripComments(source.slice(start))?.trim() === '';
    return rules;
  }

  const geometryProperties = new Set(['left', 'right', 'top', 'bottom', 'width', 'height']);
  const geometryValue = /^-?\d+(?:\.\d+)?(?:px|%)$/;
  const geometrySelector = /^#[A-Za-z_][A-Za-z0-9_-]{0,127}(?: #[A-Za-z_][A-Za-z0-9_-]{0,127})?$/;
  const geometryMarker = '/* GregUI geometry */';

  function updateGeometryRule(source, selector, edits) {
    if (typeof source !== 'string' || source.length > 512_000 || !geometrySelector.test(selector) || !edits.size) return null;
    for (const [property, value] of edits) {
      if (!geometryProperties.has(property) || typeof value !== 'string' || value.length > 24 || !geometryValue.test(value))
        return null;
    }

    const syntax = {};
    parse(source, geometryProperties, undefined, syntax);
    if (!syntax.complete) return null;

    const declarations = new Map();
    const last = syntax.lastRule;
    let prefix = source;
    let suffix = '';
    let separator = prefix ? prefix.endsWith('\n') ? '\n' : '\n\n' : '';
    const header = `${geometryMarker}\n${selector} {\n`;
    if (last?.geometryStart >= 0) {
      const rule = source.slice(last.geometryStart, last.end);
      if (rule.startsWith(header)) {
        const lines = rule.slice(header.length, -1).trimEnd().split('\n');
        const previous = new Map();
        for (const line of lines) {
          const match = /^    (left|right|top|bottom|width|height): (-?\d+(?:\.\d+)?(?:px|%));$/.exec(line);
          if (!match || match[2].length > 24) break;
          previous.set(match[1], match[2]);
        }
        if (previous.size === lines.length) {
          for (const [property, value] of previous) declarations.set(property, value);
          prefix = source.slice(0, last.geometryStart);
          suffix = source.slice(last.end).replace(/^\r?\n/, '');
          separator = '';
        }
      }
    }
    for (const [property, value] of edits) declarations.set(property, value);
    const block = `${header}${Array.from(declarations, ([property, value]) => `    ${property}: ${value};\n`).join('')}}\n`;
    const next = `${prefix}${separator}${block}${suffix}`;
    return next.length <= 512_000 ? next : null;
  }

  function isSafeValue(value) {
    let quote = '', escaped = false, depth = 0;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (escaped) return false;
      if (ch === '\\') { escaped = true; continue; }
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')' && depth) depth--;
      else if ((ch === ';' || ch === '{' || ch === '}') && depth === 0) return false;
    }
    return !quote && !escaped && depth === 0 && !/url\s*\(|expression\s*\(|@import/i.test(value);
  }

  function spend(budget, amount = 1) {
    budget.work += amount;
    if (budget.work <= 1_000_000) return true;
    budget.exceeded = true;
    return false;
  }

  function matchesCompound(node, selector, budget) {
    if (!node || !spend(budget)) return false;
    if (selector.type && node.localName !== selector.type) return false;
    if (selector.name && ( !spend(budget) || node.getAttribute('name') !== selector.name)) return false;
    if (selector.classes.length) {
      let classes = budget.classCache.get(node);
      if (!classes) {
        const value = node.getAttribute('class') || '';
        if (!spend(budget, Math.min(value.length, 4_097)) || value.length > 4_096) return false;
        classes = new Set(value.split(/\s+/, 128));
        budget.classCache.set(node, classes);
      }
      if (!spend(budget, selector.classes.length)) return false;
      for (const name of selector.classes) if (!classes.has(name)) return false;
    }
    for (const attribute of selector.attributes) {
      if (!spend(budget)) return false;
      if (!node.hasAttribute(attribute.name)) return false;
      if (attribute.hasValue) {
        const value = node.getAttribute(attribute.name);
        if (value.length > 4_096 || !spend(budget, value.length) || value !== attribute.value) return false;
      }
    }
    return true;
  }

  function previewParent(node, budget) {
    return budget.parents?.get(node) ?? node.parentElement;
  }

  function matchesSelector(node, parts, budget) {
    function matchAt(current, index) {
      if (!matchesCompound(current, parts[index].compound, budget)) return false;
      if (index === 0) return true;
      const relation = parts[index].combinator;
      if (relation === '>') return matchAt(previewParent(current, budget), index - 1);
      for (let ancestor = previewParent(current, budget); ancestor; ancestor = previewParent(ancestor, budget)) {
        if (!spend(budget)) return false;
        if (matchAt(ancestor, index - 1)) return true;
        if (budget.exceeded) return false;
      }
      return false;
    }
    return matchAt(node, parts.length - 1);
  }

  function cascade(node, rules, budget) {
    const winners = new Map();
    function apply(sheet, scope, depth, order = 0) {
      const root = scope ? node === scope : previewParent(node, budget) == null;
      for (const rule of sheet) {
        if (!spend(budget)) break;
        const precedence = order++;
        if (rule.root ? !root : !matchesSelector(node, rule.parts, budget)) continue;
        const score = [rule.specificity.ids, rule.specificity.classes, rule.specificity.types, depth, precedence];
        for (const [property, value] of rule.declarations) {
          if (!spend(budget, 1 + value.length * 2)) { budget.exceeded = true; break; }
          const previous = winners.get(property);
          let comparison = previous ? 0 : 1;
          for (let index = 0; previous && index < score.length && comparison === 0; index++)
            comparison = Math.sign(score[index] - previous.score[index]);
          if (comparison >= 0) winners.set(property, {
            value, score, previewBackground: scope ? false : rule.previewBackground,
            backgroundAssets: property === 'background-image' ? rule.backgroundAssets : undefined,
            themeBackground: property === 'background-image' && rule.themeBackground === true,
          });
        }
        if (budget.exceeded) break;
      }
      return order;
    }
    apply(rules, null, Number.MIN_SAFE_INTEGER);
    if (budget.attachments) {
      let depth = 0;
      for (let scope = node; scope && spend(budget); scope = previewParent(scope, budget), depth--) {
        let order = 0;
        for (const sheet of budget.attachments.get(scope) ?? []) {
          order = apply(sheet, scope, depth, order);
          if (budget.exceeded) return winners;
        }
      }
    }
    return winners;
  }

  function variableScope(node, winners, rules, budget) {
    if (!node || budget.exceeded || !spend(budget)) return null;
    if (budget.scopeCache.has(node)) return budget.scopeCache.get(node);
    const parent = variableScope(previewParent(node, budget), null, rules, budget);
    if (budget.exceeded) return null;
    const own = new Map();
    for (const [property, entry] of winners ?? cascade(node, rules, budget)) {
      if (!spend(budget)) return null;
      if (variableName.test(property)) own.set(property, entry);
    }
    if (budget.exceeded) return null;
    const scope = own.size ? { own, parent } : parent;
    budget.scopeCache.set(node, scope);
    return scope;
  }

  function resolveValue(value, scope, budget, active = new Set(), depth = 0) {
    if (depth > 16 || !spend(budget, value.length + 1)) return undefined;
    if (!containsVariable.test(value)) return value;
    const match = variableCall.exec(value);
    if (!match) return undefined;
    const [, name, fallback] = match;
    let owner = scope;
    while (owner && !owner.own.has(name)) {
      if (!spend(budget)) return undefined;
      owner = owner.parent;
    }
    const entry = owner?.own.get(name);
    if (entry && !active.has(entry)) {
      active.add(entry);
      const resolved = resolveValue(entry.value, owner, budget, active, depth + 1);
      active.delete(entry);
      if (resolved !== undefined) return resolved;
    }
    return fallback === undefined ? undefined : resolveValue(fallback.trim(), scope, budget, active, depth + 1);
  }

  function values(node, rules, inlineDeclarations, budget, inlineAssets) {
    if (budget.exceeded) return simpleInlineValues(inlineDeclarations, inlineAssets);
    budget.classCache ??= new WeakMap();
    budget.scopeCache ??= new WeakMap();
    const winners = cascade(node, rules, budget);
    for (const [property, value] of inlineDeclarations) {
      if (property === 'background-image' && backgroundReference(value)) {
        winners.set(property, { value, previewBackground: false, backgroundAssets: inlineAssets });
      } else if (isSafeValue(value)) winners.set(property, { value });
    }
    const result = [];
    let scope;
    for (const [property, entry] of winners) {
      if (variableName.test(property)) continue;
      let value = entry.value;
      if (containsVariable.test(value)) {
        if (scope === undefined) scope = variableScope(node, winners, rules, budget);
        value = resolveValue(value, scope, budget);
      }
      if (value !== undefined) {
        const entryValue = { property, value };
        if (property === 'background-image') {
          if (entry.previewBackground === false) entryValue.previewBackground = false;
          if (entry.themeBackground) entryValue.themeBackground = true;
          const asset = entry.backgroundAssets?.get(backgroundReference(value));
          if (asset) entryValue.backgroundAsset = asset;
        }
        result.push(entryValue);
      }
    }
    return budget.exceeded ? simpleInlineValues(inlineDeclarations, inlineAssets) : result;
  }

  function simpleInlineValues(inlineDeclarations, inlineAssets) {
    const result = [];
    for (const [property, value] of inlineDeclarations) {
      const path = property === 'background-image' && backgroundReference(value);
      if (path) result.push({ property, value, previewBackground: false, backgroundAsset: inlineAssets?.get(path) });
      else if (!containsVariable.test(value) && isSafeValue(value)) result.push({ property, value });
    }
    return result;
  }

  function compose(sheets) {
    const rules = [];
    for (const { rules: sheetRules, previewBackground } of sheets) {
      for (const rule of sheetRules) {
        if (rules.length === MAX_RULES) return rules;
        rules.push({ ...rule, order: rules.length, previewBackground: previewBackground ?? rule.previewBackground });
      }
    }
    return rules;
  }
  function stylesheetReferences(source) {
    const paths = new Set();
    const imports = [];
    for (const rule of parse(source, new Set(['background-image']), imports)) {
      const declaration = rule.declarations.find(([name]) => name === 'background-image');
      const reference = declaration && backgroundReference(declaration[1]);
      if (reference) paths.add(reference);
      if (paths.size >= 16) break;
    }
    return { backgrounds: [...paths], imports: imports.slice(0, 16), limited: imports.length > 16 };
  }

  function flattenImports(stylesheets, root) {
    const rules = [];
    const path = new Set();
    let visits = 0, limited = false;
    function append(index) {
      if (path.has(index) || !stylesheets[index]) return;
      if (++visits > 128 || path.size >= 8) { limited = true; return; }
      const sheet = stylesheets[index];
      path.add(index);
      for (const imported of sheet.imports) append(imported);
      for (const rule of sheet.rules) {
        if (rules.length >= MAX_RULES) { limited = true; break; }
        rules.push(rule);
      }
      path.delete(index);
    }
    append(root);
    return { rules, limited };
  }

  if (typeof module === 'object' && module.exports) module.exports = { stylesheetReferences, backgroundReference, inlineBackgroundValue, updateGeometryRule };
  else if (typeof window !== 'undefined') window.GregUiStyles = { parse, values, backgroundReference, inlineBackgroundValue, stylesheetReferences, compose, flattenImports, updateGeometryRule, ruleLimit: MAX_RULES };
})();
