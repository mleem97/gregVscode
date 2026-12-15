(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GregUiPreview = api;
})(typeof globalThis === 'object' ? globalThis : null, function () {
  const uguiContentTypes = ['Standard', 'Autocorrected', 'IntegerNumber', 'DecimalNumber', 'Alphanumeric', 'Name', 'EmailAddress', 'Password', 'Pin', 'Custom'];
  const uguiLineTypes = ['SingleLine', 'MultiLineSubmit', 'MultiLineNewline'];
  const isUguiInputType = type => ['InputField', 'TextField', 'TMP_InputField'].includes(type);
  function uguiInputOptions(node) {
    const authored = node.getAttribute('contentType');
    const line = node.getAttribute('lineType');
    const contentType = uguiContentTypes.includes(authored) ? authored : node.getAttribute('password')?.trim().toLowerCase() === 'true' ? 'Password' : 'Standard';
    const multilineAllowed = ['Standard', 'Autocorrected', 'Custom'].includes(contentType);
    const lineType = !multilineAllowed ? 'SingleLine' : uguiLineTypes.includes(line) ? line
      : node.getAttribute('multiline')?.trim().toLowerCase() === 'true' ? 'MultiLineNewline' : 'SingleLine';
    return { contentType, lineType, multilineAllowed, masked: contentType === 'Password' || contentType === 'Pin' };
  }
  function createControl(document, node, isTrueAttribute, directText = '', portable = false, budget = { remainingChoices: 64 }, ugui = false) {
    const sourceType = node.localName;
    const fixedGuiTypes = new Set(['GUIArea', 'GUIWindow', 'GUILabel', 'GUIBox', 'GUIButton', 'GUIRepeatButton', 'GUIToggle', 'GUITextField', 'GUITextArea', 'GUIPasswordField', 'GUIHorizontalSlider', 'GUIVerticalSlider', 'GUIHorizontalScrollbar', 'GUIVerticalScrollbar', 'GUISelectionGrid', 'GUIToolbar']);
    const fixedGuiControl = fixedGuiTypes.has(sourceType);
    const type = fixedGuiControl ? sourceType.slice(3) : sourceType;
    const text = node.getAttribute('text');
    const fallback = node.getAttribute('label') || node.getAttribute('name') || directText || type;
    const label = (portable ? text || fallback : text ?? fallback);
    const value = node.getAttribute('value') || '';
    const checked = portable ? String(value).toLowerCase() === 'true' : isTrueAttribute(node, 'value');
    const wrap = document.createElement('div');
    wrap.className = 'preview-control';
    const appendText = (className, text) => {
      const element = document.createElement('span'); element.className = className; element.textContent = text; wrap.append(element);
    };
    const appendInput = (kind, current = value) => {
      const input = document.createElement('input'); input.className = 'preview-input'; input.type = kind; input.disabled = true; input.value = current;
      wrap.append(input); return input;
    };
    const finiteNumber = (raw, fallback) => {
      if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
      const number = Number(raw);
      return Number.isFinite(number) ? number : fallback;
    };
    const appendRange = (minimum, maximum, current, step = 'any', labelText = '') => {
      const min = finiteNumber(minimum, 0);
      const max = Math.max(min, finiteNumber(maximum, 100));
      const input = document.createElement('input'); input.className = 'preview-input'; input.type = 'range'; input.disabled = true;
      input.min = String(min); input.max = String(max); input.step = step;
      input.value = String(Math.min(max, Math.max(min, finiteNumber(current, min))));
      if (labelText) input.setAttribute('aria-label', labelText);
      wrap.append(input); return input;
    };
    const appendChoices = (rawChoices, allowCustom = true) => {
      const choices = rawChoices.split(',').map(item => item.trim()).filter(Boolean).slice(0, 65);
      const count = Math.min(choices.length, 64, Math.max(0, budget.remainingChoices));
      const shown = choices.slice(0, count);
      budget.remainingChoices -= count;
      const hasCustomValue = Boolean(allowCustom && value && !shown.includes(value));
      const includeCustomValue = hasCustomValue && budget.remainingChoices > 0;
      const select = document.createElement('select'); select.className = 'preview-input'; select.disabled = true;
      for (const choice of shown) { const option = document.createElement('option'); option.value = choice; option.textContent = choice; select.append(option); }
      if (includeCustomValue) {
        const option = document.createElement('option'); option.value = value; option.textContent = value; select.append(option);
        budget.remainingChoices--;
      }
      select.value = includeCustomValue ? value : value && shown.includes(value) ? value : shown[0] || ''; wrap.append(select);
      if (choices.length > count || hasCustomValue && !includeCustomValue) appendText('preview-limit-note', hasCustomValue && !includeCustomValue ? `Choice preview limited · ${value}` : 'Choice preview limited');
    };
    if (sourceType === 'GUIWindow' || portable && !ugui && sourceType === 'Window') appendText('preview-label', label);
    else if (ugui && type === 'TextMeshProUGUI') {
      const alignment = node.getAttribute('alignment');
      const wrapping = node.getAttribute('textWrappingMode');
      wrap.setAttribute('data-tmp-align', ['TopLeft', 'Top', 'TopRight', 'Left', 'Center', 'Right', 'BottomLeft', 'Bottom', 'BottomRight', 'Justified'].includes(alignment) ? alignment : 'Left');
      wrap.setAttribute('data-tmp-wrap', ['NoWrap', 'PreserveWhitespace', 'PreserveWhitespaceNoWrap'].includes(wrapping) ? wrapping : 'Normal');
      appendText('preview-label', node.getAttribute('text') || '');
    }
    else if (['Label', 'Text', 'TextElement'].includes(type)) appendText('preview-label', label);
    else if (['Button', 'RepeatButton'].includes(type)) {
      const button = document.createElement('button'); button.className = 'preview-native-button'; button.textContent = label; button.disabled = true; wrap.append(button);
    } else if (['Toggle', 'ToggleButton', 'RadioButton'].includes(type)) {
      const line = document.createElement('label'); line.className = 'preview-choice';
      const input = document.createElement('input'); input.type = type === 'RadioButton' ? 'radio' : 'checkbox'; input.checked = checked; input.disabled = true;
      const text = document.createElement('span'); text.textContent = label; line.append(input, text); wrap.append(line);
    } else if (isUguiInputType(type) || type === 'PasswordField' || type === 'TextArea') {
      const inputOptions = ugui && isUguiInputType(type) ? uguiInputOptions(node) : null;
      const password = inputOptions ? inputOptions.masked : type === 'PasswordField' || isTrueAttribute(node, 'password');
      if (password) {
        const input = appendInput('password', value ? '••••••••' : ''); input.placeholder = node.getAttribute('placeholder-text') || '';
      } else if (inputOptions ? inputOptions.lineType !== 'SingleLine' : isTrueAttribute(node, 'multiline') || type === 'TextArea') {
        const area = document.createElement('textarea'); area.className = 'preview-input'; area.disabled = true; area.value = value; area.placeholder = node.getAttribute('placeholder-text') || ''; wrap.append(area);
      } else {
        const input = appendInput('text'); input.placeholder = node.getAttribute('placeholder-text') || '';
      }
    } else if (portable && !ugui && ['Toolbar', 'SelectionGrid'].includes(type)) {
      const choices = (node.getAttribute('choices') || (fixedGuiControl ? 'Option 1,Option 2,Option 3' : 'Option 1,Option 2'))
        .split(',', 65).map(choice => choice.trim());
      const shown = Math.min(64, choices.length, Math.max(0, budget.remainingChoices));
      budget.remainingChoices -= shown;
      const number = raw => /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw || '') ? Number(raw) : NaN;
      const authoredColumns = number(node.getAttribute('columns'));
      const columns = type === 'Toolbar' ? Math.min(64, choices.length)
        : authoredColumns >= 1 && authoredColumns <= 64 ? Math.trunc(authoredColumns) : fixedGuiControl ? 3 : Math.min(64, choices.length);
      const selection = number(value);
      const initial = selection >= 0 && selection <= 1_000_000
        ? Math.min(63, choices.length - 1, Math.trunc(selection)) : 0;
      const group = document.createElement('div'); group.className = 'preview-imgui-choices';
      group.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
      for (let index = 0; index < shown; index++) {
        const button = document.createElement('button'); button.className = 'preview-native-button';
        button.disabled = true; button.setAttribute('aria-pressed', String(index === initial));
        button.textContent = choices[index]; group.append(button);
      }
      wrap.append(group);
      if (shown < choices.length) appendText('preview-limit-note', 'Choice preview limited');
    } else if (['DropdownField', 'Dropdown', 'EnumField', 'Toolbar'].includes(type)) {
      appendChoices(node.getAttribute('choices') || (fixedGuiControl ? 'Option 1,Option 2,Option 3' : ''), !(portable && type === 'Dropdown'));
    } else if (['RadioButtonGroup', 'SelectionGrid'].includes(type)) {
      const choices = (node.getAttribute('choices') || (fixedGuiControl ? 'Option 1,Option 2,Option 3' : '')).split(',', 33).map(item => item.trim()).filter(Boolean);
      const count = Math.min(choices.length, 32, Math.max(0, budget.remainingChoices));
      budget.remainingChoices -= count;
      choices.slice(0, count).forEach((choice, index) => {
        const line = document.createElement('label'); line.className = 'preview-choice';
        const input = document.createElement('input'); input.type = 'radio'; input.disabled = true; input.checked = String(index) === value;
        const text = document.createElement('span'); text.textContent = choice; line.append(input, text); wrap.append(line);
      });
      if (choices.length > count) appendText('preview-limit-note', 'Choice preview limited');
    } else if (fixedGuiControl && ['HorizontalSlider', 'VerticalSlider', 'HorizontalScrollbar', 'VerticalScrollbar'].includes(type)) {
      const readNumber = (raw, fallback, lower, upper) => {
        if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw || '')) return fallback;
        const number = Number(raw);
        return number >= lower && number <= upper ? number : fallback;
      };
      const vertical = type.startsWith('Vertical');
      const scrollbar = type.endsWith('Scrollbar');
      const min = readNumber(node.getAttribute('minValue'), 0, -1_000_000, 1_000_000);
      const max = readNumber(node.getAttribute('maxValue'), 100, -1_000_000, 1_000_000);
      const span = Math.abs(max - min);
      const size = scrollbar ? Math.min(span, readNumber(node.getAttribute('size'), 12, 0, 1_000_000)) : 0;
      const low = Math.min(min, max);
      const high = size === span ? low : Math.max(low, Math.max(min, max) - size);
      const selection = Math.max(low, Math.min(high, readNumber(value, 50, -1_000_000, 1_000_000)));
      const descending = vertical ? min <= max : min > max;
      const amount = high > low ? (descending ? high - selection : selection - low) / (high - low) : 0;
      const length = readNumber(node.getAttribute(vertical ? 'height' : 'width'), vertical ? 36 : 220, 0, 100_000);
      const portion = scrollbar ? span > 0 ? size / span : 1 : 0;
      const thumb = length > 0 ? Math.max(Math.min(1, 12 / length), portion) : 1;
      const track = document.createElement('span'); track.className = 'preview-imgui-range';
      if (vertical) track.classList.add('vertical');
      track.title = String(selection);
      const handle = document.createElement('span'); handle.className = 'preview-imgui-range-thumb';
      handle.style.setProperty(vertical ? 'height' : 'width', `${thumb * 100}%`);
      handle.style.setProperty(vertical ? 'top' : 'left', `${amount * (1 - thumb) * 100}%`);
      track.append(handle); wrap.append(track);
    } else if (['Slider', 'SliderInt', 'HorizontalSlider', 'VerticalSlider', 'Scroller', 'Scrollbar', 'HorizontalScrollbar', 'VerticalScrollbar'].includes(type)) {
      const min = node.getAttribute('low-value') ?? node.getAttribute('minValue') ?? '0';
      const uguiScrollbar = portable && type === 'Scrollbar';
      const max = node.getAttribute('high-value') ?? node.getAttribute('maxValue') ?? '100';
      const direction = uguiScrollbar ? node.getAttribute('direction') : null;
      appendRange(uguiScrollbar ? '0' : min, uguiScrollbar ? '1' : max, value || (uguiScrollbar ? '0.5' : ''), type === 'SliderInt' ? '1' : 'any', label);
      if (type === 'VerticalScrollbar' || type === 'VerticalSlider' || direction === 'BottomToTop' || direction === 'TopToBottom') {
        wrap.classList.add('preview-range-vertical');
        if (direction === 'BottomToTop') wrap.classList.add('preview-range-reversed');
      }
      if (direction === 'RightToLeft') wrap.classList.add('preview-range-rtl');
      if (type === 'HorizontalScrollbar' || type === 'VerticalScrollbar') appendText('preview-limit-note', `Thumb size ${finiteNumber(node.getAttribute('size'), 1)} · approximate preview`);
    } else if (type === 'MinMaxSlider') {
      const lowLimit = node.getAttribute('low-limit') || '0';
      const highLimit = node.getAttribute('high-limit') || '100';
      appendRange(lowLimit, highLimit, node.getAttribute('min-value') || lowLimit, 'any', 'Lower range');
      appendRange(lowLimit, highLimit, node.getAttribute('max-value') || highLimit, 'any', 'Upper range');
    } else if (type === 'ProgressBar') {
      const low = finiteNumber(node.getAttribute('low-value'), 0);
      const high = Math.max(low, finiteNumber(node.getAttribute('high-value'), 100));
      const rawValue = Math.min(high, Math.max(low, finiteNumber(value, low)));
      const span = high - low;
      let normalized = 0;
      if (high > low) {
        normalized = Number.isFinite(span)
          ? (rawValue - low) / span
          : (rawValue / 2 - low / 2) / (high / 2 - low / 2);
      }
      const progress = document.createElement('progress'); progress.className = 'preview-progress'; progress.max = 1;
      progress.value = Number.isFinite(normalized) ? Math.min(1, Math.max(0, normalized)) : 0; wrap.append(progress);
      appendText('preview-label', node.getAttribute('title') || label);
    } else if (type === 'HelpBox') {
      const messageType = (node.getAttribute('message-type') || 'info').toLowerCase();
      const safeType = ['info', 'warning', 'error'].includes(messageType) ? messageType : 'info';
      wrap.classList.add(`preview-help-${safeType}`); appendText('preview-label', label);
    } else if (type === 'Image' || (ugui && type === 'RawImage')) {
      wrap.classList.add('preview-image-placeholder'); appendText('preview-image-mark', '▧');
      appendText('preview-label', node.getAttribute('source') || node.getAttribute('spriteResource') || node.getAttribute('textureResource') || type);
    } else if (['ListView', 'TreeView', 'MultiColumnListView', 'MultiColumnTreeView'].includes(type)) {
      appendText('preview-label', `${label} · items are supplied by the runtime data source`);
    } else if (type === 'Instance') appendText('preview-label', `Template · ${node.getAttribute('template') || 'unassigned'}`);
    else appendText('preview-kind', label);
    return wrap;
  }
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const svgShapes = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
  const svgNumbers = new Set(['x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity']);
  const svgNumber = '[-+]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)';
  const singleSvgNumber = new RegExp(`^${svgNumber}$`);
  const pathNumbers = new RegExp(svgNumber, 'g');
  function svgValueAllowed(name, value) {
    if (/[^\x20-\x7e\t\r\n]/.test(value)) return false;
    if (name === 'fill' || name === 'stroke') return /^(?:none|currentColor|black|white|#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8})$/i.test(value);
    if (name === 'stroke-linecap') return ['butt', 'round', 'square'].includes(value);
    if (name === 'stroke-linejoin') return ['miter', 'round', 'bevel'].includes(value);
    if (name === 'fill-rule') return value === 'nonzero' || value === 'evenodd';
    if (svgNumbers.has(name)) return singleSvgNumber.test(value) && Math.abs(Number(value)) <= 4096;
    if (!['d', 'points', 'viewBox'].includes(name) || value.length > 4096) return false;
    const separators = name === 'd' ? /[AaCcHhLlMmQqSsTtVvZz,\s]/ : /[,\s]/;
    const numbers = value.split(separators).filter(Boolean);
    if (numbers.length > 1000 || (name === 'viewBox' && (numbers.length !== 4 || Number(numbers[2]) <= 0 || Number(numbers[3]) <= 0))) return false;
    return numbers.every(part => {
      const tokens = part.match(pathNumbers);
      return tokens?.join('') === part && (name === 'd' || tokens.length === 1)
        && tokens.every(token => Math.abs(Number(token)) <= 4096);
    });
  }
  function svgPreviewData(text) {
    if (typeof text !== 'string' || text.length > 24 * 1024 || /<!|<\?/.test(text)) return null;
    const parsed = new DOMParser().parseFromString(text, 'application/xml');
    const root = parsed.documentElement;
    if (root?.namespaceURI !== svgNamespace || root.localName !== 'svg') return null;
    const clean = document.implementation.createDocument(svgNamespace, 'svg', null);
    let nodes = 0;
    function copy(source, target, depth) {
      if (++nodes > 128 || depth > 8 || source.namespaceURI !== svgNamespace || !svgShapes.has(source.localName)
        || (depth > 0 && source.localName === 'svg') || source.attributes.length > 24) return false;
      if (source.childNodes.length !== source.children.length && [...source.childNodes].some(node =>
        node.nodeType !== 1 && (node.nodeType !== 3 || node.textContent.trim() !== ''))) return false;
      for (const attribute of source.attributes) {
        const { name, value, namespaceURI } = attribute;
        if (depth === 0 && name === 'xmlns' && value === svgNamespace) continue;
        if (namespaceURI || !svgValueAllowed(name, value)) return false;
        target.setAttribute(name, value);
      }
      for (const child of source.children) {
        const next = clean.createElementNS(svgNamespace, child.localName);
        if (!copy(child, next, depth + 1)) return false;
        target.append(next);
      }
      return true;
    }
    if (!copy(root, clean.documentElement, 0) || !clean.documentElement.hasAttribute('viewBox')) return null;
    const bounds = clean.documentElement.getAttribute('viewBox').trim().split(/[,\s]+/).map(Number);
    const width = Number(clean.documentElement.getAttribute('width') ?? bounds[2]);
    const height = Number(clean.documentElement.getAttribute('height') ?? bounds[3]);
    if (width < 1 || height < 1 || width > 2048 || height > 2048 || Math.ceil(width) * Math.ceil(height) > 2_097_152) return null;
    clean.documentElement.setAttribute('width', String(width));
    clean.documentElement.setAttribute('height', String(height));
    return 'data:image/svg+xml;base64,' + btoa(new XMLSerializer().serializeToString(clean));
  }
  function toolkitGeometryDelta(axes, dx, dy, resizing) {
    const edits = new Map();
    function change(axis, delta) {
      if (!Number.isFinite(delta) || !delta || axis.parent <= 0) return;
      const parse = text => {
        const match = /^(-?(?:\d+(?:\.\d*)?|\.\d+))(px|%)$/.exec(text);
        if (!match) return null;
        return { value: Number(match[1]), unit: match[2] };
      };
      const write = (property, authored, pixels) => {
        const unit = authored?.unit || 'px';
        const value = unit === '%' ? pixels * 100 / axis.parent : pixels;
        const limit = unit === '%' ? 1000 : 100_000;
        const rounded = Math.round(Math.max(-limit, Math.min(limit, value)) * 1000) / 1000;
        if (rounded !== authored?.value) edits.set(property, `${rounded}${unit}`);
      };
      const pixels = length => length.unit === '%' ? length.value * axis.parent / 100 : length.value;
      const start = parse(axis.start), end = parse(axis.end), dimension = parse(axis.dimension);
      if (resizing) {
        const size = Math.max(axis.minimum, Math.min(axis.maximum, axis.size + delta));
        const movement = size - axis.size;
        if (!movement) return;
        if (end && (!start || !dimension)) write(axis.endName, end, pixels(end) - movement);
        if (!start || !end || dimension) write(axis.sizeName, dimension, size);
      } else {
        if (start || !end) write(axis.startName, start, (start ? pixels(start) : axis.offset) + delta);
        if (end) write(axis.endName, end, pixels(end) - delta);
      }
    }
    change(axes[0], dx);
    change(axes[1], dy);
    return edits;
  }
  return { createControl, isUguiInputType, uguiInputOptions, uguiContentTypes, uguiLineTypes, svgPreviewData, toolkitGeometryDelta };
});
