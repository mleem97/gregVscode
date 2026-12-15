(() => {
  const vscode = acquireVsCodeApi();
  let discardCurrentDraftOnAttach = false, draftSaveTimer;
  const tree = document.querySelector('#tree');
  const canvas = document.querySelector('#canvas');
  const canvasWrap = document.querySelector('#canvas-wrap');
  const viewportSizes = new Map([
    ['fit', null],
    ['compact', [360, 640]],
    ['standard', [800, 600]],
    ['wide', [1280, 720]],
    ['full-hd', [1920, 1080]],
  ]);
  const viewport = document.createElement('select');
  viewport.id = 'preview-viewport';
  viewport.setAttribute('aria-label', 'Preview viewport');
  for (const [key, size] of viewportSizes) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = size ? `${size[0]} × ${size[1]}` : 'Fit panel';
    viewport.append(option);
  }
  document.querySelector('#zoom').after(viewport);
  const previewMode = document.createElement('select');
  previewMode.id = 'preview-mode';
  previewMode.setAttribute('aria-label', 'UI Toolkit preview mode');
  previewMode.hidden = true;
  for (const [value, text] of [['guides', 'Layout guides'], ['presentation', 'Presentation'], ['overlay', 'Transparent overlay']]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    previewMode.append(option);
  }
  viewport.after(previewMode);
  previewMode.onchange = () => { if (!locked && documentXml && !isPortableLayout()) render(); };
  const loadImages = document.createElement('button');
  loadImages.type = 'button';
  loadImages.id = 'preview-images';
  loadImages.textContent = 'Preview images';
  loadImages.hidden = true;
  previewMode.after(loadImages);
  const loadTemplates = document.createElement('button');
  loadTemplates.type = 'button';
  loadTemplates.id = 'preview-templates';
  loadTemplates.hidden = true;
  loadImages.after(loadTemplates);
  const loadThemeArtwork = document.createElement('button');
  loadThemeArtwork.type = 'button';
  loadThemeArtwork.id = 'preview-theme-artwork';
  loadThemeArtwork.textContent = 'Theme artwork…';
  loadThemeArtwork.hidden = true;
  const clearThemeArtwork = document.createElement('button');
  clearThemeArtwork.type = 'button';
  clearThemeArtwork.id = 'clear-theme-artwork';
  clearThemeArtwork.textContent = 'Clear artwork preview';
  clearThemeArtwork.hidden = true;
  loadImages.after(loadThemeArtwork, clearThemeArtwork);
  const themeArtwork = new Map();
  const themeArtworkNames = new Set(['start-logo.png', 'start-server-aisle.png', 'greg-mark.png', 'language-icon.png', 'GregUiMonitor.png']);
  let themeArtworkRequest = null, knownThemeScreen = false;
  function themeArtworkFor(reference, allowRelative = false) {
    if (!knownThemeScreen || !reference) return undefined;
    const prefix = '/Packages/com.gregframework.ui/Runtime/Art/';
    if (reference.startsWith(prefix)) return themeArtwork.get(reference.slice(prefix.length));
    if (allowRelative && reference.startsWith('../Art/')) return themeArtwork.get(reference.slice('../Art/'.length));
  }
  function isThemeStylesheet(uri) {
    return typeof uri === 'string' && uri.endsWith('/com.gregframework.ui/Runtime/Screens/MainMenu.uss');
  }
  loadThemeArtwork.onclick = () => {
    if (locked || themeArtworkRequest || !knownThemeScreen) return;
    themeArtworkRequest = { id: crypto.randomUUID(), version, revision: layoutRevision };
    render();
    vscode.postMessage({ type: 'previewThemeArtwork', id: themeArtworkRequest.id, version });
  };
  clearThemeArtwork.onclick = () => {
    if (locked || themeArtworkRequest) return;
    themeArtwork.clear();
    render();
    status.textContent = 'Theme artwork preview cleared';
  };
  let templateRequest, templateFiles = [];
  let templateBudget = { characters: 0, nodes: 0, incomplete: false };
  loadTemplates.onclick = () => {
    if (locked || templateRequest || !documentXml || isPortableLayout()) return;
    templateRequest = { id: crypto.randomUUID(), version };
    render();
    status.textContent = 'Loading linked templates…';
    vscode.postMessage({ type: 'previewTemplates', ...templateRequest });
  };
  let imageRequest = null;
  const previewImages = new Map();
  const previewBackgrounds = new Map();
  const backgroundRefs = new Set();
  let stylesheetRevision = 0;
  function previewImageAttribute(node) {
    if (node.namespaceURI && node.namespaceURI !== 'UnityEngine.UIElements') return null;
    return node.localName === 'Image' ? 'source' : node.localName === 'Button' ? 'icon-image' : null;
  }
  function previewImageSource(node) {
    const attribute = previewImageAttribute(node);
    const source = attribute && node.getAttribute(attribute);
    return source && source.length <= 256 && (/\.(png|svg)$/i.test(source)
      || /^project:(?:\/\/database|\/\/)?\/(?:Assets|Packages)\/[^?#]+\.(png|svg)\?/i.test(source)) ? source : null;
  }
  const resourceAttributes = { Image: 'spriteResource', RawImage: 'textureResource' };
  let imageChoice = null;
  function uguiImageSettings(node) {
    const stack = readComponentStack(node);
    const type = node.localName;
    const direct = Object.hasOwn(resourceAttributes, type);
    const component = stack.find(item => typeof item.type === 'string' &&
      (direct ? componentKind(item.type) === type : Object.hasOwn(resourceAttributes, componentKind(item.type))));
    if (!direct && (!component || nodeHasGeneratedGraphic(node))) return null;
    const kind = direct ? type : componentKind(component.type);
    const attribute = resourceAttributes[kind];
    const reference = component?.attributes[attribute] ?? node.getAttribute(attribute);
    if (!reference || reference.length > 256) return null;
    const preserve = component?.attributes.preserveAspect ?? node.getAttribute('preserveAspect') ?? '';
    return { reference, fit: kind === 'Image' && String(preserve).trim().toLowerCase() !== 'false' ? 'contain' : 'fill' };
  }

  function resourceField(caption, value, apply) {
    const row = document.createElement('div');
    row.className = 'resource-field';
    const editor = field(caption, value, apply);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Browse…';
    button.setAttribute('aria-label', `Browse for ${caption}`);
    button.disabled = locked || Boolean(imageChoice);
    button.onclick = () => {
      if (locked || imageChoice || !row.isConnected) return;
      imageChoice = { id: crypto.randomUUID(), owner: selected, revision: layoutRevision, version, apply };
      button.disabled = true;
      vscode.postMessage({ type: 'chooseUguiImage', id: imageChoice.id, version });
    };
    row.append(editor, button);
    return row;
  }

  function blockResourceField(caption, attribute) {
    const node = selected;
    const index = readComponentStack(node).findIndex(component => typeof component.type === 'string' &&
      componentKind(component.type) === node.localName && Object.hasOwn(component.attributes, attribute));
    const value = index < 0 ? node.getAttribute(attribute) : readComponentStack(node)[index].attributes[attribute];
    return resourceField(caption, value ?? '', next => {
      if (node !== selected) return false;
      if (index < 0) return setAttribute(attribute, next);
      const components = readComponentStack(node);
      components[index].attributes[attribute] = next;
      return updateComponentStack(components);
    });
  }

  loadImages.onclick = () => {
    if (locked || imageRequest || !documentXml) return;
    const toolkit = !isPortableLayout();
    if (!toolkit && documentXml.documentElement.getAttribute('data-gregui-system') !== 'ugui') return;
    const sources = new Set();
    const selector = toolkit ? '[source], [icon-image], [style]' : 'Image, RawImage, [data-gregui-components]';
    for (const node of documentXml.documentElement.querySelectorAll(selector)) {
      const source = toolkit ? previewImageSource(node) : uguiImageSettings(node)?.reference;
      if (source) sources.add(source);
      if (sources.size === 8) break;
      if (!toolkit) continue;
      const background = previewInlineBackground(node);
      const path = background && window.GregUiStyles.backgroundReference(background);
      if (path) sources.add(path);
      if (sources.size === 8) break;
    }
    const backgrounds = new Set(toolkit && styleFileUri && !styleConflict ? [...backgroundRefs].slice(0, 8 - sources.size) : []);
    if (!sources.size && !backgrounds.size) {
      status.textContent = toolkit ? 'No supported image references in this layout or attached USS' : 'Assign a Resources path to an Image or RawImage block';
      return;
    }
    const id = crypto.randomUUID();
    imageRequest = { id, sources, backgrounds, revision: layoutRevision, version, stylesheetRevision };
    render();
    status.textContent = 'Loading image previews…';
    vscode.postMessage({ type: 'previewImages', id, version, sources: [...sources], backgrounds: [...backgrounds], styleVersion, styleGeneration });
  };
  viewport.onchange = () => {
    if (locked || !documentXml) return;
    cancelActiveRectGesture();
    updatePreviewViewport();
  };
  const props = document.querySelector('#properties');
  const source = document.querySelector('#source');
  const xml = document.querySelector('#xml');
  const styleSource = document.querySelector('#styleSource');
  const linkedStyles = document.createElement('select');
  linkedStyles.id = 'linked-styles';
  linkedStyles.setAttribute('aria-label', 'USS linked by this layout');
  const useLinkedStyle = document.createElement('button');
  useLinkedStyle.id = 'use-linked-style';
  useLinkedStyle.type = 'button';
  useLinkedStyle.textContent = 'Use linked USS';
  useLinkedStyle.onclick = () => { if (linkedStyles.value) beginStyleChoice(linkedStyles.value); };
  const previewLinkedStack = document.createElement('button');
  previewLinkedStack.id = 'preview-linked-stack';
  previewLinkedStack.textContent = 'Preview cascade';
  previewLinkedStack.type = 'button';
  const clearLinkedStack = document.createElement('button');
  clearLinkedStack.id = 'clear-linked-stack';
  clearLinkedStack.textContent = 'Preview single USS';
  clearLinkedStack.type = 'button';
  document.querySelector('#chooseStyle').before(linkedStyles, useLinkedStyle, previewLinkedStack, clearLinkedStack);
  const styleFeedback = document.createElement('span');
  styleFeedback.className = 'style-feedback';
  styleFeedback.setAttribute('role', 'status');
  styleFeedback.hidden = true;
  styleSource.querySelector('.style-head').append(styleFeedback);
  let linkedReferences = [], linkedStack = [], linkedStyleGraph = [], linkedCascadeCache, stackRequest;
  let linkedPreviewLimited = false;
  let linkedChoiceLocked = false;
  const uss = document.querySelector('#uss');
  const status = document.querySelector('#status');
  let documentXml, selected = null, undo = [], redo = [], filename = 'Layout.uxml', version = -1, locked = false, layoutKind = 'uxml';
  let layoutRevision = 0, validationRequestId = 0;
  let pendingValidationRequest = null, validationResult = null, validationTimer;
  let runtimeScreen = false;
  const runtimeStylesheet = /^\/Packages\/com\.gregframework\.ui\/Runtime\/Screens\/(?:MainMenu|Workspace)\.uss$/;
  let styleVersion = -1, styleGeneration = -1, styleLocked = true, styleDirty = false, styleChoosing = false, styleConflict = false;
  let styleFileUri = '', styleLinkedSource = '', lastValidStyleText = '', savedStyleText = '';
  let stylesheetRules = [], activePreviewRules = [], previewStyleBudget = { work: 0, exceeded: false, classCache: new WeakMap() }, previewBudgetExceeded = false;
  let lockedControls = [];
  const { field, choiceField, isTrueValue, isTrueAttribute } = window.GregUiFields.create(document, () => locked);
  const { createControl: createPreviewControl, isUguiInputType, uguiInputOptions, uguiContentTypes, uguiLineTypes, svgPreviewData, toolkitGeometryDelta } = window.GregUiPreview;
  const previewBudget = { remainingChoices: 1_000 };
  let previewNodeCounter = 0, pendingPreviewFocusId = '';
  let draggingNode = null;
  let activeRectGesture = null, pendingRectGripFocusId = '';

  function cancelActiveRectGesture() { activeRectGesture?.cancel?.(); }
  window.addEventListener('blur', cancelActiveRectGesture);
  window.addEventListener('resize', cancelActiveRectGesture);
  canvasWrap.addEventListener('scroll', cancelActiveRectGesture, { passive: true });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activeRectGesture) { event.preventDefault(); cancelActiveRectGesture(); }
  }, true);

  function persistStyleDraft() {
    if (!styleFileUri) return;
    const state = vscode.getState() || {};
    vscode.setState({ ...state, styleDraft: { uri: styleFileUri, text: uss.value, version: styleVersion, dirty: styleDirty } });
  }
  function scheduleStyleDraftSave() {
    clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(persistStyleDraft, 200);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistStyleDraft(); });
  window.addEventListener('pagehide', persistStyleDraft);

  const elements = (doc = documentXml) => doc ? [...doc.documentElement.children] : [];
  const pathFor = node => {
    const path = [];
    while (node && node !== documentXml.documentElement) {
      const parent = node.parentElement;
      if (!parent) return null;
      path.unshift([...parent.children].indexOf(node));
      node = parent;
    }
    return node === documentXml.documentElement ? path : null;
  };
  const atPath = path => path.reduce((node, index) => node?.children?.[index] ?? null, documentXml.documentElement);
  const label = node => (node.getAttribute('name') || node.getAttribute('text') || node.localName).slice(0, 256);
  const isPortableLayout = () => layoutKind === 'portable';
  const imguiStyledTypes = new Set(['Label', 'Text', 'Box', 'Button', 'RepeatButton', 'Toggle', 'TextField', 'TextArea', 'PasswordField', 'SelectionGrid', 'Toolbar', 'Window']);
  const imguiLayoutTypes = new Set([
    'VisualElement', 'Foldout', 'GroupBox', 'VerticalGroup', 'Panel', 'HorizontalGroup', 'HorizontalLayout',
    'Label', 'Text', 'Box', 'Button', 'RepeatButton', 'Toggle', 'TextField', 'TextArea', 'PasswordField',
    'Slider', 'HorizontalSlider', 'VerticalSlider', 'HorizontalScrollbar', 'VerticalScrollbar',
    'SelectionGrid', 'Toolbar', 'ScrollView', 'Image',
  ]);
  const imguiNativeSizeProperties = new Set(['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']);
  const imguiRow = node => ['HorizontalGroup', 'HorizontalLayout'].includes(node.localName)
    || ['VisualElement', 'Foldout', 'GroupBox', 'VerticalGroup', 'Panel'].includes(node.localName)
      && (/(?:^|\s)(?:row|horizontal)(?:\s|$)/i.test(node.getAttribute('class') || '') || styleValue(node, 'flex-direction').toLowerCase() === 'row');
  function imguiDimension(value) {
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value || '')) return undefined;
    const number = Number(value);
    return number >= 0 && number <= 100_000 ? number : undefined;
  }
  function imguiInlineSize(node, dimension) {
    // Match the source export's unitless and pixel inline size fallback.
    return new RegExp(`(?:^|;)\\s*${dimension}\\s*:\\s*(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))(?:px)?\\s*(?:;|$)`, 'i')
      .exec(node.getAttribute('style') || '')?.[1] || '';
  }
  function paintImguiLayout(node, box) {
    if (!imguiLayoutTypes.has(node.localName)) return;
    for (const axis of ['Width', 'Height']) {
      const dimension = axis.toLowerCase();
      const fixed = imguiDimension(node.getAttribute('layout' + axis))
        ?? imguiDimension(imguiInlineSize(node, dimension));
      if (fixed !== undefined) {
        box.style.setProperty(dimension, `${fixed}px`);
        box.style.setProperty('min-' + dimension, `${fixed}px`);
        box.style.setProperty('max-' + dimension, `${fixed}px`);
      } else {
        const min = imguiDimension(node.getAttribute('layoutMin' + axis));
        const max = imguiDimension(node.getAttribute('layoutMax' + axis));
        if (min !== undefined) box.style.setProperty('min-' + dimension, `${min}px`);
        if (max !== undefined) box.style.setProperty('max-' + dimension, `${Math.max(min || 0, max)}px`);
        const expand = node.getAttribute('layoutExpand' + axis)?.toLowerCase();
        if (expand === 'true' || expand === 'false') {
          const mainAxis = node.parentElement && imguiRow(node.parentElement) ? 'Width' : 'Height';
          if (mainAxis === axis) box.style.flexGrow = expand === 'true' ? '1' : '0';
          else box.style.alignSelf = expand === 'true' ? 'stretch' : 'start';
        }
      }
    }
  }
  const imguiFontStyles = ['Normal', 'Bold', 'Italic', 'BoldAndItalic'];
  const imguiTextAnchors = ['UpperLeft', 'UpperCenter', 'UpperRight', 'MiddleLeft', 'MiddleCenter', 'MiddleRight', 'LowerLeft', 'LowerCenter', 'LowerRight'];
  const imguiBaseType = type => type.replace(/^GUI(?=[A-Z])/, '');
  const imguiFixedTypes = new Set(['GUIArea', 'GUIWindow', 'GUILabel', 'GUIBox', 'GUIButton', 'GUIRepeatButton', 'GUIToggle', 'GUITextField', 'GUITextArea', 'GUIPasswordField', 'GUIHorizontalSlider', 'GUIVerticalSlider', 'GUIHorizontalScrollbar', 'GUIVerticalScrollbar', 'GUISelectionGrid', 'GUIToolbar']);
  function validImguiPlacement(parent, type, ignored = null) {
    if (!parent || !documentXml?.documentElement) return false;
    const root = documentXml.documentElement;
    const siblings = [...parent.children].filter(child => child !== ignored);
    const fixed = imguiFixedTypes.has(type);
    if (type === 'GUIArea') return parent === root && siblings.length === 0;
    if (parent === root) return !fixed && !siblings.some(child => child.localName === 'GUIArea');
    if (parent.localName === 'GUIArea') return fixed && type !== 'GUIArea';
    if (parent.localName === 'GUIWindow') return fixed && !['GUIArea', 'GUIWindow'].includes(type);
    if (fixed) return false;
    return ['VerticalGroup', 'HorizontalGroup', 'Area', 'ScrollView', 'Window'].includes(parent.localName);
  }
  const isNonVisualUxmlObject = node => node?.namespaceURI === 'UnityEngine.UIElements' && ['Template', 'Columns', 'Column', 'AttributeOverrides'].includes(node.localName);
  const leafControls = new Set(['Image', 'TextField', 'Toggle', 'RadioButton', 'DropdownField', 'EnumField', 'IntegerField', 'UnsignedIntegerField', 'LongField', 'UnsignedLongField', 'FloatField', 'DoubleField', 'Hash128Field', 'Vector2Field', 'Vector2IntField', 'Vector3Field', 'Vector3IntField', 'Vector4Field', 'RectField', 'RectIntField', 'BoundsField', 'BoundsIntField', 'Slider', 'SliderInt', 'MinMaxSlider', 'ProgressBar', 'Scroller', 'Template', 'AttributeOverrides', 'Column']);
  let draggingPaletteTag = '';
  const portableAttributes = node => {
    const attributes = Object.create(null);
    for (const attr of [...node.attributes]) {
      if (['name', 'text', 'value', 'class', 'style'].includes(attr.name)) continue;
      if (isPortableLayout() && attr.name === 'data-gregui-components') continue;
      if (attr.namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
      attributes[attr.name] = attr.value;
    }
    return attributes;
  };
  const portableNode = node => {
    const result = { type: node.localName, children: [...node.children].map(portableNode) };
    for (const [key, attr] of [['name', 'name'], ['text', 'text'], ['value', 'value'], ['className', 'class'], ['style', 'style']]) if (node.hasAttribute(attr)) result[key] = node.getAttribute(attr);
    const attributes = portableAttributes(node);
    if (Object.keys(attributes).length) result.attributes = attributes;
    if (isPortableLayout()) {
      const componentText = node.getAttribute('data-gregui-components');
      if (componentText) result.components = decodeComponentStack(componentText, node.ownerDocument.documentElement.getAttribute('data-gregui-system') || 'ugui')?.components || [];
    }
    return result;
  };
  const serialize = (doc = documentXml) => !doc ? '' : isPortableLayout()
    ? JSON.stringify({ format: 'gregui-layout-v1', system: doc.documentElement.getAttribute('data-gregui-system') || 'ugui', nodes: elements(doc).map(portableNode) }, null, 2) + '\n'
    : new XMLSerializer().serializeToString(doc);
  const layoutProperties = [
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'justify-content',
    'align-items', 'align-self', 'margin', 'margin-top', 'margin-right',
    'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right',
    'padding-bottom', 'padding-left', 'background-color', 'color', 'border-radius', 'opacity', 'font-size'
  ];
  const previewBoxProperties = new Set([
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'background-color', 'color', 'border-radius', 'opacity', 'flex-grow', 'flex-shrink',
    'font-size', 'font-weight', 'text-align', 'white-space', 'border-width', 'border-color'
  ]);
  const previewChildProperties = new Set(['flex-direction', 'flex-wrap', 'justify-content', 'align-items']);
  const toolkitPositionProperties = new Set(['position', 'top', 'right', 'bottom', 'left']);
  const previewButtonPaint = new Set(['background-color', 'color', 'border-width', 'border-color', 'border-radius', 'font-size', 'font-weight', 'text-align']);
  const primaryLayoutProperties = ['width', 'height', 'flex-direction', 'padding', 'margin', 'background-color', 'color', 'border-radius'];
  const previewBackgroundProperties = new Set(['background-size', 'background-position', 'background-repeat']);
  const unityBackgroundSizes = new Map([['scale-to-fit', 'contain'], ['scale-and-crop', 'cover'], ['stretch-to-fill', '100% 100%']]);
  const previewStyles = new Set([...previewBoxProperties, ...previewChildProperties, ...toolkitPositionProperties,
    ...previewBackgroundProperties, 'background-image', '-unity-background-scale-mode', 'align-self', 'display']);
  function toolkitPositionValue(property, value) {
    if (property === 'position') return value === 'absolute' || value === 'relative' ? value : null;
    const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|%)?$/.exec(value);
    if (!match) return null;
    const number = Number(match[1]);
    if (!Number.isFinite(number) || Math.abs(number) > (match[2] === '%' ? 1_000 : 100_000)) return null;
    if (!match[2] && number !== 0) return null;
    return `${number}${match[2] || 'px'}`;
  }
  const rectNumberBounds = Object.assign(Object.create(null), {
    'data-gregui-anchor-min-x': [-1000, 1000], 'data-gregui-anchor-min-y': [-1000, 1000],
    'data-gregui-anchor-max-x': [-1000, 1000], 'data-gregui-anchor-max-y': [-1000, 1000],
    'data-gregui-pivot-x': [-1000, 1000], 'data-gregui-pivot-y': [-1000, 1000],
    'data-gregui-position-x': [-100000, 100000], 'data-gregui-position-y': [-100000, 100000],
    'data-gregui-size-width': [-100000, 100000], 'data-gregui-size-height': [-100000, 100000],
    'data-gregui-offset-min-x': [-100000, 100000], 'data-gregui-offset-min-y': [-100000, 100000],
    'data-gregui-offset-max-x': [-100000, 100000], 'data-gregui-offset-max-y': [-100000, 100000],
  });
  function rectNumber(node, name) {
    const bounds = rectNumberBounds[name], raw = node.getAttribute(name);
    if (!bounds || raw === null || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= bounds[0] && parsed <= bounds[1] ? parsed : undefined;
  }
  function splitDeclarations(value, limit = Number.POSITIVE_INFINITY) {
    const result = [];
    let start = 0, quote = '', depth = 0, escaped = false, comment = false;
    for (let index = 0; index < value.length; index++) {
      const char = value[index];
      if (comment) { if (char === '*' && value[index + 1] === '/') { comment = false; index++; } continue; }
      if (escaped) { escaped = false; continue; }
      if (!quote && char === '/' && value[index + 1] === '*') { comment = true; index++; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (quote) { if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '(') depth++;
      else if (char === ')' && depth > 0) depth--;
      else if (char === ';' && depth === 0) {
        if (value.slice(start, index).trim()) {
          if (result.length >= limit) return result;
          result.push(value.slice(start, index));
        }
        if (result.length >= limit) return result;
        start = index + 1;
      }
    }
    if (result.length < limit && value.slice(start).trim()) result.push(value.slice(start));
    return result;
  }
  function declaration(raw) {
    const normalized = stripCssComments(raw);
    if (normalized === null) return null;
    const colon = normalized.indexOf(':');
    if (colon < 1) return null;
    const property = normalized.slice(0, colon).trim().toLowerCase();
    return /^[a-z][a-z0-9-]*$/.test(property) ? { property, value: normalized.slice(colon + 1).trim() } : null;
  }
  function invalidateBackgroundPreviews() {
    stylesheetRevision++;
    previewBackgrounds.clear();
  }
  function parseStylesheet(text) {
    invalidateBackgroundPreviews();
    return window.GregUiStyles.parse(text, previewStyles);
  }
  function previewInlineBackground(node) {
    if (node.namespaceURI && node.namespaceURI !== 'UnityEngine.UIElements' ||
      ['Style', 'Template', 'AttributeOverrides', 'Columns', 'Column'].includes(node.localName)) return undefined;
    return window.GregUiStyles.inlineBackgroundValue(node.getAttribute('style'));
  }
  function stylesheetValues(node, inlineAssets) {
    const inline = new Map();
    for (const raw of inlineStyle(node)) {
      const item = declaration(raw);
      if (item && item.property !== 'background-image' && item.value.length <= 4096 && previewStyles.has(item.property)
        && isSingleCssValue(item.value)) inline.set(item.property, item.value);
    }
    const inlineBackground = !isPortableLayout() && previewInlineBackground(node);
    if (inlineBackground) inline.set('background-image', inlineBackground);
    const values = window.GregUiStyles.values(node, activePreviewRules, inline, previewStyleBudget, inlineAssets);
    if (previewStyleBudget.exceeded) previewBudgetExceeded = true;
    return values;
  }
  function stripCssComments(value) {
    let result = '', quote = '', escaped = false;
    for (let index = 0; index < value.length; index++) {
      const char = value[index];
      if (escaped) { result += char; escaped = false; continue; }
      if (char === '\\') { result += char; escaped = true; continue; }
      if (quote) { result += char; if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; result += char; continue; }
      if (char === '/' && value[index + 1] === '*') {
        const end = value.indexOf('*/', index + 2);
        if (end < 0) return null;
        result += ' ';
        index = end + 1;
        continue;
      }
      result += char;
    }
    return quote ? null : result;
  }
  function isBalancedStyleList(value) {
    let quote = '', depth = 0, escaped = false, comment = false;
    for (let index = 0; index < value.length; index++) {
      const char = value[index];
      if (comment) { if (char === '*' && value[index + 1] === '/') { comment = false; index++; } continue; }
      if (escaped) { escaped = false; continue; }
      if (!quote && char === '/' && value[index + 1] === '*') { comment = true; index++; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (quote) { if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '(') depth++;
      else if (char === ')') { if (depth === 0) return false; depth--; }
      else if (char === '{' || char === '}') return false;
    }
    return !quote && !comment && depth === 0 && !escaped;
  }
  function isSingleCssValue(value) {
    let quote = '', depth = 0, escaped = false, comment = false;
    for (let index = 0; index < value.length; index++) {
      const char = value[index];
      if (comment) { if (char === '*' && value[index + 1] === '/') { comment = false; index++; } continue; }
      if (escaped) { escaped = false; continue; }
      if (!quote && char === '/' && value[index + 1] === '*') { comment = true; index++; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (quote) { if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '(') depth++;
      else if (char === ')') { if (depth === 0) return false; depth--; }
      else if ((char === ';' || char === '{' || char === '}') && depth === 0) return false;
    }
    return !quote && !comment && depth === 0 && !escaped;
  }
  function inlineStyle(node) { return splitDeclarations(node.getAttribute('style') || ''); }
  function styleValue(node, property) {
    let value = '';
    for (const raw of inlineStyle(node)) { const item = declaration(raw); if (item?.property === property) value = item.value; }
    return value;
  }
  function writeInlineStyles(node, values) {
    const parts = inlineStyle(node);
    for (const [property, value] of values) {
      if (value === '') {
        for (let index = parts.length - 1; index >= 0; index--) {
          if (declaration(parts[index])?.property === property) parts.splice(index, 1);
        }
      } else {
        const last = parts.findLastIndex(raw => declaration(raw)?.property === property);
        if (last < 0) parts.push(`${property}: ${value}`);
        else parts[last] = `${property}: ${value}`;
      }
    }
    if (parts.length) node.setAttribute('style', parts.join('; ') + ';');
    else node.removeAttribute('style');
  }

  function setInlineStyle(property, value) {
    if (locked || !(layoutProperties.includes(property) || !isPortableLayout() && (toolkitPositionProperties.has(property) || property === 'background-image'))) return;
    const normalizedValue = value.trim();
    if (!isBalancedStyleList(selected.getAttribute('style') || '')) { status.textContent = 'Repair the existing style text in Source before editing its layout values'; return; }
    if (!isSingleCssValue(normalizedValue)) { status.textContent = 'Enter one complete CSS value for this property'; return; }
    if (!normalizedValue && !inlineStyle(selected).some(raw => declaration(raw)?.property === property)) return;
    checkpoint();
    writeInlineStyles(selected, new Map([[property, normalizedValue]]));
    changed();
  }
  function setSourceOpen(open) {
    if (open) cancelActiveRectGesture();
    source.hidden = !open;
    for (const child of document.body.children) if (child !== source) child.inert = open;
    if (open) xml.focus();
  }
  function lockEditor() {
    if (locked) return;
    cancelActiveRectGesture();
    draggingNode = null; draggingPaletteTag = ''; clearDropTargets();
    locked = true;
    lockedControls = [...document.querySelectorAll('button,input,textarea,select')].filter(control => !control.disabled);
    lockedControls.forEach(control => { control.disabled = true; });
  }
  function unlockEditor() {
    locked = false;
    lockedControls.forEach(control => { control.disabled = false; });
    lockedControls = [];
    updateStylePreviewControls();
  }
  function beginStyleChoice(source) {
    if (locked || styleChoosing || (styleDirty && !window.confirm('Replace the current USS draft? Copy its text first if you need to keep it.'))) return;
    discardCurrentDraftOnAttach = styleDirty;
    persistStyleDraft();
    styleChoosing = true; uss.disabled = true;
    document.querySelector('#chooseStyle').disabled = true;
    document.querySelector('#saveStyle').disabled = true;
    updateStylePreviewControls();
    styleFeedback.hidden = true;
    if (source) {
      linkedChoiceLocked = true;
      lockEditor();
    }
    vscode.postMessage(source ? { type: 'chooseLinkedStyle', source, version } : { type: 'chooseStyle' });
  }
  function endStyleChoice() {
    styleChoosing = false;
    if (linkedChoiceLocked) { linkedChoiceLocked = false; unlockEditor(); }
    uss.disabled = styleLocked;
    document.querySelector('#chooseStyle').disabled = false;
    document.querySelector('#saveStyle').disabled = styleLocked || styleConflict || !styleDirty;
    updateStylePreviewControls();
  }
  function updateLinkedStyles() {
    const refs = !isPortableLayout() ? [...new Set([...documentXml.documentElement.children]
      .filter(node => node.localName === 'Style' && (!node.namespaceURI || node.namespaceURI === 'UnityEngine.UIElements'))
      .map(node => node.getAttribute('src'))
      .filter(source => source && source.length <= 256 && /\.uss$/i.test(source)))].slice(0, 16) : [];
    linkedStyles.hidden = useLinkedStyle.hidden = !refs.length;
    if (refs.length === linkedReferences.length && refs.every((value, index) => value === linkedReferences[index])) return;
    if (linkedStack.length || stackRequest) {
      linkedStack = [];
      linkedStyleGraph = [];
      linkedCascadeCache = undefined;
      stackRequest = undefined;
      styleFeedback.hidden = true;
      invalidateBackgroundPreviews();
    }
    const previous = linkedStyles.value;
    linkedReferences = refs;
    linkedStyles.replaceChildren(...refs.map(source => {
      const option = document.createElement('option');
      option.value = source;
      option.textContent = source;
      return option;
    }));
    if (refs.includes(previous)) linkedStyles.value = previous;
  }
  function updateStylePreviewControls() {
    linkedStyles.disabled = useLinkedStyle.disabled = styleChoosing || locked;
    previewLinkedStack.hidden = !linkedReferences.length;
    previewLinkedStack.disabled = styleChoosing || locked || Boolean(stackRequest);
    previewLinkedStack.textContent = stackRequest ? 'Loading styles…' : linkedStack.length ? 'Refresh cascade' : 'Preview cascade';
    clearLinkedStack.hidden = !linkedStack.length;
    clearLinkedStack.disabled = styleChoosing || locked;
  }
  function toolkitElementName(type, context) {
    const namespace = 'UnityEngine.UIElements';
    const prefix = context.lookupPrefix(namespace);
    if (prefix) return `${prefix}:${type}`;
    if (context.lookupNamespaceURI(null) === namespace || context.namespaceURI === namespace) return type;
    const root = documentXml.documentElement;
    const available = value => {
      for (let node = context; node; node = node.parentElement) {
        const bound = node.lookupNamespaceURI(value);
        if (bound !== null && bound !== namespace) return false;
        if (node === root) break;
      }
      return true;
    };
    let candidate = 'ui', suffix = 1;
    while (!available(candidate)) candidate = `gregUi${suffix++}`;
    root.setAttributeNS('http://www.w3.org/2000/xmlns/', `xmlns:${candidate}`, namespace);
    return `${candidate}:${type}`;
  }
  function validToolkitPlacement(parent, childName, childNamespace) {
    const toolkitNamespace = 'UnityEngine.UIElements';
    if (parent?.namespaceURI === toolkitNamespace && parent.localName === 'AttributeOverrides') return false;
    if (childNamespace === toolkitNamespace && childName === 'AttributeOverrides') return parent?.namespaceURI === toolkitNamespace && parent.localName === 'Instance';
    if (parent?.namespaceURI === toolkitNamespace && parent.localName === 'Columns') {
      return childNamespace === toolkitNamespace && childName === 'Column';
    }
    if (childNamespace !== toolkitNamespace) return true;
    if (childName === 'Template') return parent === documentXml.documentElement;
    if (childName === 'Columns') return parent?.namespaceURI === toolkitNamespace && ['MultiColumnListView', 'MultiColumnTreeView'].includes(parent.localName);
    if (childName === 'Column') return parent?.namespaceURI === toolkitNamespace && parent.localName === 'Columns';
    return true;
  }
  function canAcceptBlock(parent, tag, isToolkit = false) {
    if (!parent || !documentXml?.documentElement.contains(parent)) return false;
    const type = tag.slice(tag.lastIndexOf(':') + 1);
    const candidateNamespace = isToolkit ? 'UnityEngine.UIElements' : namespaceFor(tag, parent)?.namespace;
    if (candidateNamespace === undefined || candidateNamespace === null) return false;
    if (isPortableLayout()) {
      const system = documentXml.documentElement.getAttribute('data-gregui-system');
      if (system === 'imgui') {
        return validImguiPlacement(parent, type);
      }
      if (parent === documentXml.documentElement) return true;
      const containers = system === 'imgui'
        ? ['VerticalGroup', 'HorizontalGroup', 'Area', 'ScrollView', 'Window']
        : ['Canvas', 'Panel', 'HorizontalLayout', 'VerticalLayout', 'GridLayout', 'ScrollView'];
      return containers.includes(parent.localName);
    }
    if (parent.namespaceURI === 'UnityEngine.UIElements' && parent.localName === 'AttributeOverrides') return false;
    if (parent.namespaceURI === 'UnityEngine.UIElements' && parent.localName === 'Columns') return candidateNamespace === 'UnityEngine.UIElements' && type === 'Column';
    if (parent !== documentXml.documentElement && parent.namespaceURI === 'UnityEngine.UIElements' && leafControls.has(parent.localName)) return false;
    if (candidateNamespace !== 'UnityEngine.UIElements') return true;
    if (type === 'Template') return parent === documentXml.documentElement;
    if (type === 'AttributeOverrides') return parent.namespaceURI === 'UnityEngine.UIElements' && parent.localName === 'Instance';
    if (type === 'Columns') return parent.namespaceURI === 'UnityEngine.UIElements' && ['MultiColumnListView', 'MultiColumnTreeView'].includes(parent.localName);
    if (type === 'Column') return parent.namespaceURI === 'UnityEngine.UIElements' && parent.localName === 'Columns';
    return validToolkitPlacement(parent, type, candidateNamespace);
  }
  function uniqueElementValue(parent, elementName, attribute, baseValue) {
    const used = new Set([...parent.children].filter(node => node.namespaceURI === 'UnityEngine.UIElements' && node.localName === elementName).map(node => node.getAttribute(attribute)));
    let value = baseValue, suffix = 2;
    while (used.has(value)) value = `${baseValue}${suffix++}`;
    return value;
  }
  function clearDropTargets() {
    document.querySelectorAll('.drop-target').forEach(element => {
      element.classList.remove('drop-target');
      delete element.dataset.dropPosition;
    });
  }
  function markDropTarget(element, event, effect, position = 'inside') {
    clearDropTargets();
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = effect;
    element.classList.add('drop-target');
    element.dataset.dropPosition = position;
  }

  function pushUndo(entry) {
    undo.push(entry);
    if (undo.length > 20) undo.shift();
    redo = [];
  }
  function checkpoint() { if (documentXml) pushUndo(serialize()); }
  function discardStylesheetHistory() {
    undo = undo.filter(entry => typeof entry === 'string');
    redo = redo.filter(entry => typeof entry === 'string');
  }
  function changed() {
    layoutRevision++;
    pendingValidationRequest = null;
    status.title = '';
    if (!withinLimits(documentXml)) {
      if (undo.length) documentXml = parse(undo.pop());
      selected = elements().find(node => node.localName !== 'Style') || documentXml?.documentElement || null;
      status.textContent = 'Change exceeds the builder limits; it was reverted';
      render();
      return false;
    }
    render();
    status.textContent = 'Unsaved changes';
    return true;
  }
  function namespaceFor(name, context) {
    if (isPortableLayout()) return { qualifiedName: name, namespace: '' };
    const colon = name.indexOf(':');
    const inheritedPrefix = context.namespaceURI ? context.lookupPrefix(context.namespaceURI) : null;
    const prefix = colon < 0 ? (context.prefix || inheritedPrefix || '') : name.slice(0, colon);
    const localName = colon < 0 ? name : name.slice(colon + 1);
    const namespace = prefix ? context.lookupNamespaceURI(prefix) : (context.lookupNamespaceURI(null) || context.namespaceURI);
    return namespace ? { qualifiedName: prefix ? `${prefix}:${localName}` : localName, namespace } : null;
  }
  function withinLimits(doc) {
    if (!doc) return false;
    let count = 0;
    let totalText = 0;
    const portable = isPortableLayout();
    const visit = (node, depth) => {
      const attrs = [...node.attributes];
      const stackAttr = portable ? attrs.find(attr => attr.name === 'data-gregui-components') : null;
      const userAttrs = stackAttr ? attrs.filter(attr => attr !== stackAttr) : attrs;
      const customAttrs = portable ? userAttrs.filter(attr => !['name', 'text', 'value', 'class', 'style'].includes(attr.name)) : [];
      const componentStack = stackAttr ? decodeComponentStack(stackAttr.value, doc.documentElement.getAttribute('data-gregui-system') || 'ugui') : null;
      if (depth > 64 || ++count > 2_000 || userAttrs.length > (portable ? 133 : 128) || (portable && customAttrs.length > 128) || userAttrs.some(attr => attr.value.length > (portable ? 4_096 : 16_384)) || stackAttr && !componentStack) return false;
      if (portable) {
        totalText += node.localName.length + userAttrs.reduce((size, attr) => size + attr.name.length + attr.value.length, 0) + (componentStack?.textSize || 0);
        if (totalText > 256_000) return false;
      }
      if ([...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.length > 65_536)) return false;
      return [...node.children].every(child => visit(child, depth + 1));
    };
    const withinTree = portable
      ? elements(doc).every(node => visit(node, 1))
      : visit(doc.documentElement, 0);
    return withinTree && serialize(doc).length <= 512_000;
  }
  function decodeComponentStack(text, system) {
    let components;
    try { components = JSON.parse(text); } catch { return null; }
    if (!Array.isArray(components) || components.length > 64 || system === 'imgui' && components.length) return null;
    let textSize = 0;
    for (const component of components) {
      if (!component || typeof component !== 'object' || Array.isArray(component) || Object.keys(component).some(key => !['type', 'attributes'].includes(key))
        || typeof component.type !== 'string' || component.type.length > 256 || !/^[A-Za-z_][\w.]*$/.test(component.type)) return null;
      const attributes = component.attributes === undefined ? {} : component.attributes;
      if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes) || Object.keys(attributes).length > 128) return null;
      textSize += component.type.length;
      for (const [key, value] of Object.entries(attributes)) {
        if (!/^[A-Za-z_][\w.-]*$/.test(key) || typeof value !== 'string' || value.length > 4_096) return null;
        textSize += key.length + value.length;
      }
    }
    return { components, textSize };
  }
  function parse(text) {
    if (typeof text !== 'string' || text.length > 512_000) return null;
    if (text.trimStart().startsWith('{')) {
      if (!isPortableLayout()) return null;
      let data;
      try { data = JSON.parse(text); } catch { return null; }
      const ownKeys = (value, allowed) => Object.keys(value).every(key => allowed.has(key));
      if (!data || !ownKeys(data, new Set(['format', 'system', 'nodes'])) || data.format !== 'gregui-layout-v1' || !['ugui', 'imgui'].includes(data.system) || !Array.isArray(data.nodes) || data.nodes.length > 2_000) return null;
      const doc = document.implementation.createDocument('', 'UXML');
      const root = doc.documentElement;
      root.setAttribute('data-gregui-format', 'gregui-layout-v1');
      root.setAttribute('data-gregui-system', data.system);
      let count = 0;
      let totalText = 0;
      const createNode = (input, depth) => {
        if (!input || typeof input !== 'object' || Array.isArray(input) || !ownKeys(input, new Set(['type', 'name', 'text', 'value', 'className', 'style', 'attributes', 'components', 'children'])) || depth > 64 || ++count > 2_000 || typeof input.type !== 'string' || !/^[A-Za-z_][\w.-]*$/.test(input.type) || !Array.isArray(input.children) || input.children.length > 2_000) throw new Error('Invalid layout node');
        const node = doc.createElement(input.type);
        totalText += input.type.length;
        for (const [key, attr] of [['name', 'name'], ['text', 'text'], ['value', 'value'], ['className', 'class'], ['style', 'style']]) {
          if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key].length > 4_096)) throw new Error(`Invalid ${key}`);
          if (typeof input[key] === 'string') totalText += input[key].length + attr.length;
        }
        for (const [key, attr] of [['name', 'name'], ['text', 'text'], ['value', 'value'], ['className', 'class'], ['style', 'style']]) if (Object.hasOwn(input, key)) node.setAttribute(attr, input[key]);
        if (input.attributes !== undefined) {
          if (!input.attributes || typeof input.attributes !== 'object' || Array.isArray(input.attributes) || Object.keys(input.attributes).length > 128) throw new Error('Invalid attributes');
          for (const [key, value] of Object.entries(input.attributes)) {
            if (!/^[A-Za-z_][\w.-]*$/.test(key) || ['name', 'text', 'value', 'class', 'style', 'data-gregui-components'].includes(key) || typeof value !== 'string' || value.length > 4_096) throw new Error('Invalid attribute');
            totalText += key.length + value.length;
            node.setAttribute(key, value);
          }
        }
        if (input.components !== undefined) {
          if (!Array.isArray(input.components) || input.components.length > 64 || data.system === 'imgui' && input.components.length > 0) throw new Error('Invalid component stack for the selected UI system');
          const components = input.components.map(component => {
            if (!component || typeof component !== 'object' || Array.isArray(component) || !ownKeys(component, new Set(['type', 'attributes'])) || typeof component.type !== 'string' || component.type.length > 256 || !/^[A-Za-z_][\w.]*$/.test(component.type)) throw new Error('Invalid component type');
            const attributes = component.attributes === undefined ? {} : component.attributes;
            if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes) || Object.keys(attributes).length > 128) throw new Error('Invalid component attributes');
            for (const [key, value] of Object.entries(attributes)) {
              if (!/^[A-Za-z_][\w.-]*$/.test(key) || typeof value !== 'string' || value.length > 4_096) throw new Error('Invalid component attribute');
              totalText += key.length + value.length;
            }
            totalText += component.type.length;
            if (totalText > 256_000) throw new Error('Layout text exceeds the portable format limit');
            return { type: component.type, attributes };
          });
          if (components.length) node.setAttribute('data-gregui-components', JSON.stringify(components));
        }
        if (totalText > 256_000) throw new Error('Layout text exceeds the portable format limit');
        for (const child of input.children) node.append(createNode(child, depth + 1));
        return node;
      };
      try { for (const input of data.nodes) root.append(createNode(input, 1)); } catch { return null; }
      if (JSON.stringify({ format: 'gregui-layout-v1', system: data.system, nodes: [...root.children].map(portableNode) }, null, 2).length + 1 > 512_000) return null;
      return doc;
    }
    if (isPortableLayout() || /<!DOCTYPE/i.test(text)) return null;
    const parsed = new DOMParser().parseFromString(text, 'application/xml');
    if (parsed.querySelector('parsererror') || !parsed.documentElement || parsed.documentElement.localName !== 'UXML') return null;
    let count = 0;
    const check = (node, depth) => {
      if (depth > 64 || ++count > 2_000 || node.attributes.length > 128 || [...node.attributes].some(attr => attr.value.length > 16_384)) return false;
      if ([...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.length > 65_536)) return false;
      return [...node.children].every(child => check(child, depth + 1));
    };
    if (!check(parsed.documentElement, 0) || new XMLSerializer().serializeToString(parsed).length > 512_000) return null;
    return parsed;
  }
  function canMoveHierarchyNode(moving, targetParent, before) {
    const root = documentXml?.documentElement;
    if (!root || !moving || moving === root || !root.contains(moving) || !targetParent
      || !root.contains(targetParent) || moving.contains(targetParent) || before === moving) return false;
    if (isPortableLayout()) {
      if (root.getAttribute('data-gregui-system') === 'imgui') return validImguiPlacement(targetParent, moving.localName, moving);
      if (targetParent === moving.parentElement) return true;
      if (moving.localName === 'Canvas') return false;
      if (targetParent === root && root.children.length === 1 && root.firstElementChild.localName === 'Canvas') return false;
      return canAcceptBlock(targetParent, moving.tagName);
    }
    if (targetParent.localName === 'Style' || moving.localName === 'Style'
      || !validToolkitPlacement(targetParent, moving.localName, moving.namespaceURI)) return false;
    if (targetParent === moving.parentElement) return true;
    if (targetParent.namespaceURI === 'UnityEngine.UIElements' && leafControls.has(targetParent.localName)) return false;
    if (moving.namespaceURI !== 'UnityEngine.UIElements') return true;
    if (moving.localName === 'Columns' && [...targetParent.children].some(child => child.namespaceURI === moving.namespaceURI && child.localName === 'Columns')) return false;
    return (targetParent.localName !== 'TabView' || targetParent.namespaceURI !== moving.namespaceURI || moving.localName === 'Tab')
      && (moving.localName !== 'Tab' || targetParent.namespaceURI === moving.namespaceURI && targetParent.localName === 'TabView');
  }
  function hierarchyDrop(row, target, event) {
    const moving = draggingNode;
    const bounds = row.getBoundingClientRect();
    const fraction = bounds.height ? (event.clientY - bounds.top) / bounds.height : 0;
    const root = documentXml.documentElement;
    if (target === root || fraction >= 0.25 && fraction < 0.75) {
      if (canMoveHierarchyNode(moving, target, null)) return { parent: target, before: null, position: 'inside' };
      if (target === root) return null;
    }
    const after = fraction >= 0.5;
    const before = after ? target.nextSibling : target;
    const parent = target.parentElement;
    return canMoveHierarchyNode(moving, parent, before) ? { parent, before, position: after ? 'after' : 'before' } : null;
  }
  function moveHierarchyNode(moving, destination) {
    const { parent, before } = destination;
    const oldParent = moving.parentElement;
    const oldNext = moving.nextSibling;
    if (parent === oldParent && before === oldNext) return;
    parent.insertBefore(moving, before);
    let fits;
    try {
      fits = withinLimits(documentXml);
    } finally {
      oldParent.insertBefore(moving, oldNext);
    }
    if (!fits) {
      status.textContent = 'This move would exceed the layout limits';
      return;
    }
    checkpoint();
    parent.insertBefore(moving, before);
    selected = moving;
    changed();
  }
  function drawTree(parent, node, path) {
    const row = document.createElement('button');
    row.className = `node${node === selected ? ' selected' : ''}`;
    row.style.setProperty('--depth', String(path.length));
    const caption = node === documentXml.documentElement ? 'Document root' : label(node);
    const primary = document.createElement('span');
    primary.textContent = caption;
    row.append(primary);
    if (caption !== node.localName) {
      const kind = document.createElement('small');
      kind.textContent = node.localName;
      row.append(kind);
    }
    row.title = `${caption} · ${node.tagName}`;
    row.disabled = locked;
    row.onclick = () => { if (locked) return; selected = node; render(); };
    row.draggable = path.length > 0 && !locked;
    row.ondragstart = event => {
      if (locked || draggingPaletteTag || !documentXml?.documentElement.contains(node)) { event.preventDefault(); draggingNode = null; return; }
      draggingNode = node;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', 'gregui-hierarchy');
    };
    row.ondragend = () => { draggingNode = null; draggingPaletteTag = ''; clearDropTargets(); };
    row.ondragover = event => {
      if (locked) return;
      if (draggingPaletteTag && canAcceptBlock(node, draggingPaletteTag, !isPortableLayout())) markDropTarget(row, event, 'copy');
      else if (draggingNode) {
        const destination = hierarchyDrop(row, node, event);
        if (destination) markDropTarget(row, event, 'move', destination.position);
        else clearDropTargets();
      }
    };
    row.ondragleave = event => { if (!row.contains(event.relatedTarget)) row.classList.remove('drop-target'); };
    row.ondrop = event => {
      clearDropTargets();
      if (locked) return;
      if (draggingPaletteTag) {
        if (!canAcceptBlock(node, draggingPaletteTag, !isPortableLayout())) return;
        event.preventDefault(); selected = node; const tag = draggingPaletteTag; draggingPaletteTag = ''; addBlock(tag, !isPortableLayout()); return;
      }
      const moving = draggingNode;
      if (!moving) return;
      event.preventDefault(); event.stopPropagation();
      const destination = hierarchyDrop(row, node, event);
      draggingNode = null;
      if (destination) moveHierarchyNode(moving, destination);
    };
    parent.append(row);
    [...node.children].filter(child => child.localName !== 'Style').forEach((child, index) => drawTree(parent, child, [...path, index]));
  }
  let remainingAssetRender = 0, assetRenderLimited = false;
  function reserveAssetPaint(asset) {
    if (!asset) return false;
    if (remainingAssetRender < asset.length) {
      assetRenderLimited = true;
      return false;
    }
    remainingAssetRender -= asset.length;
    return true;
  }

  function previewAsset(item, pngLimit = 700_000) {
    try {
      if (typeof item?.data === 'string' && item.data.length <= pngLimit
        && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(item.data)) return item.data;
      if (typeof item?.svg === 'string' && item.svg.length <= 24 * 1024) return svgPreviewData(item.svg);
    } catch {
      // Failed conversions leave the image unpainted.
    }
  }

  function validPreviewLinks(links, limit) {
    return Array.isArray(links) && links.length <= 16 && [...links].every(link =>
      typeof link?.source === 'string' && link.source.length <= 256 && Number.isSafeInteger(link.index)
      && link.index >= 0 && link.index < limit);
  }

  function parsePreviewStyles({ stylesheets, assets }) {
    let styleBytes = 256_000, assetSize = 1_400_000;
    if (!Array.isArray(assets) || assets.length > 16 || [...assets].some(item => {
      if (typeof item?.data === 'string' && item.svg === undefined && item.data.length <= 700_000) return (assetSize -= item.data.length) < 0;
      if (typeof item?.svg === 'string' && item.data === undefined && item.svg.length <= 24 * 1024) return (assetSize -= item.svg.length) < 0;
      return true;
    }) || !Array.isArray(stylesheets) || stylesheets.length > 16 || [...stylesheets].some(sheet =>
      typeof sheet?.text !== 'string' || (styleBytes -= sheet.text.length) < 0
      || !validPreviewLinks(sheet.assets, assets.length) || !validPreviewLinks(sheet.imports, stylesheets.length))) return null;
    const previews = assets.map(item => previewAsset(item));
    const imageLinks = links => new Map(links.map(link => [link.source, previews[link.index]]));
    const graph = stylesheets.map(sheet => {
      const backgroundAssets = imageLinks(sheet.assets);
      const rules = window.GregUiStyles.parse(sheet.text, previewStyles);
      for (const rule of rules) {
        rule.previewBackground = false;
        rule.backgroundAssets = backgroundAssets;
      }
      return { rules, imports: sheet.imports.map(link => link.index), importLinks: sheet.imports, backgroundAssets,
        missingImports: window.GregUiStyles.stylesheetReferences(sheet.text).imports.some(source =>
          !sheet.imports.some(link => link.source === source)) || rules.length >= window.GregUiStyles.ruleLimit };
    });
    return { graph, imageLinks, imageCount: previews.filter(Boolean).length };
  }

  function cascadeRules(text = uss.value, attachedRules = stylesheetRules) {
    if (!linkedStack.length) return isThemeStylesheet(styleFileUri)
      ? attachedRules.map(rule => ({ ...rule, themeBackground: true })) : attachedRules;
    const activeDraft = text === uss.value && attachedRules === stylesheetRules;
    if (activeDraft && linkedCascadeCache?.revision === stylesheetRevision) return linkedCascadeCache.rules;
    let missingImports = false;
    const graph = linkedStyleGraph.map(sheet => {
      if (sheet.uri !== styleFileUri) return sheet;
      const available = new Map(sheet.importLinks.map(link => [link.source, link.index]));
      const imports = [];
      const references = window.GregUiStyles.stylesheetReferences(text);
      for (const reference of references.imports) {
        const index = available.get(reference);
        if (index === undefined) missingImports = true;
        else imports.push(index);
      }
      missingImports ||= references.limited;
      return { rules: attachedRules.map(rule => ({ ...rule, backgroundAssets: sheet.backgroundAssets, themeBackground: isThemeStylesheet(sheet.uri) })), imports };
    });
    const layers = linkedStack.map(root => window.GregUiStyles.flattenImports(graph, root.index));
    const rules = window.GregUiStyles.compose(layers);
    if (activeDraft) linkedCascadeCache = { revision: stylesheetRevision, rules, missingImports, limited: layers.some(layer => layer.limited) };
    return rules;
  }

  function toolkitLink(node, type) {
    return node.localName === type && (!node.namespaceURI || node.namespaceURI === 'UnityEngine.UIElements');
  }
  function templateDeclarations(root) {
    const declarations = new Map();
    for (const child of root.children) {
      if (!toolkitLink(child, 'Template')) continue;
      const name = child.getAttribute('name');
      const src = child.getAttribute('src');
      if (name && src && !declarations.has(name)) declarations.set(name, src);
    }
    return declarations;
  }
  function templateStyles(root, file) {
    const sheets = [];
    if (!file?.styles.size) return sheets;
    const added = new Set();
    for (const child of root.children) {
      if (!toolkitLink(child, 'Style')) continue;
      const stylesheet = file.styles.get(child.getAttribute('src'));
      if (stylesheet?.length && !added.has(stylesheet)) {
        sheets.push(stylesheet);
        added.add(stylesheet);
      }
    }
    return sheets;
  }
  function templateOverrides(instance) {
    const targets = new Map();
    for (const child of instance.children) {
      if (!toolkitLink(child, 'AttributeOverrides')) continue;
      const name = child.getAttribute('element-name');
      if (!name) continue;
      const attributes = targets.get(name) || new Map();
      for (const attr of child.attributes) {
        if (!attr.namespaceURI && /^[A-Za-z_][\w.-]*$/.test(attr.name) && !['class', 'name', 'style', 'element-name', 'xmlns'].includes(attr.name)
          && !attributes.has(attr.name)) attributes.set(attr.name, attr.value);
      }
      targets.set(name, attributes);
    }
    return targets;
  }
  function resolveInstance(node, context) {
    const owner = templateFiles[context?.index ?? 0];
    const declarations = context ? owner?.declarations : currentTemplateDeclarations;
    const reference = declarations?.get(node.getAttribute('template'));
    const index = owner?.links.get(reference);
    const file = templateFiles[index];
    const trail = context?.trail || [0];
    if (!file?.root || trail.includes(index) || trail.length > 6
      || templateBudget.characters < file.length || templateBudget.nodes < file.count) {
      templateBudget.incomplete = true;
      return null;
    }
    templateBudget.characters -= file.length;
    templateBudget.nodes -= file.count;
    const root = file.root.cloneNode(true);
    const overrides = [templateOverrides(node), ...(context?.overrides || [])];
    for (const element of root.querySelectorAll('[name]')) {
      if (toolkitLink(element, 'Template') || toolkitLink(element, 'Style') || toolkitLink(element, 'AttributeOverrides')) continue;
      for (const scope of overrides) {
        const attributes = scope.get(element.getAttribute('name'));
        if (!attributes) continue;
        for (const [name, value] of attributes) {
          templateBudget.characters -= name.length + value.length;
          if (templateBudget.characters < 0) { templateBudget.incomplete = true; return null; }
          if (name === previewImageAttribute(element)) templateAssetOverrides.add(element);
          element.setAttribute(name, value);
        }
      }
    }
    return { root, context: { index, overrides, trail: [...trail, index] } };
  }
  let currentTemplateDeclarations = new Map(), templateSlots = new WeakMap(), templateAssetOverrides = new WeakSet();
  function paintImguiStyle(node, control) {
    const size = /^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/i.exec(node.getAttribute('guiFontSize') || '');
    const pixels = size ? Math.round(Number(size[1])) : 0;
    const font = node.getAttribute('guiFontStyle');
    const color = node.getAttribute('guiTextColor') || '';
    const align = node.getAttribute('guiAlignment');
    const wrap = node.getAttribute('guiWordWrap');
    const labels = control.querySelectorAll('.preview-label,.preview-native-button,.preview-input,.preview-choice span');
    for (const label of labels) {
      if (pixels >= 1 && pixels <= 512) label.style.fontSize = `calc(${pixels} * var(--greg-imgui-unit, 1px))`;
      if (imguiFontStyles.includes(font)) {
        label.style.fontStyle = ['Italic', 'BoldAndItalic'].includes(font) ? 'italic' : 'normal';
        label.style.fontWeight = ['Bold', 'BoldAndItalic'].includes(font) ? '700' : '400';
      }
      if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) label.style.color = color;
      if (imguiTextAnchors.includes(align)) {
        label.style.textAlign = align.endsWith('Center') ? 'center' : align.endsWith('Right') ? 'right' : 'left';
        if (label.classList.contains('preview-label')) {
          label.style.width = '100%';
          label.style.alignSelf = align.startsWith('Upper') ? 'start' : align.startsWith('Lower') ? 'end' : 'center';
        }
      }
      if (imguiBaseType(node.localName) !== 'PasswordField' && (wrap === 'true' || wrap === 'false')) {
        if (label.tagName === 'TEXTAREA') {
          label.wrap = wrap === 'true' ? 'soft' : 'off';
          label.style.whiteSpace = wrap === 'true' ? 'pre-wrap' : 'pre';
        } else label.style.whiteSpace = wrap === 'true' ? 'pre-wrap' : 'nowrap';
      }
    }
  }
  function toolkitAxes(box) {
    const host = box.offsetParent;
    if (!host) return null;
    const computed = getComputedStyle(box);
    const rect = box.getBoundingClientRect();
    const number = (value, fallback = 0, parent = 0) => {
      const parsed = Number.parseFloat(value);
      if (!Number.isFinite(parsed)) return fallback;
      return value.endsWith('%') ? parsed * parent / 100 : parsed;
    };
    return [
      { startName: 'left', endName: 'right', sizeName: 'width', start: box.style.left, end: box.style.right, dimension: box.style.width,
        size: rect.width, parent: host.clientWidth, offset: box.offsetLeft - number(computed.marginLeft, 0, host.clientWidth),
        minimum: number(computed.minWidth, 0, host.clientWidth), maximum: number(computed.maxWidth, 100_000, host.clientWidth) },
      { startName: 'top', endName: 'bottom', sizeName: 'height', start: box.style.top, end: box.style.bottom, dimension: box.style.height,
        size: rect.height, parent: host.clientHeight, offset: box.offsetTop - number(computed.marginTop, 0, host.clientWidth),
        minimum: number(computed.minHeight, 0, host.clientHeight), maximum: number(computed.maxHeight, 100_000, host.clientHeight) },
    ];
  }

  function runtimeGeometrySelector(node) {
    const root = documentXml.documentElement;
    const name = node.getAttribute('name');
    const safeName = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/;
    if (!safeName.test(name || '')) return '';
    const anchors = styleLinkedSource.endsWith('/Workspace.uss')
      ? ['hub-body', 'hub-brand', 'greg-hud'] : ['main-menu', 'pause-menu', 'onboarding'];
    let anchor = node;
    while (anchor && anchor !== root && !anchors.includes(anchor.getAttribute('name'))) anchor = anchor.parentElement;
    if (!anchor || anchor === root) return '';
    const anchorName = anchor.getAttribute('name');
    const matches = [...root.querySelectorAll('[name]')];
    if (matches.filter(candidate => candidate.getAttribute('name') === anchorName).length !== 1) return '';
    if (anchor === node) return `#${name}`;
    if (matches.filter(candidate => anchor.contains(candidate) && candidate.getAttribute('name') === name).length !== 1)
      return '';
    return `#${anchorName} #${name}`;
  }

  function commitToolkitGeometry(node, changes, focusId = '') {
    if (!changes.size) return;
    if (!runtimeScreen) {
      checkpoint();
      writeInlineStyles(node, changes);
      pendingRectGripFocusId = focusId;
      changed();
      return;
    }

    if (styleLocked || styleChoosing || styleConflict || linkedReferences.length !== 1 ||
        styleLinkedSource !== linkedReferences[0] ||
        !runtimeStylesheet.test(styleLinkedSource)) {
      status.textContent = 'Open the layout’s linked GregCore USS to move or resize this block';
      return;
    }
    if (node.hasAttribute('style')) {
      status.textContent = 'Move this block’s inline style to USS before editing its GregCore geometry';
      return;
    }
    const selector = runtimeGeometrySelector(node);
    if (!selector) {
      status.textContent = 'Use a uniquely named block within the GregCore screen before editing its USS geometry';
      return;
    }
    const before = uss.value;
    const references = window.GregUiStyles.stylesheetReferences(before);
    if (references.limited || references.imports.length &&
        (!linkedStack.length || linkedPreviewLimited || linkedCascadeCache?.missingImports || linkedCascadeCache?.limited ||
          linkedStyleGraph.some(sheet => sheet.missingImports))) {
      status.textContent = 'Load a complete linked USS cascade before editing geometry in a stylesheet with imports';
      return;
    }
    const after = window.GregUiStyles.updateGeometryRule(before, selector, changes);
    if (after === null) {
      status.textContent = 'Check the USS syntax and size before editing geometry on the canvas';
      return;
    }
    if (after === before) return;

    const rules = window.GregUiStyles.parse(after, previewStyles);
    const preview = window.GregUiStyles.values(node, cascadeRules(after, rules), new Map(), { work: 0, exceeded: false });
    if ([...changes].some(([property, value]) => !preview.some(entry => entry.property === property && entry.value === value))) {
      status.textContent = 'A more specific rule overrides this geometry. Edit its declarations in USS.';
      return;
    }
    pushUndo({ generation: styleGeneration, before, after });
    pendingRectGripFocusId = focusId;
    applyStylesheetDraft(after, rules);
    status.textContent = 'Geometry updated in USS · use Save USS to keep it';
  }

  function beginToolkitGesture(event, node, box, resizing) {
    if (locked || event.button !== 0 || event.isPrimary === false || activeRectGesture) return;
    const axes = toolkitAxes(box);
    if (!axes || axes.some(axis => axis.parent <= 0) || !isBalancedStyleList(node.getAttribute('style') || '')) return;
    const origin = box.style.cssText;
    const startDocument = documentXml, startRevision = layoutRevision, startVersion = version;
    const gesture = { cancel: cleanup };
    const valid = () => activeRectGesture === gesture && !locked && documentXml === startDocument
      && layoutRevision === startRevision && version === startVersion && selected === node && box.isConnected;
    const edits = pointer => toolkitGeometryDelta(axes, pointer.clientX - event.clientX, pointer.clientY - event.clientY, resizing);
    let started = false;
    function cleanup() {
      if (activeRectGesture === gesture) activeRectGesture = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancel);
      box.removeEventListener('lostpointercapture', cancel);
      box.style.cssText = origin;
      if (box.hasPointerCapture?.(event.pointerId)) { try { box.releasePointerCapture(event.pointerId); } catch {} }
    }
    function cancel(pointer) { if (pointer.pointerId === event.pointerId) cleanup(); }
    function move(pointer) {
      if (pointer.pointerId !== event.pointerId) return;
      if (!valid() || (pointer.buttons & 1) === 0) { cleanup(); return; }
      if (!started && Math.hypot(pointer.clientX - event.clientX, pointer.clientY - event.clientY) < 3) return;
      started = true;
      pointer.preventDefault();
      box.style.cssText = origin;
      for (const [property, value] of edits(pointer)) box.style.setProperty(property, value);
    }
    function finish(pointer) {
      if (pointer.pointerId !== event.pointerId || (pointer.buttons & 1) !== 0) return;
      const commit = valid() && started;
      cleanup();
      if (!commit) return;
      commitToolkitGeometry(node, edits(pointer));
    }
    activeRectGesture = gesture;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
    box.addEventListener('lostpointercapture', cancel);
    try { box.setPointerCapture(event.pointerId); } catch { /* Window listeners also handle release. */ }
  }

  function block(parent, node, templateContext = null) {
    const tag = node.localName.toLowerCase();
    const previewId = String(++previewNodeCounter);
    const box = document.createElement('div');
    box.className = `preview-block block-${tag}${node === selected ? ' selected' : ''}`;
    box.setAttribute('role', 'button');
    box.setAttribute('aria-label', `Select ${node.localName} block`);
    box.setAttribute('aria-pressed', String(node === selected));
    box.tabIndex = 0;
    box.dataset.previewId = previewId;
    if (!templateContext) box.ondragover = event => {
      if (locked || !draggingPaletteTag) return;
      if (canAcceptBlock(node, draggingPaletteTag, !isPortableLayout())) markDropTarget(box, event, 'copy');
      else { clearDropTargets(); event.stopPropagation(); }
    };
    if (!templateContext) box.ondragleave = event => { if (!box.contains(event.relatedTarget)) box.classList.remove('drop-target'); };
    if (!templateContext) box.ondrop = event => {
      box.classList.remove('drop-target');
      if (locked || !draggingPaletteTag) return;
      if (!canAcceptBlock(node, draggingPaletteTag, !isPortableLayout())) { event.stopPropagation(); return; }
      event.preventDefault(); event.stopPropagation(); selected = node; const tag = draggingPaletteTag; draggingPaletteTag = ''; addBlock(tag, !isPortableLayout());
    };
    const directText = [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.textContent.trim()).filter(Boolean).join(' ');
    const portableUgui = isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'ugui';
    const flowImgui = isPortableLayout() && !portableUgui && !canvas.classList.contains('imgui-fixed-preview');
    if (portableUgui && node.getAttribute('data-gregui-active') === 'false') box.classList.add('ugui-inactive');
    const previewControl = createPreviewControl(document, node, isTrueAttribute, directText, isPortableLayout(), previewBudget, portableUgui);
    const sprite = portableUgui ? uguiImageSettings(node) : null;
    const imageSource = sprite?.reference || (!isPortableLayout() && !templateAssetOverrides.has(node) && previewImageSource(node));
    const imageData = imageSource && (themeArtworkFor(imageSource) ||
      (templateContext ? templateFiles[templateContext.index]?.assets.get(imageSource) : previewImages.get(imageSource)));
    if (reserveAssetPaint(imageData)) {
      const image = document.createElement('img');
      image.alt = '';
      image.src = imageData;
      image.draggable = false;
      if (sprite || node.localName === 'Image') {
        previewControl.classList.remove('preview-image-placeholder');
        previewControl.classList.add('preview-image-asset');
        const scale = node.getAttribute('scale-mode');
        image.style.objectFit = sprite?.fit || (scale === 'StretchToFill' ? 'fill' : scale === 'ScaleAndCrop' ? 'cover' : 'contain');
        previewControl.replaceChildren(image);
      } else {
        image.className = 'preview-button-icon';
        previewControl.querySelector('.preview-native-button')?.prepend(image);
      }
    }
    previewControl.setAttribute('aria-hidden', 'true');
    box.append(previewControl);
    if (node.hasAttribute('class')) box.dataset.unityClass = node.getAttribute('class');
    const instance = !isPortableLayout() && toolkitLink(node, 'Instance') && templateFiles.length ? resolveInstance(node, templateContext) : null;
    if (previewStyleBudget.attachments) {
      const attached = templateContext ? templateStyles(node, templateFiles[templateContext.index]) : [];
      if (instance) attached.push(...templateStyles(instance.root, templateFiles[instance.context.index]));
      if (attached.length) previewStyleBudget.attachments.set(node, [...new Set(attached)]);
    }
    const styles = stylesheetValues(node, templateContext ? templateFiles[templateContext.index]?.assets : previewImages);
    const styledControl = !isPortableLayout() || portableUgui ? previewControl.querySelector('.preview-native-button') : null;
    const styledInput = portableUgui && (isUguiInputType(node.localName) || node.localName === 'Dropdown') ? previewControl.querySelector('.preview-input') : null;
    const styledToggle = portableUgui && node.localName === 'Toggle' ? previewControl.querySelector('.preview-choice') : null;
    const toolkit = !isPortableLayout();
    const cleanToolkit = toolkit && canvas.classList.contains('toolkit-presentation');
    if (cleanToolkit && previewControl.querySelector('.preview-kind')) previewControl.hidden = true;
    const explicitBackground = new Set(styles.filter(style => previewBackgroundProperties.has(style.property)).map(style => style.property));
    for (const { property, value: authoredValue, previewBackground, backgroundAsset, themeBackground } of styles) {
      if (flowImgui && imguiLayoutTypes.has(node.localName) && imguiNativeSizeProperties.has(property)) continue;
      let value = authoredValue;
      if (portableUgui && property === 'font-size') {
        const pixels = /^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/i.exec(value);
        const size = pixels ? Math.round(Number(pixels[1])) : 0;
        if (size >= 1 && size <= 512) value = `${size}px`;
      }
      if (property === 'background-image' && toolkit) {
        const reference = window.GregUiStyles.backgroundReference(value);
        const supplied = themeArtworkFor(reference, themeBackground) || backgroundAsset;
        if (supplied) {
          if (reserveAssetPaint(supplied)) box.style.backgroundImage = `url("${supplied}")`;
        }
        else if (reference && previewBackground !== false) {
          if (backgroundRefs.size < 8) backgroundRefs.add(reference);
          const asset = previewBackgrounds.get(reference);
          if (reserveAssetPaint(asset)) box.style.backgroundImage = `url("${asset}")`;
        }
      } else if (toolkit && property === '-unity-background-scale-mode') {
        const size = unityBackgroundSizes.get(value);
        if (size) {
          if (!explicitBackground.has('background-size')) box.style.backgroundSize = size;
          if (!explicitBackground.has('background-position')) box.style.backgroundPosition = 'center';
          if (!explicitBackground.has('background-repeat')) box.style.backgroundRepeat = 'no-repeat';
        }
      } else if (toolkit && previewBackgroundProperties.has(property)) {
        box.style.setProperty(property, value);
      } else if (toolkitPositionProperties.has(property)) {
        const positionValue = toolkit && toolkitPositionValue(property, value);
        if (positionValue) box.style.setProperty(property, positionValue);
      } else if (property === 'display' && cleanToolkit && (value === 'none' || value === 'flex')) {
        box.style.display = value;
      } else if (styledControl && previewButtonPaint.has(property)) styledControl.style.setProperty(property, value);
      else if (cleanToolkit && (previewChildProperties.has(property) || property === 'align-self' || property === 'color')) {
        box.style.setProperty(property, value);
      } else if (styledInput && ['color', 'background-color', 'font-size'].includes(property)) styledInput.style.setProperty(property, value);
      else if (styledToggle && ['color', 'font-size'].includes(property)) styledToggle.style.setProperty(property, value);
      else if (property === 'color') previewControl.style.setProperty(property, value);
      else if (previewBoxProperties.has(property)) box.style.setProperty(property, value);
    }
    if (isPortableLayout() && !portableUgui && imguiStyledTypes.has(imguiBaseType(node.localName))) {
      paintImguiStyle(node, previewControl);
    }
    const rectValue = (name, fallback) => rectNumber(node, name) ?? fallback;
    const rectKeys = node.getAttribute('data-gregui-rect-mode') === 'offsets'
      ? ['data-gregui-anchor-min-x', 'data-gregui-anchor-min-y', 'data-gregui-anchor-max-x', 'data-gregui-anchor-max-y', 'data-gregui-pivot-x', 'data-gregui-pivot-y', 'data-gregui-offset-min-x', 'data-gregui-offset-min-y', 'data-gregui-offset-max-x', 'data-gregui-offset-max-y']
      : ['data-gregui-anchor-min-x', 'data-gregui-anchor-min-y', 'data-gregui-anchor-max-x', 'data-gregui-anchor-max-y', 'data-gregui-pivot-x', 'data-gregui-pivot-y', 'data-gregui-position-x', 'data-gregui-position-y', 'data-gregui-size-width', 'data-gregui-size-height'];
    const hasRectSettings = rectKeys.some(key => rectNumber(node, key) !== undefined);
    const rectSystem = isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'ugui';
    const fixedImguiSystem = isPortableLayout() && canvas.classList.contains('imgui-fixed-preview');
    if (flowImgui) paintImguiLayout(node, box);
    if (rectSystem && !hasRectSettings) box.style.position = 'relative';
    if (rectSystem && hasRectSettings) {
      const aminX = rectValue('data-gregui-anchor-min-x', 0.5), aminY = rectValue('data-gregui-anchor-min-y', 0.5);
      const amaxX = rectValue('data-gregui-anchor-max-x', 0.5), amaxY = rectValue('data-gregui-anchor-max-y', 0.5);
      const pivotX = rectValue('data-gregui-pivot-x', 0.5), pivotY = rectValue('data-gregui-pivot-y', 0.5);
      const mode = node.getAttribute('data-gregui-rect-mode') === 'offsets' ? 'offsets' : 'position-size';
      const width = mode === 'offsets'
        ? `calc(${(amaxX - aminX) * 100}% + ${rectValue('data-gregui-offset-max-x', 100 * (1 - pivotX)) - rectValue('data-gregui-offset-min-x', -100 * pivotX)}px)`
        : `calc(${(amaxX - aminX) * 100}% + ${rectValue('data-gregui-size-width', 100)}px)`;
      const height = mode === 'offsets'
        ? `calc(${(amaxY - aminY) * 100}% + ${rectValue('data-gregui-offset-max-y', 100 * (1 - pivotY)) - rectValue('data-gregui-offset-min-y', -100 * pivotY)}px)`
        : `calc(${(amaxY - aminY) * 100}% + ${rectValue('data-gregui-size-height', 100)}px)`;
      const left = mode === 'offsets'
        ? `calc(${aminX * 100}% + ${rectValue('data-gregui-offset-min-x', -100 * pivotX)}px)`
        : `calc(${(aminX + (amaxX - aminX) * pivotX) * 100}% + ${rectValue('data-gregui-position-x', 0)}px)`;
      const bottom = mode === 'offsets'
        ? `calc(${aminY * 100}% + ${rectValue('data-gregui-offset-min-y', -100 * pivotY)}px)`
        : `calc(${(aminY + (amaxY - aminY) * pivotY) * 100}% + ${rectValue('data-gregui-position-y', 0)}px)`;
      box.style.position = 'absolute'; box.style.left = left; box.style.bottom = bottom;
      box.style.width = width; box.style.height = height; box.style.minWidth = '0'; box.style.minHeight = '0'; box.style.margin = '0';
      if (mode === 'position-size') box.style.transform = `translate(${-pivotX * 100}%, ${pivotY * 100}%)`;
    }
    const fixedType = fixedImguiSystem && imguiFixedTypes.has(node.localName);
    const area = fixedImguiSystem && node.localName === 'GUIArea';
    const coordinate = (element, name, fallback, min, max) => {
      const raw = element?.getAttribute(name);
      if (raw === null || raw === undefined || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) return fallback;
      const value = Number(raw);
      return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
    };
    const fixedDefault = (element, name) => name === 'width'
      ? element?.localName === 'GUIArea' ? 1280 : element?.localName === 'GUIWindow' ? 360 : 220
      : name === 'height' ? element?.localName === 'GUIArea' ? 720 : element?.localName === 'GUIWindow' ? 240 : 36
        : name === 'x' || name === 'y' ? element?.localName === 'GUIArea' ? 0 : 24 : 0;
    if (fixedImguiSystem) {
      if (area) {
        box.style.position = 'absolute'; box.style.inset = '0'; box.style.margin = '0'; box.style.padding = '8px';
        box.style.borderRadius = '0'; box.style.aspectRatio = 'auto';
      } else if (fixedType) {
        const guiArea = node.parentElement?.localName === 'GUIWindow' ? node.parentElement : documentXml.documentElement.querySelector('GUIArea');
        const designWidth = coordinate(guiArea, 'width', fixedDefault(guiArea, 'width'), 1, 100_000);
        const designHeight = Math.max(1, coordinate(guiArea, 'height', fixedDefault(guiArea, 'height'), 1, 100_000) - (guiArea?.localName === 'GUIWindow' ? 24 : 0));
        box.style.position = 'absolute';
        box.style.left = `${(coordinate(node, 'x', fixedDefault(node, 'x'), -100_000, 100_000) / designWidth) * 100}%`;
        box.style.top = `${(coordinate(node, 'y', fixedDefault(node, 'y'), -100_000, 100_000) / designHeight) * 100}%`;
        box.style.width = `${(coordinate(node, 'width', fixedDefault(node, 'width'), 0, 100_000) / designWidth) * 100}%`;
        box.style.height = `${(coordinate(node, 'height', fixedDefault(node, 'height'), 0, 100_000) / designHeight) * 100}%`;
        box.style.minWidth = '0'; box.style.minHeight = '0'; box.style.margin = '0'; box.style.padding = '2px';
      }
    }
    const uguiScrollView = portableUgui && node.localName === 'ScrollView';
    if (uguiScrollView && !hasRectSettings) {
      if (!box.style.width) box.style.width = '240px';
      if (!box.style.height) box.style.height = '200px';
    }
    const visualChildren = [...node.children].filter(child => !isNonVisualUxmlObject(child)
      && (isPortableLayout() || (!toolkitLink(child, 'AttributeOverrides') && !toolkitLink(child, 'Style'))));
    const slot = visualChildren.length && instance ? [...instance.root.querySelectorAll('[content-container]')].find(child =>
      !isNonVisualUxmlObject(child) && !toolkitLink(child, 'Style') && !toolkitLink(child, 'Template')) : null;
    if (slot) templateSlots.set(slot, { nodes: visualChildren, context: templateContext });
    const assigned = templateSlots.get(node);
    if (instance) previewControl.hidden = true;
    if (instance || visualChildren.length || assigned || (flowImgui && node.localName === 'ScrollView')) {
      const children = document.createElement('div'); children.className = 'preview-children';
      for (const item of styles) if (previewChildProperties.has(item.property)) children.style.setProperty(item.property, item.value);
      if (rectSystem && hasRectSettings) {
        children.style.position = 'absolute'; children.style.inset = '0'; children.style.margin = '0';
        children.style.padding = '0'; children.style.border = '0';
      }
      if (fixedImguiSystem && ['GUIArea', 'GUIWindow'].includes(node.localName)) {
        children.style.position = 'absolute'; children.style.inset = '0'; children.style.display = 'block';
        children.style.margin = '0'; children.style.padding = '0'; children.style.border = '0';
        if (node.localName === 'GUIWindow') {
          const windowHeight = coordinate(node, 'height', fixedDefault(node, 'height'), 1, 100_000);
          children.style.top = `${Math.min(1, 24 / windowHeight) * 100}%`;
          children.style.overflow = 'hidden';
        }
      }
      if (flowImgui && imguiRow(node)) children.style.flexDirection = 'row';
      if (flowImgui && node.localName === 'ScrollView') {
        children.classList.add('preview-imgui-scroll');
        children.style.overflowX = node.getAttribute('alwaysShowHorizontal')?.toLowerCase() === 'true' ? 'scroll' : 'auto';
        children.style.overflowY = node.getAttribute('alwaysShowVertical')?.toLowerCase() === 'true' ? 'scroll' : 'auto';
      }
      if (uguiScrollView) {
        const { mode } = uguiScrollSettings(node);
        const horizontal = mode === 'Horizontal' || mode === 'VerticalAndHorizontal';
        const vertical = mode === 'Vertical' || mode === 'VerticalAndHorizontal';
        children.classList.add('preview-ugui-scroll');
        children.style.flexDirection = horizontal && !vertical ? 'row' : 'column';
        children.style.overflowX = horizontal ? 'auto' : 'hidden';
        children.style.overflowY = vertical ? 'auto' : 'hidden';
      }
      if (instance) {
        for (const child of instance.root.children) {
          if (!toolkitLink(child, 'Style') && !toolkitLink(child, 'Template') && !isNonVisualUxmlObject(child)) {
            previewStyleBudget.parents.set(child, node);
            children.append(block(children, child, instance.context));
          }
        }
      }
      if (!slot) for (const child of visualChildren) children.append(block(children, child, templateContext));
      if (assigned) {
        for (const child of assigned.nodes) {
          previewStyleBudget.parents.set(child, node);
          children.append(block(children, child, assigned.context));
        }
      }
      if (node.localName === 'Foldout' && node.hasAttribute('value') && !isTrueAttribute(node, 'value')) children.hidden = true;
      box.append(children);
    }
    if (templateContext) {
      box.classList.add('preview-template-content');
      box.removeAttribute('role');
      box.removeAttribute('aria-pressed');
      box.removeAttribute('aria-label');
      box.removeAttribute('tabindex');
      return box;
    }
    const toolkitGeometry = toolkit && box.style.position === 'absolute' && previewMode.value !== 'presentation';
    box.classList.toggle('toolkit-positioned', toolkitGeometry);
    const resizeHandle = (toolkitGeometry || rectSystem && node !== documentXml.documentElement || fixedImguiSystem && fixedType && !area) ? document.createElement('span') : null;
    if (resizeHandle) {
      resizeHandle.className = 'rect-resize-handle'; resizeHandle.setAttribute('role', 'button');
      resizeHandle.setAttribute('aria-label', `Resize ${label(node)}`); resizeHandle.tabIndex = node === selected ? 0 : -1;
      box.append(resizeHandle);
    }
    const readRectValue = (name, fallback) => rectNumber(node, name) ?? fallback;
    const writeRectValue = (name, value) => {
      const bounded = Math.max(-100_000, Math.min(100_000, value));
      node.setAttribute(name, String(Math.round(bounded * 100) / 100));
    };
    const materializeRectTransform = (elementRect, parentRect) => {
      const centerX = elementRect.left + elementRect.width / 2;
      const centerY = elementRect.top + elementRect.height / 2;
      const parentCenterX = parentRect.left + parentRect.width / 2;
      const parentCenterY = parentRect.top + parentRect.height / 2;
      node.setAttribute('data-gregui-rect-mode', 'position-size');
      writeRectValue('data-gregui-anchor-min-x', 0.5); writeRectValue('data-gregui-anchor-min-y', 0.5);
      writeRectValue('data-gregui-anchor-max-x', 0.5); writeRectValue('data-gregui-anchor-max-y', 0.5);
      writeRectValue('data-gregui-pivot-x', 0.5); writeRectValue('data-gregui-pivot-y', 0.5);
      writeRectValue('data-gregui-position-x', centerX - parentCenterX);
      writeRectValue('data-gregui-position-y', parentCenterY - centerY);
      writeRectValue('data-gregui-size-width', elementRect.width); writeRectValue('data-gregui-size-height', elementRect.height);
    };
    const applyRectTransformDelta = (mode, resizing, deltaX, deltaY) => {
      if (mode === 'offsets') {
        const pivotX = readRectValue('data-gregui-pivot-x', 0.5), pivotY = readRectValue('data-gregui-pivot-y', 0.5);
        if (resizing) {
          writeRectValue('data-gregui-offset-max-x', readRectValue('data-gregui-offset-max-x', 100 * (1 - pivotX)) + deltaX);
          writeRectValue('data-gregui-offset-min-y', readRectValue('data-gregui-offset-min-y', -100 * pivotY) - deltaY);
        } else {
          writeRectValue('data-gregui-offset-min-x', readRectValue('data-gregui-offset-min-x', -100 * pivotX) + deltaX);
          writeRectValue('data-gregui-offset-max-x', readRectValue('data-gregui-offset-max-x', 100 * (1 - pivotX)) + deltaX);
          writeRectValue('data-gregui-offset-min-y', readRectValue('data-gregui-offset-min-y', -100 * pivotY) - deltaY);
          writeRectValue('data-gregui-offset-max-y', readRectValue('data-gregui-offset-max-y', 100 * (1 - pivotY)) - deltaY);
        }
      } else if (resizing) {
        const pivotX = readRectValue('data-gregui-pivot-x', 0.5), pivotY = readRectValue('data-gregui-pivot-y', 0.5);
        writeRectValue('data-gregui-size-width', readRectValue('data-gregui-size-width', 100) + deltaX);
        writeRectValue('data-gregui-size-height', readRectValue('data-gregui-size-height', 100) + deltaY);
        writeRectValue('data-gregui-position-x', readRectValue('data-gregui-position-x', 0) + pivotX * deltaX);
        writeRectValue('data-gregui-position-y', readRectValue('data-gregui-position-y', 0) - (1 - pivotY) * deltaY);
      } else {
        writeRectValue('data-gregui-position-x', readRectValue('data-gregui-position-x', 0) + deltaX);
        writeRectValue('data-gregui-position-y', readRectValue('data-gregui-position-y', 0) - deltaY);
      }
    };
    const containingPaddingRect = () => {
      const containing = box.offsetParent || canvas;
      const rect = containing.getBoundingClientRect();
      return { left: rect.left + containing.clientLeft, top: rect.top + containing.clientTop, width: containing.clientWidth, height: containing.clientHeight };
    };
    const clampRectDelta = (mode, resizing, deltaX, deltaY, currentRect, parentBounds, baseline = null) => {
      const value = (name, fallback) => baseline?.[name] ?? readRectValue(name, fallback);
      const boundDelta = (delta, constraints, minimumDelta = -Infinity) => {
        let lower = minimumDelta, upper = Infinity;
        for (const [current, coefficient, minimum = -100_000, maximum = 100_000] of constraints) {
          if (coefficient === 0) continue;
          const first = (minimum - current) / coefficient, second = (maximum - current) / coefficient;
          const fieldLower = Math.min(first, second), fieldUpper = Math.max(first, second);
          if (fieldLower > fieldUpper) return 0;
          lower = Math.max(lower, fieldLower); upper = Math.min(upper, fieldUpper);
        }
        if (lower > upper) return 0;
        return Math.min(upper, Math.max(lower, delta));
      };
      if (mode === 'offsets') {
        const pivotX = value('data-gregui-pivot-x', 0.5), pivotY = value('data-gregui-pivot-y', 0.5);
        const offsetMinX = value('data-gregui-offset-min-x', -100 * pivotX), offsetMaxX = value('data-gregui-offset-max-x', 100 * (1 - pivotX));
        const offsetMinY = value('data-gregui-offset-min-y', -100 * pivotY), offsetMaxY = value('data-gregui-offset-max-y', 100 * (1 - pivotY));
        const anchorSpanX = value('data-gregui-anchor-max-x', 0.5) - value('data-gregui-anchor-min-x', 0.5);
        const anchorSpanY = value('data-gregui-anchor-max-y', 0.5) - value('data-gregui-anchor-min-y', 0.5);
        if (resizing) {
          const modelWidth = anchorSpanX * parentBounds.width + offsetMaxX - offsetMinX;
          const modelHeight = anchorSpanY * parentBounds.height + offsetMaxY - offsetMinY;
          deltaX = boundDelta(deltaX, [[offsetMaxX, 1]], 1 - modelWidth);
          deltaY = boundDelta(deltaY, [[offsetMinY, -1]], 1 - modelHeight);
        } else {
          deltaX = boundDelta(deltaX, [[offsetMinX, 1], [offsetMaxX, 1]]);
          deltaY = boundDelta(deltaY, [[offsetMinY, -1], [offsetMaxY, -1]]);
        }
      } else {
        const pivotX = value('data-gregui-pivot-x', 0.5), pivotY = value('data-gregui-pivot-y', 0.5);
        const anchorSpanX = value('data-gregui-anchor-max-x', 0.5) - value('data-gregui-anchor-min-x', 0.5);
        const anchorSpanY = value('data-gregui-anchor-max-y', 0.5) - value('data-gregui-anchor-min-y', 0.5);
        const positionX = value('data-gregui-position-x', 0), positionY = value('data-gregui-position-y', 0);
        if (resizing) {
          const width = value('data-gregui-size-width', 100), height = value('data-gregui-size-height', 100);
          deltaX = boundDelta(deltaX, [[width, 1], [positionX, pivotX]], 1 - (anchorSpanX * parentBounds.width + width));
          deltaY = boundDelta(deltaY, [[height, 1], [positionY, -(1 - pivotY)]], 1 - (anchorSpanY * parentBounds.height + height));
        } else {
          deltaX = boundDelta(deltaX, [[positionX, 1]]); deltaY = boundDelta(deltaY, [[positionY, -1]]);
        }
      }
      return [Math.round(deltaX * 100) / 100, Math.round(deltaY * 100) / 100];
    };
    const manipulate = (event, resizing) => {
      if (!rectSystem) return;
      event.stopPropagation();
      if (locked || event.button !== 0 || event.isPrimary === false || activeRectGesture) return;
      const startX = event.clientX, startY = event.clientY;
      const startRect = box.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const parentRect = containingPaddingRect();
      const wasRect = hasRectSettings;
      const flowBaseline = wasRect ? null : {
        'data-gregui-anchor-min-x': 0.5, 'data-gregui-anchor-min-y': 0.5,
        'data-gregui-anchor-max-x': 0.5, 'data-gregui-anchor-max-y': 0.5,
        'data-gregui-pivot-x': 0.5, 'data-gregui-pivot-y': 0.5,
        'data-gregui-position-x': startRect.left + startRect.width / 2 - (parentRect.left + parentRect.width / 2),
        'data-gregui-position-y': parentRect.top + parentRect.height / 2 - (startRect.top + startRect.height / 2),
        'data-gregui-size-width': startRect.width, 'data-gregui-size-height': startRect.height,
      };
      const startDocument = documentXml, startRevision = layoutRevision, startVersion = version;
      const originalOpacity = box.style.opacity;
      let started = false, ghost = null;
      const begin = () => {
        if (started) return;
        started = true;
        ghost = box.cloneNode(true); ghost.classList.add('rect-drag-ghost');
        ghost.classList.add('selected');
        ghost.style.position = 'absolute'; ghost.style.left = `${startRect.left - canvasRect.left}px`;
        ghost.style.top = `${startRect.top - canvasRect.top}px`; ghost.style.right = 'auto'; ghost.style.bottom = 'auto';
        ghost.style.width = `${startRect.width}px`; ghost.style.height = `${startRect.height}px`;
        ghost.style.minWidth = '0'; ghost.style.minHeight = '0'; ghost.style.margin = '0';
        ghost.style.transform = 'none'; ghost.style.translate = 'none'; ghost.style.zIndex = '20'; ghost.style.pointerEvents = 'none';
        ghost.inert = true; ghost.setAttribute('aria-hidden', 'true'); canvas.append(ghost); box.style.opacity = '0';
      };
      const gesture = { cancel: null };
      const validGesture = () => activeRectGesture === gesture && !locked && documentXml === startDocument
        && version === startVersion && layoutRevision === startRevision
        && Boolean(documentXml?.documentElement.contains(node)) && canvas.isConnected;
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', cancel);
        if (activeRectGesture === gesture) activeRectGesture = null;
        ghost?.remove(); box.style.opacity = originalOpacity;
      };
      const onMove = moveEvent => {
        if (moveEvent.pointerId !== event.pointerId) return;
        if (!validGesture()) { cleanup(); return; }
        const rawDeltaX = moveEvent.clientX - startX, rawDeltaY = moveEvent.clientY - startY;
        if (!started && Math.hypot(rawDeltaX, rawDeltaY) < 3) return;
        begin(); moveEvent.preventDefault();
        const mode = wasRect && node.getAttribute('data-gregui-rect-mode') === 'offsets' ? 'offsets' : 'position-size';
        const [deltaX, deltaY] = clampRectDelta(mode, resizing, rawDeltaX, rawDeltaY, startRect, parentRect, flowBaseline);
        if (resizing) {
          ghost.style.width = `${startRect.width + deltaX}px`;
          ghost.style.height = `${startRect.height + deltaY}px`;
        } else {
          ghost.style.left = `${startRect.left - canvasRect.left + deltaX}px`;
          ghost.style.top = `${startRect.top - canvasRect.top + deltaY}px`;
        }
      };
      const finish = finishEvent => {
        if (finishEvent.pointerId !== event.pointerId) return;
        const canCommit = validGesture() && started;
        const rawDeltaX = finishEvent.clientX - startX, rawDeltaY = finishEvent.clientY - startY;
        cleanup();
        if (!canCommit) return;
        const mode = wasRect && node.getAttribute('data-gregui-rect-mode') === 'offsets' ? 'offsets' : 'position-size';
        const [acceptedDeltaX, acceptedDeltaY] = clampRectDelta(mode, resizing, rawDeltaX, rawDeltaY, startRect, parentRect, flowBaseline);
        if (acceptedDeltaX === 0 && acceptedDeltaY === 0) return;
        checkpoint();
        if (!wasRect) {
          const finalRect = resizing
            ? { left: startRect.left, top: startRect.top, width: startRect.width + acceptedDeltaX, height: startRect.height + acceptedDeltaY }
            : { left: startRect.left + acceptedDeltaX, top: startRect.top + acceptedDeltaY, width: startRect.width, height: startRect.height };
          materializeRectTransform(finalRect, parentRect);
        } else {
          applyRectTransformDelta(mode, resizing, acceptedDeltaX, acceptedDeltaY);
        }
        selected = node;
        changed();
      };
      const cancel = cancelEvent => { if (cancelEvent?.pointerId !== undefined && cancelEvent.pointerId !== event.pointerId) return; cleanup(); };
      gesture.cancel = () => cancel();
      activeRectGesture = gesture;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', cancel);
    };
    if (fixedImguiSystem && fixedType && !area) {
      const manipulateFixed = (event, resizing) => {
        event.stopPropagation();
        if (locked || event.button !== 0 || event.isPrimary === false || activeRectGesture) return;
        const captureTarget = event.currentTarget;
        const host = box.parentElement;
        if (!host) return;
        const hostRect = host.getBoundingClientRect();
        if (hostRect.width <= 0 || hostRect.height <= 0) return;
        const guiArea = node.parentElement?.localName === 'GUIWindow' ? node.parentElement : documentXml.documentElement.querySelector('GUIArea');
        const designWidth = coordinate(guiArea, 'width', fixedDefault(guiArea, 'width'), 1, 100_000), designHeight = Math.max(1, coordinate(guiArea, 'height', fixedDefault(guiArea, 'height'), 1, 100_000) - (guiArea?.localName === 'GUIWindow' ? 24 : 0));
        const unitsPerPixelX = designWidth / hostRect.width, unitsPerPixelY = designHeight / hostRect.height;
        const startRect = box.getBoundingClientRect(), startX = event.clientX, startY = event.clientY;
        const startDocument = documentXml, startRevision = layoutRevision, startVersion = version;
        const startLeft = coordinate(node, 'x', fixedDefault(node, 'x'), -100_000, 100_000), startTop = coordinate(node, 'y', fixedDefault(node, 'y'), -100_000, 100_000);
        const startWidth = coordinate(node, 'width', fixedDefault(node, 'width'), 0, 100_000), startHeight = coordinate(node, 'height', fixedDefault(node, 'height'), 0, 100_000);
        const originalOpacity = box.style.opacity;
        let started = false, ghost = null;
        const gesture = { cancel: null };
        const validGesture = () => activeRectGesture === gesture && !locked && documentXml === startDocument
          && version === startVersion && layoutRevision === startRevision && Boolean(documentXml?.documentElement.contains(node)) && canvas.isConnected;
        let captured = false;
        const cleanup = () => {
          window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', cancel); window.removeEventListener('blur', onBlur);
          captureTarget.removeEventListener('lostpointercapture', cancel);
          if (activeRectGesture === gesture) activeRectGesture = null;
          if (captured && captureTarget.hasPointerCapture?.(event.pointerId)) { try { captureTarget.releasePointerCapture(event.pointerId); } catch {} }
          ghost?.remove(); box.style.opacity = originalOpacity;
        };
        const begin = () => {
          if (started) return;
          started = true; ghost = box.cloneNode(true); ghost.classList.add('rect-drag-ghost', 'selected');
          ghost.style.position = 'absolute'; ghost.style.left = `${startRect.left - hostRect.left}px`; ghost.style.top = `${startRect.top - hostRect.top}px`;
          ghost.style.right = 'auto'; ghost.style.bottom = 'auto'; ghost.style.width = `${startRect.width}px`; ghost.style.height = `${startRect.height}px`;
          ghost.style.minWidth = '0'; ghost.style.minHeight = '0'; ghost.style.margin = '0'; ghost.style.zIndex = '20'; ghost.style.pointerEvents = 'none';
          ghost.inert = true; ghost.setAttribute('aria-hidden', 'true'); host.append(ghost); box.style.opacity = '0';
        };
        const deltas = pointer => [
          Math.max(-100_000, Math.min(100_000, (pointer.clientX - startX) * unitsPerPixelX)),
          Math.max(-100_000, Math.min(100_000, (pointer.clientY - startY) * unitsPerPixelY)),
        ];
        const rectAt = pointer => {
          const [dx, dy] = deltas(pointer);
          return resizing
            ? { left: startLeft, top: startTop, width: Math.max(0, Math.min(100_000, startWidth + dx)), height: Math.max(0, Math.min(100_000, startHeight + dy)) }
            : { left: Math.max(-100_000, Math.min(100_000, startLeft + dx)), top: Math.max(-100_000, Math.min(100_000, startTop + dy)), width: startWidth, height: startHeight };
        };
        const onMove = moveEvent => {
          if (moveEvent.pointerId !== event.pointerId) return;
          if (moveEvent.buttons !== undefined && (moveEvent.buttons & 1) === 0) { cleanup(); return; }
          if (!validGesture()) { cleanup(); return; }
          if (!started && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 3) return;
          begin(); moveEvent.preventDefault();
          const rect = rectAt(moveEvent);
          ghost.style.left = `${startRect.left - hostRect.left + (rect.left - startLeft) / unitsPerPixelX}px`;
          ghost.style.top = `${startRect.top - hostRect.top + (rect.top - startTop) / unitsPerPixelY}px`;
          ghost.style.width = `${Math.max(0, startRect.width + (rect.width - startWidth) / unitsPerPixelX)}px`;
          ghost.style.height = `${Math.max(0, startRect.height + (rect.height - startHeight) / unitsPerPixelY)}px`;
        };
        const finish = finishEvent => {
          if (finishEvent.pointerId !== event.pointerId) return;
          if (finishEvent.buttons !== undefined && (finishEvent.buttons & 1) !== 0) return;
          const canCommit = validGesture() && started, next = rectAt(finishEvent);
          cleanup(); if (!canCommit) return;
          const round = value => Math.round(value * 100) / 100;
          const changedValues = resizing
            ? { width: round(next.width), height: round(next.height) }
            : { x: round(next.left), y: round(next.top) };
          const didChange = resizing
            ? changedValues.width !== round(startWidth) || changedValues.height !== round(startHeight)
            : changedValues.x !== round(startLeft) || changedValues.y !== round(startTop);
          if (!didChange) return;
          checkpoint();
          if (resizing) { if (changedValues.width !== round(startWidth)) node.setAttribute('width', String(changedValues.width)); if (changedValues.height !== round(startHeight)) node.setAttribute('height', String(changedValues.height)); }
          else { if (changedValues.x !== round(startLeft)) node.setAttribute('x', String(changedValues.x)); if (changedValues.y !== round(startTop)) node.setAttribute('y', String(changedValues.y)); }
          selected = node; changed();
        };
        const cancel = cancelEvent => { if (cancelEvent?.pointerId !== undefined && cancelEvent.pointerId !== event.pointerId) return; cleanup(); };
        const onBlur = () => cleanup();
        gesture.cancel = () => cancel(); activeRectGesture = gesture;
        window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', cancel);
        window.addEventListener('blur', onBlur); captureTarget.addEventListener('lostpointercapture', cancel);
        try { captureTarget.setPointerCapture(event.pointerId); captured = true; } catch { /* Window listeners and blur still close the gesture. */ }
      };
      box.onpointerdown = event => manipulateFixed(event, Boolean(event.target.closest('.rect-resize-handle')));
      if (resizeHandle) resizeHandle.onkeydown = event => {
        const step = event.shiftKey ? 10 : 1;
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) || locked) return;
        event.preventDefault(); event.stopPropagation();
        const width = coordinate(node, 'width', 220, 0, 100_000), height = coordinate(node, 'height', 36, 0, 100_000);
        const nextWidth = Math.max(0, Math.min(100_000, width + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0)));
        const nextHeight = Math.max(0, Math.min(100_000, height + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0)));
        if (nextWidth === width && nextHeight === height) return;
        checkpoint();
        if (nextWidth !== width) node.setAttribute('width', String(nextWidth));
        if (nextHeight !== height) node.setAttribute('height', String(nextHeight));
        selected = node; pendingRectGripFocusId = previewId; changed();
      };
    }
    if (toolkitGeometry) {
      box.onpointerdown = event => {
        if (event.target.closest('.preview-block') !== box) return;
        event.stopPropagation();
        if (node === selected) beginToolkitGesture(event, node, box, Boolean(event.target.closest('.rect-resize-handle')));
      };
      resizeHandle.onkeydown = event => {
        const index = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(event.key);
        if (index < 0 || locked || !isBalancedStyleList(node.getAttribute('style') || '')) return;
        event.preventDefault();
        event.stopPropagation();
        const axes = toolkitAxes(box);
        if (!axes) return;
        const step = (index % 2 ? 1 : -1) * (event.shiftKey ? 10 : 1);
        const changes = toolkitGeometryDelta(axes, index < 2 ? step : 0, index >= 2 ? step : 0, true);
        commitToolkitGeometry(node, changes, previewId);
      };
    }
    if (rectSystem) box.onpointerdown = event => manipulate(event, Boolean(event.target.closest('.rect-resize-handle')));
    if (resizeHandle && rectSystem) resizeHandle.onkeydown = event => {
      const step = event.shiftKey ? 10 : 1;
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) || locked) return;
      event.preventDefault(); event.stopPropagation();
      const horizontal = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const vertical = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      const currentRect = box.getBoundingClientRect();
      const parentBounds = containingPaddingRect();
      const keyboardBaseline = hasRectSettings ? null : {
        'data-gregui-anchor-min-x': 0.5, 'data-gregui-anchor-min-y': 0.5,
        'data-gregui-anchor-max-x': 0.5, 'data-gregui-anchor-max-y': 0.5,
        'data-gregui-pivot-x': 0.5, 'data-gregui-pivot-y': 0.5,
        'data-gregui-position-x': currentRect.left + currentRect.width / 2 - (parentBounds.left + parentBounds.width / 2),
        'data-gregui-position-y': parentBounds.top + parentBounds.height / 2 - (currentRect.top + currentRect.height / 2),
        'data-gregui-size-width': currentRect.width, 'data-gregui-size-height': currentRect.height,
      };
      const mode = hasRectSettings && node.getAttribute('data-gregui-rect-mode') === 'offsets' ? 'offsets' : 'position-size';
      const [acceptedHorizontal, acceptedVertical] = clampRectDelta(mode, true, horizontal, vertical, currentRect, parentBounds, keyboardBaseline);
      if (acceptedHorizontal === 0 && acceptedVertical === 0) return;
      checkpoint();
      if (!hasRectSettings) {
        materializeRectTransform({ left: currentRect.left, top: currentRect.top, width: currentRect.width + acceptedHorizontal, height: currentRect.height + acceptedVertical }, parentBounds);
      } else {
        applyRectTransformDelta(mode, true, acceptedHorizontal, acceptedVertical);
      }
      pendingRectGripFocusId = previewId; changed();
    };
    box.onclick = event => { event.stopPropagation(); if (locked) return; selected = node; render(); };
    box.onkeydown = event => {
      event.stopPropagation();
      if (locked || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      if (event.repeat || selected === node) return;
      selected = node; pendingPreviewFocusId = previewId; render();
    };
    box.title = `${node.tagName}${node.getAttribute('name') ? ` · ${node.getAttribute('name')}` : ''}`;
    return box;
  }
  function renderInspector() {
    props.replaceChildren();
    if (!selected || !documentXml.documentElement.contains(selected)) { props.innerHTML = '<p>Select a block in the hierarchy or preview.</p>'; return; }
    if (isPortableLayout() && selected === documentXml.documentElement) {
      props.innerHTML = '<p>Layout root · choose a uGUI or IMGUI system in JSON source. Add blocks here, then edit their properties.</p>';
      return;
    }
    const isAttributeOverrides = !isPortableLayout() && selected.namespaceURI === 'UnityEngine.UIElements' && selected.localName === 'AttributeOverrides';
    if (!isAttributeOverrides) props.append(field('Element', selected.tagName, value => {
      if (!(isPortableLayout() ? /^[A-Za-z_][\w.-]*$/ : /^[A-Za-z_][\w:.-]*$/).test(value)) return;
      const qualified = namespaceFor(value, selected);
      if (!qualified) { status.textContent = 'That namespace prefix is not declared on this element'; return; }
      const newType = value.slice(value.lastIndexOf(':') + 1);
      const replacementShape = { namespaceURI: qualified.namespace, localName: newType };
      if (qualified.namespace === 'UnityEngine.UIElements' && newType === 'AttributeOverrides' && !(selected.namespaceURI === 'UnityEngine.UIElements' && selected.localName === 'AttributeOverrides')) {
        status.textContent = 'Add AttributeOverrides from the palette so element-name is initialized'; return;
      }
      const imguiPlacementValid = isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'imgui'
        ? validImguiPlacement(selected.parentNode, newType, selected) && (newType === 'GUIArea'
          ? [...selected.children].every(child => imguiFixedTypes.has(child.localName) && child.localName !== 'GUIArea' && (child.localName === 'GUIWindow' || child.children.length === 0))
          : newType === 'GUIWindow' ? [...selected.children].every(child => imguiFixedTypes.has(child.localName) && !['GUIArea', 'GUIWindow'].includes(child.localName) && child.children.length === 0)
            : imguiFixedTypes.has(newType) ? selected.children.length === 0 : ![...selected.children].some(child => imguiFixedTypes.has(child.localName)))
        : true;
      if (!imguiPlacementValid || !isPortableLayout() && (qualified.namespace === 'UnityEngine.UIElements' && ['Template', 'AttributeOverrides'].includes(newType) && selected.children.length > 0 || !validToolkitPlacement(selected.parentNode, newType, qualified.namespace) || [...selected.children].some(child => !validToolkitPlacement(replacementShape, child.localName, child.namespaceURI)))) {
        status.textContent = 'This UXML element would not be valid under its current parent or with its current children'; return;
      }
      checkpoint(); const replacement = documentXml.createElementNS(qualified.namespace, qualified.qualifiedName);
      for (const attr of [...selected.attributes]) replacement.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
      while (selected.firstChild) replacement.append(selected.firstChild);
      selected.replaceWith(replacement); selected = replacement; changed();
    }));
    if (selected === documentXml.documentElement) props.lastElementChild.querySelector('input').disabled = true;
    if (!isAttributeOverrides) {
      props.append(field('Name', selected.getAttribute('name') || '', value => setAttribute('name', value)));
      props.append(field('Class', selected.getAttribute('class') || '', value => setAttribute('class', value)));
    }
    const handledAttributes = new Set(['name', 'class', 'style']);
    if (!isPortableLayout() && selected.namespaceURI === 'UnityEngine.UIElements' && !isNonVisualUxmlObject(selected)) {
      const type = selected.localName;
      const bind = (caption, attribute, kind = 'text') => {
        handledAttributes.add(attribute);
        props.append(field(caption, selected.hasAttribute(attribute) ? selected.getAttribute(attribute) : kind === 'checkbox' ? null : '', value => setAttribute(attribute, value), kind));
      };
      const choose = (caption, attribute, choices) => {
        handledAttributes.add(attribute);
        const value = selected.hasAttribute(attribute) ? selected.getAttribute(attribute) : '';
        props.append(choiceField(caption, value, next => setAttribute(attribute, next), choices));
      };
      if (['Label', 'Button', 'RepeatButton', 'Foldout'].includes(type)) bind('Text', 'text');
      if (['Button', 'RepeatButton', 'Label', 'TextElement'].includes(type)) {
        bind('Rich text', 'enable-rich-text', 'checkbox', 'true');
        bind('Display tooltip when elided', 'display-tooltip-when-elided', 'checkbox', 'false');
      }
      if (type === 'HelpBox') { bind('Message', 'text'); choose('Message type', 'message-type', ['None', 'Info', 'Warning', 'Error'], 'None'); }
      if (type === 'Image') {
        bind('Source', 'source');
        choose('Scale mode', 'scale-mode', ['StretchToFill', 'ScaleAndCrop', 'ScaleToFit'], 'ScaleToFit');
        bind('Tint color', 'tint-color');
      }
      if (['Toggle', 'RadioButton'].includes(type)) {
        bind('Label', 'label'); bind('Text', 'text'); bind('Value', 'value', 'checkbox', 'false');
      }
      if (type === 'RadioButtonGroup') {
        bind('Label', 'label'); bind('Choices', 'choices', 'textarea'); bind('Selected index', 'value', 'number', '0');
      }
      if (type === 'TextField') {
        bind('Label', 'label');
        bind('Value', 'value', isTrueAttribute(selected, 'password') ? 'password' : 'text');
        bind('Placeholder', 'placeholder-text'); bind('Maximum length', 'max-length', 'number');
        bind('Multiline', 'multiline', 'checkbox', 'false'); bind('Password', 'password', 'checkbox', 'false');
        bind('Read only', 'readonly', 'checkbox', 'false'); bind('Delayed value', 'is-delayed', 'checkbox', 'false');
        bind('Hide placeholder on focus', 'hide-placeholder-on-focus', 'checkbox', 'false');
      }
      if (['DropdownField', 'EnumField'].includes(type)) { bind('Label', 'label'); bind('Value', 'value'); }
      if (type === 'DropdownField') bind('Choices', 'choices', 'textarea');
      if (['IntegerField', 'UnsignedIntegerField', 'LongField', 'UnsignedLongField', 'FloatField', 'DoubleField'].includes(type)) {
        bind('Label', 'label'); bind('Value', 'value', 'number', '0'); bind('Delayed value', 'is-delayed', 'checkbox', 'false');
      }
      if (['Hash128Field', 'Vector2Field', 'Vector2IntField', 'Vector3Field', 'Vector3IntField', 'Vector4Field', 'RectField', 'RectIntField', 'BoundsField', 'BoundsIntField'].includes(type)) {
        bind('Label', 'label'); bind('Value', 'value', 'textarea');
      }
      if (['Slider', 'SliderInt'].includes(type)) {
        bind('Label', 'label'); bind('Minimum', 'low-value', 'number', '0'); bind('Maximum', 'high-value', 'number', '100');
        bind('Value', 'value', 'number', '50'); bind('Page size', 'page-size', 'number', '1');
        bind('Show input field', 'show-input-field', 'checkbox', 'false'); choose('Direction', 'direction', ['Horizontal', 'Vertical'], 'Horizontal');
      }
      if (type === 'MinMaxSlider') {
        bind('Minimum value', 'min-value', 'number', '25'); bind('Maximum value', 'max-value', 'number', '75');
        bind('Low limit', 'low-limit', 'number', '0'); bind('High limit', 'high-limit', 'number', '100');
      }
      if (type === 'ProgressBar') {
        bind('Title', 'title'); bind('Minimum', 'low-value', 'number', '0'); bind('Maximum', 'high-value', 'number', '100'); bind('Value', 'value', 'number', '50');
      }
      if (type === 'Scroller') {
        bind('Minimum', 'low-value', 'number', '0'); bind('Maximum', 'high-value', 'number', '100'); bind('Value', 'value', 'number', '0');
        choose('Direction', 'direction', ['Horizontal', 'Vertical'], 'Horizontal');
      }
      if (['ListView', 'TreeView', 'MultiColumnListView', 'MultiColumnTreeView'].includes(type)) {
        bind('Item height', 'fixed-item-height', 'number', '24');
        choose('Virtualization', 'virtualization-method', ['FixedHeight', 'DynamicHeight'], 'FixedHeight');
        choose('Selection', 'selection-type', ['None', 'Single', 'Multiple'], 'Single');
        bind('Reorderable', 'reorderable', 'checkbox', 'false'); bind('Show border', 'show-border', 'checkbox', 'false');
      }
      if (['MultiColumnListView', 'MultiColumnTreeView'].includes(type)) choose('Sorting', 'sorting-mode', ['Default', 'None', 'Custom'], 'Default');
      if (type === 'ScrollView') {
        choose('Scroll direction', 'mode', ['Vertical', 'Horizontal', 'VerticalAndHorizontal'], 'Vertical');
        bind('Horizontal page size', 'horizontal-page-size', 'number', '0'); bind('Vertical page size', 'vertical-page-size', 'number', '0');
        choose('Horizontal scroller', 'horizontal-scroller-visibility', ['Auto', 'AlwaysVisible', 'Hidden'], 'Auto');
        choose('Vertical scroller', 'vertical-scroller-visibility', ['Auto', 'AlwaysVisible', 'Hidden'], 'Auto');
      }
      if (type === 'TwoPaneSplitView') {
        bind('Fixed pane index', 'fixed-pane-index', 'number', '0'); bind('Fixed pane size', 'fixed-pane-initial-dimension', 'number', '200');
      }
      if (type === 'Foldout') bind('Expanded', 'value', 'checkbox');
    }
    if (isPortableLayout()) {
      const type = selected.localName;
      const system = documentXml.documentElement.getAttribute('data-gregui-system');
      const bind = (caption, attribute, kind = 'text', fallback = '') => {
        handledAttributes.add(attribute);
        const portableKind = kind === 'checkbox'
          ? type === 'CanvasGroup' || type === 'Image' && attribute === 'raycastTarget' ? 'portable-exact-checkbox' : 'portable-checkbox'
          : kind;
        props.append(field(caption, selected.getAttribute(attribute) ?? fallback, value => setAttribute(attribute, value), portableKind));
      };
      if (system === 'imgui' && imguiFixedTypes.has(type)) {
        const defaults = type === 'GUIArea' ? ['0', '0', '1280', '720'] : type === 'GUIWindow' ? ['24', '24', '360', '240'] : ['24', '24', '220', '36'];
        bind('X', 'x', 'number', defaults[0]); bind('Y', 'y', 'number', defaults[1]);
        bind('Width', 'width', 'number', defaults[2]); bind('Height', 'height', 'number', defaults[3]);
        if (['GUIWindow', 'GUILabel', 'GUIBox', 'GUIButton', 'GUIRepeatButton', 'GUIToggle'].includes(type)) bind(type === 'GUIWindow' ? 'Title' : 'Text', 'text');
        if (type === 'GUIToggle') bind('On', 'value', 'checkbox', 'false');
        if (['GUITextField', 'GUITextArea', 'GUIPasswordField'].includes(type)) {
          const masked = type === 'GUIPasswordField' || isTrueAttribute(selected, 'password');
          bind('Initial value', 'value', masked ? 'password' : type === 'GUITextArea' ? 'textarea' : 'text');
        }
        if (['GUITextField', 'GUITextArea', 'GUIPasswordField'].includes(type)) bind('Maximum length', 'maxLength', 'number');

        if (['GUIHorizontalSlider', 'GUIVerticalSlider', 'GUIHorizontalScrollbar', 'GUIVerticalScrollbar'].includes(type)) {
          bind('Value', 'value', 'number', '50'); bind('Minimum', 'minValue', 'number', '0'); bind('Maximum', 'maxValue', 'number', '100');
        }
        if (['GUIHorizontalScrollbar', 'GUIVerticalScrollbar'].includes(type)) bind('Thumb size', 'size', 'number', '12');
        if (['GUISelectionGrid', 'GUIToolbar'].includes(type)) { bind('Choices (comma separated)', 'choices', 'textarea', 'Option 1,Option 2,Option 3'); if (type === 'GUISelectionGrid') bind('Columns', 'columns', 'number', '3'); }
      }
      if (['Text', 'TextMeshProUGUI', 'Label', 'Button', 'Box'].includes(type)) bind('Text', 'text');
      if (['Toggle'].includes(type)) bind('On', 'value', 'checkbox');
      const uguiInput = system === 'ugui' && isUguiInputType(type) ? uguiInputOptions(selected) : null;
      if (isUguiInputType(type) || ['TextArea', 'PasswordField'].includes(type)) {
        const inputKind = uguiInput?.masked || type === 'PasswordField' ? 'password'
          : type === 'TextArea' || (uguiInput && uguiInput.lineType !== 'SingleLine') ? 'textarea' : 'text';
        bind('Initial value', 'value', inputKind);
      }
      if (['Slider', 'HorizontalSlider', 'VerticalSlider'].includes(type)) {
        bind('Value', 'value', 'number');
        bind('Minimum', 'minValue', 'number');
        bind('Maximum', 'maxValue', 'number');
      }
      if (type === 'Scrollbar') bind('Value', 'value', 'number');
      if (['Dropdown', 'SelectionGrid', 'Toolbar'].includes(type)) bind('Choices (comma separated)', 'choices', 'textarea');
      const choose = (caption, attribute, values, fallback = '', emptyLabel = '') => {
        handledAttributes.add(attribute);
        const choice = choiceField(caption, selected.getAttribute(attribute) ?? fallback, value => setAttribute(attribute, value), values);
        if (emptyLabel) {
          const option = [...choice.querySelectorAll('option')].find(item => item.value === '');
          if (option) option.textContent = emptyLabel;
        }
        props.append(choice);
      };
      if (system === 'imgui' && ['SelectionGrid', 'Toolbar'].includes(imguiBaseType(type))) {
        if (type === 'SelectionGrid') bind('Columns', 'columns', 'number');
        bind('Initial choice index', 'value', 'number', '0');
      }
      if (system === 'imgui' && imguiLayoutTypes.has(type)) {
        const layout = document.createElement('details'); layout.className = 'rect-transform-fields';
        layout.open = [...selected.attributes].some(attribute => attribute.name.startsWith('layout'));
        const summary = document.createElement('summary'); summary.textContent = 'GUILayout options'; layout.append(summary);
        const sizes = document.createElement('div'); sizes.className = 'rect-transform-group'; layout.append(sizes);
        for (const axis of ['Width', 'Height']) {
          for (const [prefix, caption] of [['', 'Fixed '], ['Min', 'Minimum '], ['Max', 'Maximum ']]) {
            const attribute = 'layout' + prefix + axis;
            handledAttributes.add(attribute);
            const sourceSize = prefix ? '' : imguiInlineSize(selected, axis.toLowerCase());
            sizes.append(field(caption + axis.toLowerCase(), selected.getAttribute(attribute) ?? sourceSize, value => setAttribute(attribute, value), 'number'));
          }
          const attribute = 'layoutExpand' + axis;
          handledAttributes.add(attribute);
          const stretchChoice = choiceField('Expand ' + axis.toLowerCase(), selected.getAttribute(attribute) || '', value => setAttribute(attribute, value), ['', 'true', 'false']);
          const labels = new Map([['', 'Default'], ['true', 'Yes'], ['false', 'No']]);
          for (const option of stretchChoice.querySelectorAll('option')) if (labels.has(option.value)) option.textContent = labels.get(option.value);
          sizes.append(stretchChoice);
        }
        props.append(layout);
      }
      if (system === 'imgui' && type === 'ScrollView') {
        bind('Always show horizontal scrollbar', 'alwaysShowHorizontal', 'checkbox', 'false');
        bind('Always show vertical scrollbar', 'alwaysShowVertical', 'checkbox', 'false');
      }
      if (system === 'imgui' && imguiStyledTypes.has(imguiBaseType(type))) {
        const heading = document.createElement('div');
        heading.className = 'section-title component-heading';
        heading.textContent = 'GUI STYLE';
        props.append(heading);
        bind('Font size', 'guiFontSize', 'number');
        bind('Text color (hex)', 'guiTextColor');
        choose('Font style', 'guiFontStyle', ['', ...imguiFontStyles], '', 'From skin');
        choose('Text alignment', 'guiAlignment', ['', ...imguiTextAnchors], '', 'From skin');
        if (imguiBaseType(type) !== 'PasswordField') choose('Word wrap', 'guiWordWrap', ['', 'true', 'false'], '', 'From skin');
        if (!['TextField', 'TextArea', 'PasswordField'].includes(imguiBaseType(type))) choose('Unity rich text', 'guiRichText', ['', 'true', 'false'], '', 'From skin');
      }
      if (system === 'ugui') {
        bind('Active in Unity', 'data-gregui-active', 'portable-exact-checkbox', 'true');
        bind('Use parent layout', 'data-gregui-use-parent-layout', 'checkbox', 'false');
        if (uguiInput) {
          bind('Placeholder', 'placeholder-text');
          choose('Content type', 'contentType', uguiContentTypes, uguiInput.contentType);
          if (uguiInput.multilineAllowed) choose('Line type', 'lineType', uguiLineTypes, uguiInput.lineType);
          else handledAttributes.add('lineType');
          bind('Character limit', 'characterLimit', 'number', selected.getAttribute('max-length') ?? '0');
          bind('Read only', 'readOnly', 'checkbox', selected.getAttribute('is-read-only') ?? 'false');
          const stack = readComponentStack().find(component => type === 'TMP_InputField'
            ? component.type === 'TMPro.TMP_InputField' : ['InputField', 'UnityEngine.UI.InputField'].includes(component.type));
          bind('Interactable', 'interactable', 'checkbox', stack?.attributes?.interactable ?? 'true');
        }
        if (['TextMeshProUGUI', 'TMP_InputField'].includes(type)) bind('TMP font asset (Resources path)', 'fontResource');
        if (type === 'TextMeshProUGUI') {
          choose('Alignment', 'alignment', ['TopLeft', 'Top', 'TopRight', 'Left', 'Center', 'Right', 'BottomLeft', 'Bottom', 'BottomRight', 'Justified'], 'Left');
          choose('Wrapping', 'textWrappingMode', ['Normal', 'NoWrap', 'PreserveWhitespace', 'PreserveWhitespaceNoWrap'], 'Normal');
          bind('Rich text', 'richText', 'checkbox', 'true');
          bind('Raycast target', 'raycastTarget', 'checkbox', 'false');
        }
        if (type === 'ScrollView') {
          const { mode, scrollStack } = uguiScrollSettings(selected);
          choose('Scroll axes', 'mode', ['Vertical', 'Horizontal', 'VerticalAndHorizontal', 'None'], mode);
          choose('Scrollbars', 'scrollbarVisibility', ['None', 'Permanent', 'AutoHide', 'AutoHideAndExpandViewport'], scrollStack.scrollbarVisibility || 'None');
          choose('Movement', 'movementType', ['Elastic', 'Clamped', 'Unrestricted'], scrollStack.movementType || 'Elastic');
          bind('Inertia', 'inertia', 'checkbox', scrollStack.inertia || 'true');
          bind('Wheel sensitivity', 'scrollSensitivity', 'number', scrollStack.scrollSensitivity || '1');
        }
        if (type === 'Dropdown') {
          const choices = (selected.getAttribute('choices') ?? '').split(',').map(option => option.trim()).filter(Boolean).slice(0, 64);
          choose('Initial option', 'value', choices, choices[0] || '');
        }
        if (type === 'Scrollbar') {
          choose('Direction', 'direction', ['LeftToRight', 'RightToLeft', 'BottomToTop', 'TopToBottom'], 'LeftToRight');
          bind('Thumb fraction', 'size', 'number', '0.2');
          bind('Number of steps', 'numberOfSteps', 'number', '0');
        }
        if (['Dropdown', 'Scrollbar'].includes(type)) bind('Interactable', 'interactable', 'checkbox', 'true');
        for (const attribute of [
          'data-gregui-rect-mode', 'data-gregui-anchor-min-x', 'data-gregui-anchor-min-y',
          'data-gregui-anchor-max-x', 'data-gregui-anchor-max-y', 'data-gregui-pivot-x', 'data-gregui-pivot-y',
          'data-gregui-position-x', 'data-gregui-position-y', 'data-gregui-size-width', 'data-gregui-size-height',
          'data-gregui-offset-min-x', 'data-gregui-offset-min-y', 'data-gregui-offset-max-x', 'data-gregui-offset-max-y',
        ]) handledAttributes.add(attribute);
        const rectFields = document.createElement('details');
        rectFields.className = 'rect-transform-fields';
        rectFields.open = true;
        const rectSummary = document.createElement('summary'); rectSummary.textContent = 'RectTransform'; rectFields.append(rectSummary);
        const rectMode = selected.getAttribute('data-gregui-rect-mode') === 'offsets' ? 'offsets' : 'position-size';
        handledAttributes.add('data-gregui-rect-mode');
        rectFields.append(choiceField('Sizing mode', rectMode === 'offsets' ? 'Offsets' : 'Anchored position / size', value => setAttribute('data-gregui-rect-mode', value === 'Offsets' ? 'offsets' : 'position-size'), ['Anchored position / size', 'Offsets']));
        const rectGroups = [
          ['Anchors', [['Min X', 'data-gregui-anchor-min-x', '0.5'], ['Min Y', 'data-gregui-anchor-min-y', '0.5'], ['Max X', 'data-gregui-anchor-max-x', '0.5'], ['Max Y', 'data-gregui-anchor-max-y', '0.5']]],
          ['Pivot', [['X', 'data-gregui-pivot-x', '0.5'], ['Y', 'data-gregui-pivot-y', '0.5']]],
          ...(rectMode === 'offsets' ? [
            ['Offsets', [['Min X', 'data-gregui-offset-min-x', '0'], ['Min Y', 'data-gregui-offset-min-y', '0'], ['Max X', 'data-gregui-offset-max-x', '0'], ['Max Y', 'data-gregui-offset-max-y', '0']]],
          ] : [
            ['Anchored position', [['X', 'data-gregui-position-x', '0'], ['Y', 'data-gregui-position-y', '0']]],
            ['Size delta', [['Width', 'data-gregui-size-width', '100'], ['Height', 'data-gregui-size-height', '100']]],
          ]),
        ];
        for (const [title, fields] of rectGroups) {
          const group = document.createElement('div'); group.className = 'rect-transform-group';
          const heading = document.createElement('div'); heading.className = 'rect-transform-heading'; heading.textContent = title; group.append(heading);
          for (const [caption, attribute, fallback] of fields) {
            handledAttributes.add(attribute);
            group.append(field(caption, selected.getAttribute(attribute) ?? fallback, value => setAttribute(attribute, value), 'number'));
          }
          rectFields.append(group);
        }
        props.append(rectFields);
        if (type === 'Image') {
          handledAttributes.add('spriteResource');
          props.append(blockResourceField('Sprite Resources path', 'spriteResource'));
          bind('Preserve aspect', 'preserveAspect', 'checkbox', 'true');
          bind('Raycast target', 'raycastTarget', 'checkbox', 'true');
          choose('Image type', 'type', ['Simple', 'Sliced', 'Tiled', 'Filled'], 'Simple');
          choose('Fill method', 'fillMethod', ['Horizontal', 'Vertical', 'Radial90', 'Radial180', 'Radial360'], 'Radial360');
          bind('Fill amount', 'fillAmount', 'number', '1');
          const fillMethodValue = selected.getAttribute('fillMethod');
          const fillMethod = ['Horizontal', 'Vertical', 'Radial90', 'Radial180', 'Radial360'].includes(fillMethodValue) ? fillMethodValue : 'Radial360';
          const originCount = ['Radial90', 'Radial180', 'Radial360'].includes(fillMethod) ? 4 : 2;
          choose('Fill origin', 'fillOrigin', Array.from({ length: originCount }, (_, index) => String(index)), '0');
          bind('Pixels per unit multiplier', 'pixelsPerUnitMultiplier', 'number', '1');
          bind('Fill clockwise', 'fillClockwise', 'checkbox', 'true'); bind('Fill center', 'fillCenter', 'checkbox', 'true');
          bind('Use sprite mesh', 'useSpriteMesh', 'checkbox', 'false'); bind('Alpha hit test threshold', 'alphaHitTestMinimumThreshold', 'number', '0');
        }
        if (type === 'RawImage') {
          handledAttributes.add('textureResource');
          props.append(blockResourceField('Texture Resources path', 'textureResource'));
          bind('Raycast target', 'raycastTarget', 'checkbox', 'true');
        }
        if (type === 'Mask') bind('Show mask graphic', 'showMaskGraphic', 'checkbox', 'true');
        if (type === 'RectMask2D') {
          for (const [caption, attribute] of [['Padding left', 'paddingLeft'], ['Padding right', 'paddingRight'], ['Padding top', 'paddingTop'], ['Padding bottom', 'paddingBottom'], ['Softness X', 'softnessX'], ['Softness Y', 'softnessY']]) bind(caption, attribute, 'number', '0');
        }
        if (['HorizontalLayout', 'VerticalLayout', 'GridLayout', 'Panel'].includes(type)) bind('Spacing', 'spacing', 'number');
        if (type === 'GridLayout') {
          bind('Cell width', 'cellWidth', 'number'); bind('Cell height', 'cellHeight', 'number');
          bind('Cell spacing X', 'spacingX', 'number'); bind('Cell spacing Y', 'spacingY', 'number');
          bind('Constraint count', 'constraintCount', 'number');
        }
        if (type === 'LayoutElement') for (const attr of ['minWidth', 'minHeight', 'preferredWidth', 'preferredHeight', 'flexibleWidth', 'flexibleHeight']) bind(attr, attr, 'number');
        if (type === 'ContentSizeFitter') for (const attr of ['horizontalFit', 'verticalFit']) bind(attr, attr);
        if (type === 'CanvasGroup') {
          bind('Alpha', 'alpha', 'number', '1'); bind('Interactable', 'interactable', 'checkbox', 'true'); bind('Blocks raycasts', 'blocksRaycasts', 'checkbox', 'true');
        }
      }
    }
    for (const attr of [...selected.attributes]) {
      if (isPortableLayout() && attr.name === 'data-gregui-components') continue;
      if (!attr.namespaceURI && handledAttributes.has(attr.localName)) continue;
      props.append(field(attr.name, attr.value, value => setAttribute(attr.name, value, attr.namespaceURI)));
    }
    if (isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'ugui') renderComponentStack();
    const nonVisualUxmlObjects = !isPortableLayout() && isNonVisualUxmlObject(selected);
    const fixedImguiInspector = isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'imgui' && imguiFixedTypes.has(selected.localName);
    if (selected !== documentXml.documentElement && !nonVisualUxmlObjects && !fixedImguiInspector) {
      const styleHeading = document.createElement('div'); styleHeading.className = 'section-title'; styleHeading.textContent = 'LAYOUT & STYLE'; props.append(styleHeading);
      const nativeImguiSize = isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'imgui' && imguiLayoutTypes.has(selected.localName);
      const showsStyle = property => !nativeImguiSize || !imguiNativeSizeProperties.has(property);
      for (const property of primaryLayoutProperties) if (showsStyle(property)) props.append(field(property, styleValue(selected, property), value => setInlineStyle(property, value)));
      const showFontSize = !isPortableLayout() || (documentXml.documentElement.getAttribute('data-gregui-system') === 'ugui'
        && ['Text', 'TextMeshProUGUI', 'Label', 'Button', 'Toggle', 'InputField', 'TMP_InputField', 'TextField', 'Dropdown'].includes(selected.localName));
      if (showFontSize) {
        props.append(field('font-size', styleValue(selected, 'font-size'), value => setInlineStyle('font-size', value)));
      }
      const advanced = document.createElement('details'); advanced.className = 'advanced-styles';
      const summary = document.createElement('summary'); summary.textContent = 'More layout properties'; advanced.append(summary);
      if (!isPortableLayout()) {
        advanced.append(choiceField('position', styleValue(selected, 'position'), value => setInlineStyle('position', value), ['', 'relative', 'absolute']));
        advanced.append(field('Background image (USS)', styleValue(selected, 'background-image'), value => setInlineStyle('background-image', value)));
        for (const property of ['top', 'right', 'bottom', 'left']) {
          advanced.append(field(property, styleValue(selected, property), value => setInlineStyle(property, value)));
        }
      }
      for (const property of layoutProperties) {
        if (showsStyle(property) && !primaryLayoutProperties.includes(property) && property !== 'font-size')
          advanced.append(field(property, styleValue(selected, property), value => setInlineStyle(property, value)));
      }
      props.append(advanced);
    }
    const add = document.createElement('button'); add.className = 'add-attribute'; add.textContent = '+ Add attribute'; add.disabled = locked;
    const attributeAdd = document.createElement('div'); attributeAdd.className = 'component-property-add'; attributeAdd.hidden = true;
    const attributeName = document.createElement('input'); attributeName.type = 'text'; attributeName.maxLength = 128; attributeName.placeholder = 'Attribute name'; attributeName.setAttribute('aria-label', 'New UXML attribute name'); attributeName.disabled = locked;
    const attributeValue = document.createElement('input'); attributeValue.type = 'text'; attributeValue.maxLength = 4_096; attributeValue.placeholder = 'Value'; attributeValue.setAttribute('aria-label', 'New UXML attribute value'); attributeValue.disabled = locked;
    const addAttribute = document.createElement('button'); addAttribute.type = 'button'; addAttribute.textContent = 'Add'; addAttribute.disabled = locked;
    add.onclick = () => { attributeAdd.hidden = !attributeAdd.hidden; if (!attributeAdd.hidden) attributeName.focus(); };
    addAttribute.onclick = () => {
      const name = attributeName.value.trim();
      if (!name || name.length > 128 || !/^[A-Za-z_][\w.-]*$/.test(name) || selected.hasAttribute(name)) { status.textContent = 'Enter a new, valid attribute name'; return; }
      if (isPortableLayout() && name === 'data-gregui-components') { status.textContent = 'This attribute is reserved for the uGUI component stack'; return; }
      if (!isPortableLayout() && name === 'xmlns') { status.textContent = 'Edit namespace declarations in Source so existing element prefixes stay valid'; return; }
      if (selected.namespaceURI === 'UnityEngine.UIElements' && selected.localName === 'AttributeOverrides' && ['class', 'name', 'style'].includes(name)) { status.textContent = 'Unity does not allow class, name or style overrides'; return; }
      const value = attributeValue.value;
      if (name === 'element-name' && selected.namespaceURI === 'UnityEngine.UIElements' && selected.localName === 'AttributeOverrides' && !value?.trim()) return;
      const portableStandardAttributes = new Set(['name', 'text', 'value', 'class', 'style']);
      const customAttributeLimitReached = isPortableLayout()
        ? !portableStandardAttributes.has(name) && Object.keys(portableAttributes(selected)).length >= 128
        : selected.attributes.length >= 128;
      if (customAttributeLimitReached) { status.textContent = 'This element already has the maximum of 128 editable attributes'; return; }
      checkpoint(); selected.setAttribute(name, value); changed();
    };
    for (const input of [attributeName, attributeValue]) input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && !event.repeat) { event.preventDefault(); addAttribute.click(); } });
    attributeAdd.append(attributeName, attributeValue, addAttribute); props.append(add, attributeAdd);
  }
  const componentCatalog = [
    'Image', 'RawImage', 'Text', 'TMPro.TextMeshProUGUI', 'Button', 'Toggle', 'Slider', 'Scrollbar', 'Dropdown', 'InputField',
    'HorizontalLayoutGroup', 'VerticalLayoutGroup', 'GridLayoutGroup', 'LayoutElement', 'ContentSizeFitter', 'CanvasGroup',
    'Mask', 'RectMask2D', 'AspectRatioFitter', 'Shadow', 'Outline', 'ScrollRect', 'Canvas', 'CanvasScaler', 'GraphicRaycaster',
  ];
  const csharpTypeKeywords = new Set(['abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked', 'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for', 'foreach', 'goto', 'if', 'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new', 'null', 'object', 'operator', 'out', 'override', 'params', 'private', 'protected', 'public', 'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short', 'sizeof', 'stackalloc', 'static', 'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong', 'unchecked', 'unsafe', 'ushort', 'using', 'virtual', 'void', 'volatile', 'while', 'async', 'await', 'var', 'yield']);
  const uguiReferenceFields = {
    Button: [['targetGraphicRef', 'Target graphic', 'Graphic']],
    Scrollbar: [['targetGraphicRef', 'Target graphic', 'Graphic'], ['handleRectRef', 'Handle', 'child']],
    ScrollRect: [['contentRef', 'Content', 'child'], ['viewportRef', 'Viewport', 'child'],
      ['horizontalScrollbarRef', 'Horizontal scrollbar', 'Scrollbar'],
      ['verticalScrollbarRef', 'Vertical scrollbar', 'Scrollbar']],
  };
  const uguiObjectId = 'data-gregui-object-id';
  function validComponentTypeName(value) {
    const parts = value.split('.');
    return value.length <= 256 && parts.every(part => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part) && !csharpTypeKeywords.has(part));
  }
  function componentKind(type) {
    const short = type.slice(type.lastIndexOf('.') + 1);
    if (['Selectable', 'UnityEngine.UI.Selectable'].includes(type)) return 'Selectable';
    if (!type.includes('.') && componentCatalog.includes(type)) return type;
    if (type === `UnityEngine.UI.${short}` && componentCatalog.includes(short)) return short;
    if (['TMPro.TextMeshProUGUI', 'TMPro.TMP_InputField', 'TMPro.TMP_Dropdown'].includes(type)) return type.slice('TMPro.'.length);
    return undefined;
  }
  function componentDefaults(type) {
    const kind = componentKind(type);
    if (kind === 'Image') return { spriteResource: '', color: '#FFFFFFFF', preserveAspect: 'true', raycastTarget: 'true', type: 'Simple', fillMethod: 'Radial360', fillAmount: '1', fillOrigin: '0', fillClockwise: 'true', fillCenter: 'true', pixelsPerUnitMultiplier: '1', useSpriteMesh: 'false', alphaHitTestMinimumThreshold: '0' };
    if (kind === 'Shadow' || kind === 'Outline') return { effectColor: '#00000080', effectDistanceX: '1', effectDistanceY: '-1', useGraphicAlpha: 'true' };
    if (kind === 'Mask') return { showMaskGraphic: 'true' };
    if (kind === 'RectMask2D') return { paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0', softnessX: '0', softnessY: '0' };
    if (kind === 'GraphicRaycaster') return { ignoreReversedGraphics: 'true', blockingObjects: 'None', blockingMask: '-1' };
    if (kind === 'Canvas') return { renderMode: 'ScreenSpaceOverlay', pixelPerfect: 'false', planeDistance: '100', sortingOrder: '0', overrideSorting: 'false', targetDisplay: '0' };
    if (kind === 'CanvasScaler') return { uiScaleMode: 'ScaleWithScreenSize', scaleFactor: '1', referenceResolutionX: '1920', referenceResolutionY: '1080', screenMatchMode: 'MatchWidthOrHeight', matchWidthOrHeight: '0.5', referencePixelsPerUnit: '100', physicalUnit: 'Points', fallbackScreenDPI: '96', defaultSpriteDPI: '96', dynamicPixelsPerUnit: '1' };
    if (kind === 'RawImage') return { textureResource: '', color: '#FFFFFFFF', raycastTarget: 'true' };
    if (kind === 'Text' || kind === 'TextMeshProUGUI') return { text: 'Text', fontSize: '14', color: '#FFFFFFFF', raycastTarget: 'true' };
    if (kind === 'CanvasGroup') return { alpha: '1', interactable: 'true', blocksRaycasts: 'true', ignoreParentGroups: 'false' };
    if (kind === 'LayoutElement') return { minWidth: '', minHeight: '', preferredWidth: '', preferredHeight: '', flexibleWidth: '', flexibleHeight: '' };
    if (kind === 'ContentSizeFitter') return { horizontalFit: 'Unconstrained', verticalFit: 'Unconstrained' };
    if (kind === 'HorizontalLayoutGroup' || kind === 'VerticalLayoutGroup') return {
      paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0', spacing: '8', childAlignment: 'UpperLeft',
      childControlWidth: 'true', childControlHeight: 'true', childForceExpandWidth: 'true', childForceExpandHeight: 'false',
      childScaleWidth: 'false', childScaleHeight: 'false', reverseArrangement: 'false',
    };
    if (kind === 'GridLayoutGroup') return { cellWidth: '100', cellHeight: '100', spacingX: '8', spacingY: '8', constraint: 'FixedColumnCount', constraintCount: '2' };
    if (kind === 'AspectRatioFitter') return { aspectMode: 'FitInParent', aspectRatio: '1.7778' };
    if (kind === 'ScrollRect') return { horizontal: 'true', vertical: 'true', movementType: 'Elastic', inertia: 'true', scrollSensitivity: '1' };
    if (kind === 'Button' || kind === 'Dropdown' || kind === 'InputField') return { interactable: 'true' };
    if (kind === 'Toggle') return { isOn: 'false', interactable: 'true' };
    if (kind === 'Slider') return { minValue: '0', maxValue: '1', value: '0.5', wholeNumbers: 'false', direction: 'LeftToRight', interactable: 'true' };
    if (kind === 'Scrollbar') return { value: '0', numberOfSteps: '0', direction: 'LeftToRight', interactable: 'true' };
    return {};
  }
  const numericComponentFields = new Set(['alpha', 'fontSize', 'minWidth', 'minHeight', 'preferredWidth', 'preferredHeight', 'flexibleWidth', 'flexibleHeight', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'softnessX', 'softnessY', 'spacing', 'cellWidth', 'cellHeight', 'spacingX', 'spacingY', 'constraintCount', 'aspectRatio', 'scrollSensitivity', 'minValue', 'maxValue', 'value', 'numberOfSteps', 'planeDistance', 'sortingOrder', 'targetDisplay', 'scaleFactor', 'referenceResolutionX', 'referenceResolutionY', 'matchWidthOrHeight', 'referencePixelsPerUnit', 'fallbackScreenDPI', 'defaultSpriteDPI', 'dynamicPixelsPerUnit', 'effectDistanceX', 'effectDistanceY', 'fillAmount', 'fillOrigin', 'pixelsPerUnitMultiplier', 'alphaHitTestMinimumThreshold', 'blockingMask']);
  const booleanComponentFields = new Set(['preserveAspect', 'pixelPerfect', 'overrideSorting', 'raycastTarget', 'interactable', 'blocksRaycasts', 'ignoreParentGroups', 'childControlWidth', 'childControlHeight', 'childForceExpandWidth', 'childForceExpandHeight', 'childScaleWidth', 'childScaleHeight', 'reverseArrangement', 'horizontal', 'vertical', 'inertia', 'wholeNumbers', 'isOn', 'useGraphicAlpha', 'showMaskGraphic', 'ignoreReversedGraphics', 'fillClockwise', 'fillCenter', 'useSpriteMesh']);
  booleanComponentFields.add('enabled');
  for (const property of ['elasticity', 'decelerationRate', 'horizontalScrollbarSpacing', 'verticalScrollbarSpacing', 'size'])
    numericComponentFields.add(property);
  const componentChoices = Object.assign(Object.create(null), {
    horizontalFit: ['Unconstrained', 'MinSize', 'PreferredSize'], verticalFit: ['Unconstrained', 'MinSize', 'PreferredSize'],
    constraint: ['Flexible', 'FixedColumnCount', 'FixedRowCount'], aspectMode: ['None', 'WidthControlsHeight', 'HeightControlsWidth', 'FitInParent', 'EnvelopeParent'],
    movementType: ['Unrestricted', 'Elastic', 'Clamped'],
    horizontalScrollbarVisibility: ['Permanent', 'AutoHide', 'AutoHideAndExpandViewport'],
    verticalScrollbarVisibility: ['Permanent', 'AutoHide', 'AutoHideAndExpandViewport'],
    renderMode: ['ScreenSpaceOverlay', 'ScreenSpaceCamera', 'WorldSpace'],
    uiScaleMode: ['ConstantPixelSize', 'ScaleWithScreenSize', 'ConstantPhysicalSize'],
    screenMatchMode: ['MatchWidthOrHeight', 'Expand', 'Shrink'],
    physicalUnit: ['Centimeters', 'Millimeters', 'Inches', 'Points', 'Picas'],
    type: ['Simple', 'Sliced', 'Tiled', 'Filled'], fillMethod: ['Horizontal', 'Vertical', 'Radial90', 'Radial180', 'Radial360'],
    blockingObjects: ['None', 'TwoD', 'ThreeD', 'All'],
    childAlignment: ['UpperLeft', 'UpperCenter', 'UpperRight', 'MiddleLeft', 'MiddleCenter', 'MiddleRight', 'LowerLeft', 'LowerCenter', 'LowerRight'],
  });
  function componentChoiceOptions(component, attribute) {
    const kind = componentKind(component.type);
    if ((attribute === 'type' || attribute === 'fillMethod' || attribute === 'fillOrigin') && kind !== 'Image') return undefined;
    if (attribute === 'fillOrigin') {
      const method = ['Horizontal', 'Vertical', 'Radial90', 'Radial180', 'Radial360'].includes(component.attributes?.fillMethod) ? component.attributes.fillMethod : 'Radial360';
      const maximum = method === 'Horizontal' || method === 'Vertical' ? 1 : 3;
      return Array.from({ length: maximum + 1 }, (_, index) => String(index));
    }
    return componentChoices[attribute];
  }
  function knownGraphic(type) {
    const kind = componentKind(type);
    return ['Image', 'RawImage', 'Text', 'TextMeshProUGUI'].includes(kind);
  }
  function nodeHasGeneratedGraphic(node) {
    return isUguiInputType(node.localName) || ['Label', 'Text', 'TextMeshProUGUI', 'Image', 'RawImage', 'Button', 'Toggle', 'Slider', 'Dropdown', 'Scrollbar'].includes(node.localName);
  }
  function uguiScrollSettings(node) {
    const scrollStack = readComponentStack(node).find(component => ['ScrollRect', 'UnityEngine.UI.ScrollRect'].includes(component.type))?.attributes || {};
    const horizontal = (node.getAttribute('horizontal') ?? scrollStack.horizontal) === 'true';
    const vertical = (node.getAttribute('vertical') ?? scrollStack.vertical) !== 'false';
    const authoredMode = node.getAttribute('mode');
    const mode = ['Vertical', 'Horizontal', 'VerticalAndHorizontal', 'None'].includes(authoredMode)
      ? authoredMode
      : horizontal ? (vertical ? 'VerticalAndHorizontal' : 'Horizontal') : (vertical ? 'Vertical' : 'None');
    return { mode, scrollStack };
  }
  function readComponentStack(node = selected) {
    try {
      const data = JSON.parse(node.getAttribute('data-gregui-components') || '[]');
      if (!Array.isArray(data)) return [];
      return data.map(component => ({
        ...component,
        attributes: component?.attributes && typeof component.attributes === 'object' && !Array.isArray(component.attributes)
          ? Object.assign(Object.create(null), component.attributes) : Object.create(null),
      }));
    } catch { return []; }
  }
  function updateComponentStack(components) {
    if (locked || !selected || components.length > 64) return false;
    checkpoint();
    if (components.length) selected.setAttribute('data-gregui-components', JSON.stringify(components));
    else selected.removeAttribute('data-gregui-components');
    return changed();
  }
  function usedUguiObjectIds() {
    return new Set([...documentXml.documentElement.querySelectorAll(`[${uguiObjectId}]`)]
      .map(node => node.getAttribute(uguiObjectId)));
  }
  function nextUguiObjectId(used) {
    let number = used.size + 1;
    while (used.has(`n${number}`)) number++;
    const id = `n${number}`;
    used.add(id);
    return id;
  }
  const uguiGraphicBlocks = new Set([
    'Image', 'RawImage', 'Text', 'Label', 'TextMeshProUGUI', 'Button', 'Toggle', 'Slider',
    'Scrollbar', 'Dropdown', 'InputField', 'TextField', 'TMP_InputField',
  ]);
  const uguiGraphicComponents = new Set(['Image', 'RawImage', 'Text', 'TextMeshProUGUI']);
  function describeUguiTarget(node) {
    const kinds = readComponentStack(node).filter(component => typeof component.type === 'string').map(component => componentKind(component.type));
    return {
      node,
      graphic: uguiGraphicBlocks.has(node.localName) || kinds.some(kind => uguiGraphicComponents.has(kind)),
      scrollbar: node.localName === 'Scrollbar' || kinds.includes('Scrollbar'),
    };
  }
  function canReferenceUguiTarget(owner, target, kind) {
    if (kind === 'Graphic') return target.graphic;
    if (kind === 'Scrollbar') return target.scrollbar;
    return owner !== target.node && owner.contains(target.node);
  }
  function uguiReferenceField(owner, catalog, index, component, attribute, caption, targetKind) {
    const currentId = component.attributes[attribute];
    const wrapper = document.createElement('label');
    wrapper.className = 'field';
    const title = document.createElement('span');
    title.textContent = caption;
    const select = document.createElement('select');
    select.disabled = locked;
    const targets = [];
    const option = (value, label) => {
      const entry = document.createElement('option');
      entry.value = value;
      entry.textContent = label;
      select.append(entry);
    };
    option('', 'None');
    let current = '';
    for (const target of catalog) {
      if (!canReferenceUguiTarget(owner, target, targetKind)) continue;
      const { node } = target;
      const value = String(targets.push(node));
      const name = node.getAttribute('name') || node.localName;
      const parent = node.parentElement.getAttribute('name');
      option(value, parent ? `${parent} / ${name}` : name);
      if (currentId && currentId === node.getAttribute(uguiObjectId)) current = value;
    }
    if (currentId && !current) {
      current = 'missing';
      option(current, 'Missing target');
    }
    select.value = current;
    select.onchange = () => {
      const root = documentXml.documentElement;
      if (locked || selected !== owner || !select.isConnected || !root.contains(owner) || select.value === 'missing') return;
      const next = readComponentStack(owner);
      if (next[index]?.type !== component.type) return;
      const target = targets[Number(select.value) - 1];
      if (select.value && (!target || !root.contains(target) || !canReferenceUguiTarget(owner, describeUguiTarget(target), targetKind))) return;
      checkpoint();
      if (target) {
        const id = target.getAttribute(uguiObjectId) || nextUguiObjectId(usedUguiObjectIds());
        target.setAttribute(uguiObjectId, id);
        next[index].attributes[attribute] = id;
      } else delete next[index].attributes[attribute];
      owner.setAttribute('data-gregui-components', JSON.stringify(next));
      changed();
    };
    wrapper.append(title, select);
    return wrapper;
  }
  function renderComponentStack() {
    const owner = selected;
    const components = readComponentStack(owner);
    const catalog = components.some(component => uguiReferenceFields[componentKind(component.type)])
      ? Array.from(documentXml.documentElement.querySelectorAll('*'), describeUguiTarget) : [];
    const referenceCards = new Set();
    const heading = document.createElement('div'); heading.className = 'section-title component-heading';
    heading.textContent = `COMPONENTS ON THIS OBJECT · ${components.length}`; props.append(heading);
    components.forEach((component, index) => {
      const card = document.createElement('section'); card.className = 'component-card';
      const title = document.createElement('strong'); title.textContent = component.type; card.append(title);
      card.append(field('Component type', component.type, value => {
        if (!validComponentTypeName(value)) return;
        const next = readComponentStack(); next[index] = { ...next[index], type: value }; updateComponentStack(next);
      }));
      const kind = componentKind(component.type);
      const references = referenceCards.has(kind) ? [] : uguiReferenceFields[kind] || [];
      if (references.length) referenceCards.add(kind);
      for (const [attribute, caption, targetKind] of references)
        card.append(uguiReferenceField(owner, catalog, index, component, attribute, caption, targetKind));
      const resource = Object.hasOwn(resourceAttributes, kind) ? resourceAttributes[kind] : null;
      if (resource && owner.localName !== kind) {
        const caption = kind === 'Image' ? 'Sprite Resources path' : 'Texture Resources path';
        card.append(resourceField(caption, component.attributes[resource] ?? '', value => {
          if (owner !== selected) return false;
          const next = readComponentStack(owner);
          if (!Object.hasOwn(next[index].attributes, resource) && Object.keys(next[index].attributes).length >= 128) {
            status.textContent = 'This component already has the maximum of 128 properties';
            return false;
          }
          next[index].attributes[resource] = value;
          return updateComponentStack(next);
        }));
      }
      for (const [attribute, value] of Object.entries(component.attributes || {})) {
        if (attribute === resource || references.some(([name]) => name === attribute)) continue;
        const update = nextValue => {
          const next = readComponentStack(); next[index].attributes[attribute] = nextValue; updateComponentStack(next);
        };
        const choices = componentChoiceOptions(component, attribute);
        if (choices) card.append(choiceField(attribute, value, update, choices));
        else card.append(field(attribute, value, update, numericComponentFields.has(attribute) ? 'number' : booleanComponentFields.has(attribute) ? 'portable-checkbox' : 'text'));
      }
      const actions = document.createElement('div'); actions.className = 'component-actions';
      const addProperty = document.createElement('div'); addProperty.className = 'component-property-add';
      const propertyName = document.createElement('input'); propertyName.type = 'text'; propertyName.maxLength = 128;
      propertyName.placeholder = 'Property name'; propertyName.setAttribute('aria-label', `New ${component.type} property name`); propertyName.disabled = locked;
      const propertyValue = document.createElement('input'); propertyValue.type = 'text'; propertyValue.maxLength = 4_096;
      propertyValue.placeholder = 'Value'; propertyValue.setAttribute('aria-label', `New ${component.type} property value`); propertyValue.disabled = locked;
      const addPropertyButton = document.createElement('button'); addPropertyButton.type = 'button'; addPropertyButton.textContent = 'Add property'; addPropertyButton.disabled = locked;
      addPropertyButton.onclick = () => {
        const name = propertyName.value.trim();
        const currentAttributes = component.attributes || {};
        if (!/^[A-Za-z_][\w.-]*$/.test(name) || ['__proto__', 'prototype', 'constructor'].includes(name) || Object.hasOwn(currentAttributes, name)) {
          status.textContent = 'Enter a new, valid component property name'; return;
        }
        if (Object.keys(currentAttributes).length >= 128) { status.textContent = 'This component already has the maximum of 128 properties'; return; }
        const next = readComponentStack();
        const attributes = Object.assign(Object.create(null), next[index].attributes || {});
        attributes[name] = propertyValue.value;
        next[index] = { ...next[index], attributes }; updateComponentStack(next);
      };
      addProperty.append(propertyName, propertyValue, addPropertyButton);
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove';
      remove.onclick = () => updateComponentStack(readComponentStack().filter((_, item) => item !== index));
      actions.append(remove); card.append(addProperty, actions); props.append(card);
    });
    const addRow = document.createElement('div'); addRow.className = 'component-add-row';
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Unity component to add');
    const prompt = document.createElement('option'); prompt.value = ''; prompt.textContent = 'Add Unity component…'; select.append(prompt);
    for (const type of componentCatalog) { const option = document.createElement('option'); option.value = type; option.textContent = type; select.append(option); }
    const add = document.createElement('button'); add.type = 'button'; add.textContent = 'Add'; add.disabled = locked;
    const addComponent = (type, attributes) => {
      const next = readComponentStack();
      if (next.some(component => component.type === type)) { status.textContent = `${type} is already on this GameObject`; return; }
      if (knownGraphic(type) && (nodeHasGeneratedGraphic(selected) || next.some(component => knownGraphic(component.type)))) {
        status.textContent = 'Only one Graphic component can be attached to a uGUI GameObject'; return;
      }
      const selectable = kind => ['Selectable', 'Button', 'Toggle', 'Slider', 'Scrollbar', 'Dropdown', 'InputField', 'TMP_InputField', 'TMP_Dropdown'].includes(kind);
      if (selectable(componentKind(type)) && (selectable(selected.localName) || isUguiInputType(selected.localName)
        || next.some(component => selectable(componentKind(component.type))))) {
        status.textContent = 'Only one Selectable component can be attached to a uGUI GameObject'; return;
      }
      next.push({ type, attributes }); updateComponentStack(next);
    };
    add.onclick = () => { if (select.value) addComponent(select.value, componentDefaults(select.value)); };
    const customType = document.createElement('input'); customType.type = 'text'; customType.maxLength = 256; customType.placeholder = 'MyNamespace.MyComponent'; customType.setAttribute('aria-label', 'Custom Unity component type'); customType.disabled = locked;
    const custom = document.createElement('button'); custom.type = 'button'; custom.textContent = 'Add custom'; custom.disabled = locked;
    const addCustomComponent = () => {
      const type = customType.value.trim();
      if (!validComponentTypeName(type)) { status.textContent = 'Enter a valid simple or namespace-qualified C# component type'; return; }
      addComponent(type, {});
    };
    custom.onclick = addCustomComponent;
    customType.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && !event.repeat) { event.preventDefault(); addCustomComponent(); } });
    addRow.append(select, add, customType, custom); props.append(addRow);
  }
  function setAttribute(name, value, namespace = null) {
    if (locked) return false;
    if (selected.namespaceURI === 'UnityEngine.UIElements' && selected.localName === 'AttributeOverrides') {
      if (['class', 'name', 'style'].includes(name)) { status.textContent = 'Unity does not allow class, name or style overrides'; return false; }
      if (name === 'element-name' && !value.trim()) { status.textContent = 'element-name is required for an attribute override'; return false; }
    }
    if (selected.getAttribute(name) === value) return true;
    checkpoint();
    const localName = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
    const explicitEmptyOverride = selected.namespaceURI === 'UnityEngine.UIElements' && selected.localName === 'AttributeOverrides' && name !== 'element-name';
    if (value === '' && !explicitEmptyOverride) namespace ? selected.removeAttributeNS(namespace, localName) : selected.removeAttribute(name);
    else namespace ? selected.setAttributeNS(namespace, name, value) : selected.setAttribute(name, value);
    return changed();
  }
  function renderPreviewStatus() {
    const zoom = document.querySelector('#zoom');
    const issues = validationResult?.revision === layoutRevision ? validationResult.issues : null;
    zoom.textContent = isPortableLayout()
      ? `Unity ${documentXml.documentElement.getAttribute('data-gregui-system') === 'imgui' ? 'IMGUI' : 'uGUI'} · source preview`
      : 'Unity UI Toolkit';
    if (!isPortableLayout() && issues) zoom.textContent += issues.length
      ? ` · ${issues.length} GregCore restriction(s)` : ' · GregCore check passed';
    if (previewBudgetExceeded || linkedStack.length && activePreviewRules.length >= window.GregUiStyles.ruleLimit)
      zoom.textContent += ' · USS preview limit';
    if (linkedCascadeCache?.missingImports) zoom.textContent += ' · save USS and refresh imports';
    if (linkedCascadeCache?.limited) zoom.textContent += ' · import preview limit';
    if (assetRenderLimited) zoom.textContent += ' · image preview limit';
    if (templateBudget.incomplete) zoom.textContent += ' · missing or limited template preview';
    zoom.title = issues?.join('\n') || '';
  }
  function scheduleGregCoreCheck() {
    clearTimeout(validationTimer);
    if (isPortableLayout() || locked || pendingValidationRequest ||
        validationResult?.revision === layoutRevision) return;
    runtimeScreen ||= [...documentXml.documentElement.children].some(node =>
      node.localName === 'Style' && runtimeStylesheet.test(node.getAttribute('src') || ''));
    if (!runtimeScreen) return;
    validationTimer = setTimeout(() => requestGregCoreCheck(false), 180);
  }
  function updatePreviewViewport() {
    const size = viewportSizes.get(viewport.value);
    const fixedImgui = canvas.classList.contains('imgui-fixed-preview');
    const uGui = canvas.classList.contains('rect-transform-preview');
    canvas.style.removeProperty('width');
    canvas.style.removeProperty('height');
    canvas.style.removeProperty('aspect-ratio');
    canvas.style.removeProperty('--greg-imgui-unit');
    canvas.classList.toggle('sized-flow-preview', Boolean(size) && !fixedImgui && !uGui);
    canvasWrap.classList.toggle('sized-preview', Boolean(size));
    if (fixedImgui) {
      const area = documentXml.documentElement.querySelector('GUIArea');
      const dimension = (name, fallback) => {
        const raw = area?.getAttribute(name);
        if (raw === null || raw === undefined || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) return fallback;
        const value = Number(raw);
        return Number.isFinite(value) && value >= 1 && value <= 100_000 ? value : fallback;
      };
      const width = dimension('width', 1280);
      const height = dimension('height', 720);
      canvas.style.aspectRatio = `${width} / ${height}`;
      canvas.style.setProperty('--greg-imgui-unit', `${100 / width}cqw`);
      if (size) {
        const scale = Math.min(size[0] / width, size[1] / height);
        canvas.style.width = `${width * scale}px`;
        canvas.style.height = `${height * scale}px`;
      }
    } else if (size) {
      canvas.style.width = `${size[0]}px`;
      canvas.style.height = `${size[1]}px`;
    }
  }

  function render() {
    cancelActiveRectGesture();
    backgroundRefs.clear();
    remainingAssetRender = 8_388_608;
    assetRenderLimited = false;
    draggingNode = null; draggingPaletteTag = ''; clearDropTargets();
    tree.replaceChildren(); canvas.replaceChildren(); previewStyleBudget = { work: 0, exceeded: false, classCache: new WeakMap(), parents: new WeakMap() }; previewBudgetExceeded = false; previewBudget.remainingChoices = 1_000; previewNodeCounter = 0;
    if (!documentXml) return;
    if (templateFiles.some(file => file.styles.size)) previewStyleBudget.attachments = new WeakMap();
    updateLinkedStyles();
    updateStylePreviewControls();
    activePreviewRules = cascadeRules();
    const systemKey = isPortableLayout() ? documentXml.documentElement.getAttribute('data-gregui-system') || 'ugui' : 'uitoolkit';
    canvas.classList.toggle('rect-transform-preview', systemKey === 'ugui');
    const toolkit = systemKey === 'uitoolkit';
    currentTemplateDeclarations = toolkit ? templateDeclarations(documentXml.documentElement) : new Map();
    templateBudget = { characters: 512_000, nodes: 2_000, incomplete: false };
    templateSlots = new WeakMap();
    templateAssetOverrides = new WeakSet();
    loadTemplates.hidden = !currentTemplateDeclarations.size;
    loadTemplates.disabled = locked || Boolean(templateRequest);
    loadTemplates.textContent = templateRequest ? 'Loading templates…' : templateFiles.length ? 'Refresh templates' : 'Preview templates';
    previewMode.hidden = !toolkit;
    loadImages.hidden = !toolkit && systemKey !== 'ugui';
    loadImages.disabled = locked || Boolean(imageRequest);
    loadThemeArtwork.hidden = !toolkit || !knownThemeScreen;
    loadThemeArtwork.disabled = locked || Boolean(themeArtworkRequest);
    clearThemeArtwork.hidden = loadThemeArtwork.hidden || !themeArtwork.size;
    clearThemeArtwork.disabled = loadThemeArtwork.disabled;
    canvas.classList.toggle('toolkit-preview', toolkit);
    canvas.classList.toggle('toolkit-presentation', toolkit && previewMode.value !== 'guides');
    canvas.classList.toggle('toolkit-overlay', toolkit && previewMode.value === 'overlay');
    const fixedImgui = systemKey === 'imgui' && [...documentXml.documentElement.children].some(node => node.localName === 'GUIArea');
    canvas.classList.toggle('imgui-fixed-preview', fixedImgui);
    const gameExport = document.querySelector('#exportImguiGame');
    if (gameExport) gameExport.hidden = !fixedImgui;

    updatePreviewViewport();
    document.querySelector('#validateGregCore').hidden = isPortableLayout();
    if (paletteSystemKey !== systemKey) rebuildPalette();
    drawTree(tree, documentXml.documentElement, []);
    elements().forEach(node => { if (node.localName !== 'Style' && !isNonVisualUxmlObject(node) && (isPortableLayout() || !toolkitLink(node, 'Template'))) canvas.append(block(canvas, node)); });
    renderPreviewStatus();
    scheduleGregCoreCheck();
    renderInspector();
    if (pendingPreviewFocusId) {
      const focusId = pendingPreviewFocusId; pendingPreviewFocusId = '';
      canvas.querySelector(`[data-preview-id="${focusId}"]`)?.focus();
    }
    if (pendingRectGripFocusId) {
      const focusId = pendingRectGripFocusId; pendingRectGripFocusId = '';
      canvas.querySelector(`[data-preview-id="${focusId}"] .rect-resize-handle`)?.focus();
    }
  }
  function move(delta) {
    if (locked || !selected?.parentNode) return;
    const siblings = [...selected.parentNode.children], index = siblings.indexOf(selected), next = siblings[index + delta];
    if (!next) return;
    checkpoint();
    if (delta < 0) selected.parentNode.insertBefore(selected, next);
    else selected.parentNode.insertBefore(next, selected);
    changed();
  }
  function insertSubtree(parent, node, before = null) {
    parent.insertBefore(node, before);
    let fits;
    try {
      fits = withinLimits(documentXml);
    } finally {
      node.remove();
    }
    if (!fits) {
      status.textContent = 'This insertion would exceed the layout limits';
      return;
    }
    checkpoint();
    parent.insertBefore(node, before);
    selected = node;
    changed();
  }
  function duplicateSelection() {
    if (locked || !documentXml || !selected?.parentElement) return;
    const root = documentXml.documentElement;
    const parent = selected.parentElement;
    if (!root.contains(selected)) return;
    const system = isPortableLayout() ? root.getAttribute('data-gregui-system') : null;
    if ((system === 'ugui' && parent === root && selected.localName === 'Canvas')
      || (system === 'imgui' && !validImguiPlacement(parent, selected.localName))
      || (!system && (selected.localName === 'Style'
        || (selected.namespaceURI === 'UnityEngine.UIElements' && ['Columns', 'AttributeOverrides'].includes(selected.localName))
        || !validToolkitPlacement(parent, selected.localName, selected.namespaceURI)))) {
      status.textContent = 'This element cannot be duplicated here';
      return;
    }
    const copy = selected.cloneNode(true);
    if (system === 'ugui') {
      const used = usedUguiObjectIds();
      const remapped = new Map();
      const nodes = [copy, ...copy.querySelectorAll('*')];
      for (const node of nodes) {
        if (!node.hasAttribute(uguiObjectId)) continue;
        const id = nextUguiObjectId(used);
        remapped.set(node.getAttribute(uguiObjectId), id);
        node.setAttribute(uguiObjectId, id);
      }
      for (const node of nodes) {
        const components = readComponentStack(node);
        let updated = false;
        for (const component of components) {
          for (const [name] of uguiReferenceFields[componentKind(component.type)] || []) {
            const replacement = remapped.get(component.attributes[name]);
            if (!replacement) continue;
            component.attributes[name] = replacement;
            updated = true;
          }
        }
        if (updated) node.setAttribute('data-gregui-components', JSON.stringify(components));
      }
    }
    const usedNames = new Set([...root.querySelectorAll('[name]')].map(node => node.getAttribute('name')));
    if (root.hasAttribute('name')) usedNames.add(root.getAttribute('name'));
    const nextSuffix = new Map();
    for (const node of [copy, ...copy.querySelectorAll('[name]')]) {
      const name = node.getAttribute('name');
      if (!name) continue;
      const base = `${name}-copy`;
      let suffix = nextSuffix.get(base) || 1;
      let candidate = suffix === 1 ? base : `${base}-${suffix}`;
      while (usedNames.has(candidate)) candidate = `${base}-${++suffix}`;
      nextSuffix.set(base, suffix + 1);
      usedNames.add(candidate);
      node.setAttribute('name', candidate);
    }
    insertSubtree(parent, copy, selected.nextSibling);
  }
  function addBlock(tag, isToolkit = false) {
    if (locked) return;
    if (!documentXml || !selected) { status.textContent = 'Select a parent container first'; return; }
    if (tag.length > 128 || !(isPortableLayout() ? /^[A-Za-z_][\w.-]*$/ : /^[A-Za-z_][\w:.-]*$/).test(tag)) { status.textContent = 'Enter a valid element name (up to 128 characters)'; return; }
    const type = tag.slice(tag.lastIndexOf(':') + 1);
    const system = isPortableLayout() ? documentXml.documentElement.getAttribute('data-gregui-system') : '';
    const candidateNamespace = isToolkit ? 'UnityEngine.UIElements' : namespaceFor(tag, selected)?.namespace;
    if (candidateNamespace === undefined || candidateNamespace === null) { status.textContent = 'The required element namespace is not declared'; return; }
    const templateDeclaration = !isPortableLayout() && type === 'Template' && candidateNamespace === 'UnityEngine.UIElements';
    const fixedImguiControl = isPortableLayout() && documentXml.documentElement.getAttribute('data-gregui-system') === 'imgui' && imguiFixedTypes.has(type) && type !== 'GUIArea';
    const insertionParent = templateDeclaration ? documentXml.documentElement : fixedImguiControl && selected.localName !== 'GUIArea' && selected.localName !== 'GUIWindow' ? selected.parentNode : selected;
    if (!canAcceptBlock(insertionParent, tag, isToolkit || templateDeclaration)) { status.textContent = 'Choose a compatible layout container before adding this block'; return; }
    checkpoint();
    const elementName = templateDeclaration && !isToolkit ? toolkitElementName(type, documentXml.documentElement) : isToolkit ? toolkitElementName(tag, selected) : tag;
    const qualified = isToolkit || templateDeclaration
      ? { qualifiedName: elementName, namespace: 'UnityEngine.UIElements' }
      : namespaceFor(elementName, selected);
    if (!qualified) { undo.pop(); status.textContent = 'The required element namespace is not declared'; return; }
    const node = documentXml.createElementNS(qualified.namespace || null, qualified.qualifiedName);
    if (qualified.namespace === 'UnityEngine.UIElements') {
      if (['Label', 'Button', 'RepeatButton', 'Foldout'].includes(type)) node.setAttribute('text', type === 'Button' || type === 'RepeatButton' ? 'New button' : type === 'Foldout' ? 'Section' : 'Text');
      if (type === 'Foldout') node.setAttribute('value', 'true');
      if (['TextField', 'Toggle', 'RadioButton', 'RadioButtonGroup', 'DropdownField', 'EnumField', 'IntegerField', 'UnsignedIntegerField', 'LongField', 'UnsignedLongField', 'FloatField', 'DoubleField', 'Hash128Field', 'Vector2Field', 'Vector2IntField', 'Vector3Field', 'Vector3IntField', 'Vector4Field', 'RectField', 'RectIntField', 'BoundsField', 'BoundsIntField'].includes(type)) node.setAttribute('label', type.replace(/([a-z])([A-Z])/g, '$1 $2'));
      if (['Toggle', 'RadioButton'].includes(type)) node.setAttribute('value', 'false');
      if (type === 'TextField') node.setAttribute('value', '');
      if (['DropdownField', 'RadioButtonGroup'].includes(type)) { node.setAttribute('choices', 'Option 1,Option 2'); node.setAttribute('value', type === 'DropdownField' ? 'Option 1' : '0'); }
      if (['IntegerField', 'UnsignedIntegerField', 'LongField', 'UnsignedLongField', 'FloatField', 'DoubleField'].includes(type)) node.setAttribute('value', '0');
      if (['Slider', 'SliderInt'].includes(type)) { node.setAttribute('low-value', '0'); node.setAttribute('high-value', '100'); node.setAttribute('value', '50'); }
      if (type === 'MinMaxSlider') { node.setAttribute('min-value', '25'); node.setAttribute('max-value', '75'); node.setAttribute('low-limit', '0'); node.setAttribute('high-limit', '100'); }
      if (type === 'ProgressBar') { node.setAttribute('title', 'Progress'); node.setAttribute('low-value', '0'); node.setAttribute('high-value', '100'); node.setAttribute('value', '50'); }
      if (['ListView', 'TreeView', 'MultiColumnListView'].includes(type)) { node.setAttribute('fixed-item-height', '24'); node.setAttribute('virtualization-method', 'FixedHeight'); }
      if (type === 'Template') {
        node.setAttribute('name', uniqueElementValue(documentXml.documentElement, 'Template', 'name', 'ReusableTemplate'));
        node.setAttribute('src', 'ReusableTemplate.uxml');
      }
      if (type === 'Instance') {
        const firstTemplate = [...documentXml.documentElement.children].find(child => child.namespaceURI === 'UnityEngine.UIElements' && child.localName === 'Template' && child.getAttribute('name')?.trim());
        const templateName = firstTemplate?.getAttribute('name') || 'ReusableTemplate';
        node.setAttribute('template', templateName);
        node.setAttribute('name', uniqueElementValue(selected, 'Instance', 'name', `${templateName}Instance`));
      }
      if (type === 'AttributeOverrides') node.setAttribute('element-name', 'target-element');
      if (type === 'Column') { node.setAttribute('name', uniqueElementValue(selected, 'Column', 'name', 'column')); node.setAttribute('title', 'Column'); node.setAttribute('width', '160'); }
    } else if (isPortableLayout()) {
      if (imguiFixedTypes.has(type)) {
        const area = type === 'GUIArea';
        node.setAttribute('x', area ? '0' : '24'); node.setAttribute('y', area ? '0' : String(24 + Math.max(0, [...insertionParent.children].length) * 42));
        node.setAttribute('width', area ? '1280' : type === 'GUIWindow' ? '360' : '220'); node.setAttribute('height', area ? '720' : type === 'GUIWindow' ? '240' : '36');
        if (type === 'GUIWindow') node.setAttribute('text', 'Window');
        if (['GUILabel', 'GUIBox', 'GUIButton', 'GUIRepeatButton', 'GUIToggle'].includes(type)) node.setAttribute('text', type === 'GUIButton' ? 'Button' : type === 'GUIRepeatButton' ? 'Hold' : type === 'GUIBox' ? 'Box' : type === 'GUIToggle' ? 'Option' : 'Label');
        if (['GUITextField', 'GUITextArea', 'GUIPasswordField'].includes(type)) node.setAttribute('value', '');
        if (type === 'GUIToggle') node.setAttribute('value', 'false');
        if (['GUIHorizontalSlider', 'GUIVerticalSlider', 'GUIHorizontalScrollbar', 'GUIVerticalScrollbar'].includes(type)) { node.setAttribute('minValue', '0'); node.setAttribute('maxValue', '100'); node.setAttribute('value', '50'); }
        if (['GUIHorizontalScrollbar', 'GUIVerticalScrollbar'].includes(type)) node.setAttribute('size', '12');
        if (['GUISelectionGrid', 'GUIToolbar'].includes(type)) { node.setAttribute('choices', 'Option 1,Option 2,Option 3'); node.setAttribute('columns', '3'); }
      }
      if (['Text', 'Label', 'Button', 'RepeatButton', 'Box'].includes(type)) node.setAttribute('text', type === 'Button' ? 'Continue' : type === 'RepeatButton' ? 'Hold' : type === 'Box' ? 'Box' : type === 'Text' || type === 'Label' ? 'Text' : 'Button');
      if (type === 'TextMeshProUGUI') node.setAttribute('text', 'Text');
      if (isUguiInputType(type) || ['TextArea', 'PasswordField'].includes(type)) node.setAttribute('value', '');
      if (type === 'Toggle') node.setAttribute('value', 'false');
      if (['Slider', 'HorizontalSlider', 'VerticalSlider', 'Scrollbar'].includes(type)) { node.setAttribute('minValue', '0'); node.setAttribute('maxValue', '1'); node.setAttribute('value', '0.5'); }
      if (['HorizontalScrollbar', 'VerticalScrollbar'].includes(type)) { node.setAttribute('minValue', '0'); node.setAttribute('maxValue', '100'); node.setAttribute('value', '0'); node.setAttribute('size', '1'); }
      if (['SelectionGrid', 'Toolbar', 'Dropdown'].includes(type)) node.setAttribute('choices', 'Option 1,Option 2');
      if (type === 'Panel') node.setAttribute('style', 'padding: 16px;');
      if (type === 'CanvasGroup') { node.setAttribute('alpha', '1'); node.setAttribute('interactable', 'true'); node.setAttribute('blocksRaycasts', 'true'); }
      if (type === 'GridLayout') { node.setAttribute('cellWidth', '100'); node.setAttribute('cellHeight', '100'); node.setAttribute('spacingX', '8'); node.setAttribute('spacingY', '8'); node.setAttribute('constraintCount', '2'); }
      if (type === 'Canvas' && system === 'ugui') {
        node.setAttribute('renderMode', 'ScreenSpaceOverlay'); node.setAttribute('pixelPerfect', 'false');
        node.setAttribute('planeDistance', '100'); node.setAttribute('sortingOrder', '0'); node.setAttribute('overrideSorting', 'false'); node.setAttribute('targetDisplay', '0');
        node.setAttribute('data-gregui-components', JSON.stringify([
          { type: 'CanvasScaler', attributes: componentDefaults('CanvasScaler') },
          { type: 'GraphicRaycaster', attributes: {} },
        ]));
      }
    }
    if (templateDeclaration) {
      const root = documentXml.documentElement;
      const firstVisual = [...root.children].find(child => !['Style', 'Template'].includes(child.localName));
      root.insertBefore(node, firstVisual || null);
      selected = firstVisual || root;
    } else {
      insertionParent.append(node);
      selected = node;
    }
    changed();
  }
  const toolkitPaletteCatalog = [
    ['Layout', [
      ['VisualElement', 'Container'], ['BindableElement', 'Bindable element'], ['Box', 'Box'],
      ['ScrollView', 'Scroll view'], ['Scroller', 'Scroller'], ['TwoPaneSplitView', 'Two pane split'],
      ['GroupBox', 'Group box'], ['Foldout', 'Foldout'], ['TabView', 'Tab view'], ['Tab', 'Tab'],
      ['TemplateContainer', 'Template container'], ['TextElement', 'Text element'], ['IMGUIContainer', 'IMGUI container'],
    ]],
    ['Text & display', [
      ['Label', 'Text'], ['Button', 'Button'], ['RepeatButton', 'Repeat button'], ['Image', 'Image'], ['HelpBox', 'Help box'], ['ProgressBar', 'Progress bar'],
    ]],
    ['Input fields', [
      ['TextField', 'Text field'], ['Toggle', 'Toggle'], ['RadioButton', 'Radio button'], ['RadioButtonGroup', 'Radio group'],
      ['DropdownField', 'Dropdown'], ['EnumField', 'Enum field'],
      ['IntegerField', 'Integer field'], ['UnsignedIntegerField', 'Unsigned integer field'], ['LongField', 'Long field'], ['UnsignedLongField', 'Unsigned long field'], ['FloatField', 'Float field'], ['DoubleField', 'Double field'], ['Hash128Field', 'Hash128 field'],
      ['Vector2Field', 'Vector2 field'], ['Vector2IntField', 'Vector2Int field'], ['Vector3Field', 'Vector3 field'], ['Vector3IntField', 'Vector3Int field'], ['Vector4Field', 'Vector4 field'],
      ['RectField', 'Rect field'], ['RectIntField', 'RectInt field'], ['BoundsField', 'Bounds field'], ['BoundsIntField', 'BoundsInt field'],
    ]],
    ['Ranges & collections', [
      ['Slider', 'Slider'], ['SliderInt', 'Integer slider'], ['MinMaxSlider', 'Min–max slider'],
      ['ListView', 'List view'], ['TreeView', 'Tree view'], ['MultiColumnListView', 'Multi-column list'], ['MultiColumnTreeView', 'Multi-column tree'],
      ['ToggleButtonGroup', 'Toggle button group'], ['PopupWindow', 'Popup window'],
    ]],
    ['Reusable UXML & columns', [
      ['Template', 'UXML template'], ['Instance', 'Template instance'],
      ['AttributeOverrides', 'Template attribute override'], ['Columns', 'Columns definition'], ['Column', 'Column definition'],
    ]],
  ];
  const uguiPaletteCatalog = [
    ['Structure & layout', [['Canvas', 'Canvas'], ['Rect', 'RectTransform'], ['Panel', 'Panel'], ['HorizontalLayout', 'Horizontal layout'], ['VerticalLayout', 'Vertical layout'], ['GridLayout', 'Grid layout'], ['ScrollView', 'Scroll view'], ['ContentSizeFitter', 'Content size fitter'], ['LayoutElement', 'Layout element'], ['CanvasGroup', 'Canvas group']]],
    ['Text & graphics', [['TextMeshProUGUI', 'Text (TMP)'], ['Text', 'Text (Legacy)'], ['Image', 'Image'], ['RawImage', 'Raw image'], ['Mask', 'Mask'], ['RectMask2D', 'Rect mask']]],
    ['Controls', [['Button', 'Button'], ['Toggle', 'Toggle'], ['Slider', 'Slider'], ['Scrollbar', 'Scrollbar'], ['Dropdown', 'Dropdown (Legacy)'], ['TMP_InputField', 'Input field (TMP)'], ['InputField', 'Input field (Legacy)']]],
  ];
  const imguiPaletteCatalog = [
    ['Fixed position · GUI', [['GUIArea', 'Screen/group area'], ['GUIWindow', 'Movable window · Rect'], ['GUILabel', 'Label · Rect'], ['GUIBox', 'Box · Rect'], ['GUIButton', 'Button · Rect'], ['GUIRepeatButton', 'Repeat button · Rect'], ['GUIToggle', 'Toggle · Rect'], ['GUITextField', 'Text field · Rect'], ['GUITextArea', 'Text area · Rect'], ['GUIPasswordField', 'Password field · Rect'], ['GUIHorizontalSlider', 'Horizontal slider · Rect'], ['GUIVerticalSlider', 'Vertical slider · Rect'], ['GUIHorizontalScrollbar', 'Horizontal scrollbar · Rect'], ['GUIVerticalScrollbar', 'Vertical scrollbar · Rect'], ['GUISelectionGrid', 'Selection grid · Rect'], ['GUIToolbar', 'Toolbar · Rect']]],
    ['Layout', [['VerticalGroup', 'Vertical group'], ['HorizontalGroup', 'Horizontal group'], ['Area', 'Area'], ['ScrollView', 'Scroll view'], ['Space', 'Space'], ['FlexibleSpace', 'Flexible space'], ['Window', 'Window']]],
    ['Display', [['Label', 'Label'], ['Box', 'Box'], ['SelectionGrid', 'Selection grid'], ['Toolbar', 'Toolbar']]],
    ['Controls', [['Button', 'Button'], ['RepeatButton', 'Repeat button'], ['Toggle', 'Toggle'], ['TextField', 'Text field'], ['TextArea', 'Text area'], ['PasswordField', 'Password field'], ['HorizontalSlider', 'Horizontal slider'], ['VerticalSlider', 'Vertical slider'], ['HorizontalScrollbar', 'Horizontal scrollbar'], ['VerticalScrollbar', 'Vertical scrollbar']]],
  ];
  const layoutRecipes = {
    uitoolkit: [
      ['Confirmation', ['VisualElement', { class: 'greg-section' }, [
        ['Label', { text: 'Confirm action', class: 'greg-section-title' }],
        ['Label', { text: 'Review this action before continuing.' }],
        ['VisualElement', { class: 'greg-row', style: 'flex-direction: row; flex-wrap: wrap;' }, [
          ['Button', { text: 'Cancel', class: 'greg-button' }],
          ['Button', { text: 'Confirm', class: 'greg-button greg-primary' }],
        ]],
      ]]],
      ['Progress panel', ['VisualElement', { class: 'greg-section' }, [
        ['Label', { text: 'Operation status', class: 'greg-section-title' }],
        ['ProgressBar', { title: 'Working', 'low-value': '0', 'high-value': '100', value: '50', class: 'greg-progress' }],
      ]]],
    ],
    ugui: [
      ['Confirmation', ['VerticalLayout', { spacing: '8' }, [
        ['Text', { text: 'Confirm action' }],
        ['Text', { text: 'Review this action before continuing.' }],
        ['HorizontalLayout', { spacing: '8' }, [
          ['Button', { text: 'Cancel' }],
          ['Button', { text: 'Confirm' }],
        ]],
      ]]],
      ['Form row', ['HorizontalLayout', { spacing: '8' }, [
        ['Text', { text: 'Name' }],
        ['InputField', { value: '' }],
      ]]],
    ],
    imgui: [
      ['Confirmation · GUILayout', ['VerticalGroup', {}, [
        ['Label', { text: 'Confirm action' }],
        ['HorizontalGroup', {}, [
          ['Button', { text: 'Cancel' }],
          ['Button', { text: 'Confirm' }],
        ]],
      ]]],
      ['Confirmation · fixed window', ['GUIWindow', { text: 'Confirm action', x: '24', y: '24', width: '360', height: '150' }, [
        ['GUILabel', { text: 'Review this action before continuing.', x: '12', y: '30', width: '336', height: '30' }],
        ['GUIButton', { text: 'Cancel', x: '12', y: '76', width: '156', height: '32' }],
        ['GUIButton', { text: 'Confirm', x: '180', y: '76', width: '156', height: '32' }],
      ]]],
    ],
  };
  const toolkitRecipeContainers = new Set(['VisualElement', 'BindableElement', 'Box', 'ScrollView', 'GroupBox', 'Foldout', 'Tab']);
  function addLayoutRecipe(recipe) {
    if (locked || !documentXml || !selected) return;
    const toolkit = !isPortableLayout();
    const parent = [selected, selected.parentElement].find(node => {
      if (!canAcceptBlock(node, recipe[0], toolkit)) return false;
      return !toolkit || node === documentXml.documentElement || toolkitRecipeContainers.has(node.localName);
    });
    if (!parent) {
      status.textContent = recipe[0] === 'GUIWindow'
        ? 'Add or select a fixed IMGUI screen area first'
        : 'Select a compatible container for this layout preset';
      return;
    }
    const namespace = toolkit ? 'UnityEngine.UIElements' : null;
    const prefix = namespace && parent.lookupPrefix(namespace);
    const create = ([type, attributes, children = []]) => {
      const node = documentXml.createElementNS(namespace, prefix ? `${prefix}:${type}` : type);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      for (const child of children) node.append(create(child));
      return node;
    };
    insertSubtree(parent, create(recipe));
  }
  const palette = document.querySelector('#palette');
  const paletteTitle = document.createElement('strong');
  paletteTitle.textContent = 'Blocks';
  const paletteSearch = document.createElement('input');
  paletteSearch.type = 'search';
  paletteSearch.id = 'paletteSearch';
  paletteSearch.placeholder = 'Find a block…';
  paletteSearch.setAttribute('aria-label', 'Filter UI blocks');
  const paletteGroups = [];
  const paletteCategories = document.createElement('div');
  paletteCategories.className = 'palette-categories';
  paletteCategories.setAttribute('role', 'group');
  paletteCategories.setAttribute('aria-label', 'Block categories');
  const paletteResults = document.createElement('div');
  paletteResults.className = 'palette-results';
  const customBlock = document.createElement('button');
  customBlock.type = 'button'; customBlock.id = 'custom'; customBlock.textContent = 'Custom block';
  customBlock.title = 'Add a generic block, then set its Unity element type in the Inspector';
  customBlock.onclick = () => addBlock(isPortableLayout() ? 'Panel' : 'VisualElement', !isPortableLayout());
  const emptyPalette = document.createElement('span');
  emptyPalette.className = 'palette-empty';
  emptyPalette.textContent = 'No matching blocks or presets';
  let paletteSystemKey = '', activeCategory;
  function filterPalette() {
    const query = paletteSearch.value.trim().toLowerCase();
    let visible = 0;
    for (const { category, buttons } of paletteGroups) {
      const active = activeCategory === category;
      category.setAttribute('aria-pressed', String(active && !query));
      for (const button of buttons) {
        const label = `${button.dataset.tag || ''} ${button.textContent}`.toLowerCase();
        button.hidden = query ? !label.includes(query) : !active;
        if (!button.hidden) visible++;
      }
    }
    customBlock.hidden = Boolean(query) && !'custom block'.includes(query);
    emptyPalette.hidden = visible > 0 || !customBlock.hidden;
  }
  paletteSearch.addEventListener('input', filterPalette);
  function rebuildPalette() {
    paletteSystemKey = isPortableLayout() ? documentXml.documentElement.getAttribute('data-gregui-system') || 'ugui' : 'uitoolkit';
    const catalog = paletteSystemKey === 'uitoolkit' ? toolkitPaletteCatalog : paletteSystemKey === 'imgui' ? imguiPaletteCatalog : uguiPaletteCatalog;
    paletteGroups.length = 0;
    paletteSearch.value = '';
    paletteCategories.replaceChildren();
    paletteResults.replaceChildren();
    palette.replaceChildren(paletteTitle, paletteSearch, paletteCategories, paletteResults);
    const addCategory = (label, buttons) => {
      const category = document.createElement('button');
      category.type = 'button';
      category.textContent = label;
      category.onclick = () => {
        activeCategory = category;
        paletteSearch.value = '';
        filterPalette();
      };
      paletteCategories.append(category);
      paletteResults.append(...buttons);
      paletteGroups.push({ category, buttons });
    };
    for (const [groupName, entries] of catalog) {
      const buttons = entries.map(([tag, title]) => {
        const button = document.createElement('button'); button.type = 'button'; button.dataset.tag = tag; button.textContent = title;
        button.draggable = true;
        button.ondragstart = event => {
          if (locked || !documentXml) { event.preventDefault(); return; }
          draggingNode = null; draggingPaletteTag = tag;
          event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('text/plain', tag);
        };
        button.ondragend = () => { draggingPaletteTag = ''; draggingNode = null; clearDropTargets(); };
        button.title = `Add Unity ${paletteSystemKey === 'uitoolkit' ? 'UI Toolkit' : paletteSystemKey === 'imgui' ? 'IMGUI' : 'uGUI'} ${tag}`;
        button.onclick = () => addBlock(tag, !isPortableLayout());
        return button;
      });
      addCategory(groupName, buttons);
    }
    const recipes = (layoutRecipes[paletteSystemKey] || []).map(([title, recipe]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = title;
      button.onclick = () => addLayoutRecipe(recipe);
      return button;
    });
    addCategory('Layout presets', recipes);
    paletteResults.append(customBlock, emptyPalette);
    activeCategory = paletteGroups[0].category;
    filterPalette();
  }
  rebuildPalette();
  document.querySelector('#up').onclick = () => move(-1);
  document.querySelector('#down').onclick = () => move(1);
  const addHierarchyAction = (label, hint, run) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = hint;
    button.onclick = run;
    document.querySelector('#remove').before(button);
  };
  addHierarchyAction('Nest', 'Move into the previous sibling', () => {
    if (locked || !selected) return;
    let parent = selected.previousElementSibling;
    while (!isPortableLayout() && parent?.localName === 'Style') parent = parent.previousElementSibling;
    if (canMoveHierarchyNode(selected, parent, null)) moveHierarchyNode(selected, { parent, before: null });
    else status.textContent = 'The previous sibling cannot contain this element';
  });
  addHierarchyAction('Unnest', 'Move after the current parent', () => {
    if (locked || !selected) return;
    const currentParent = selected.parentElement;
    const parent = currentParent?.parentElement;
    const before = currentParent?.nextSibling;
    if (canMoveHierarchyNode(selected, parent, before)) moveHierarchyNode(selected, { parent, before });
    else status.textContent = 'This element cannot move out of its current parent';
  });
  addHierarchyAction('Duplicate', 'Duplicate the selected element and its children', duplicateSelection);
  document.querySelector('#remove').onclick = () => { if (!selected?.parentNode || selected === documentXml.documentElement) return; checkpoint(); const parent = selected.parentNode; selected.remove(); selected = parent; changed(); };
  function restoreHistory(from, to, backwards) {
    const entry = from.at(-1);
    if (locked || entry === undefined) return;
    if (typeof entry === 'string') {
      to.push(serialize());
      documentXml = parse(from.pop());
      selected = elements().find(node => node.localName !== 'Style') || documentXml?.documentElement || null;
      changed();
      return;
    }

    if (styleLocked || styleChoosing || styleConflict) return;
    if (entry.generation !== styleGeneration || uss.value !== (backwards ? entry.after : entry.before)) {
      discardStylesheetHistory();
      status.textContent = 'The USS draft changed. Geometry history was cleared.';
      return;
    }
    to.push(from.pop());
    applyStylesheetDraft(backwards ? entry.before : entry.after);
    status.textContent = styleDirty ? 'USS geometry changed · use Save USS to keep it' : 'USS restored to the saved version';
  }
  document.querySelector('#undo').onclick = () => restoreHistory(undo, redo, true);
  document.querySelector('#redo').onclick = () => restoreHistory(redo, undo, false);
  document.querySelector('#code').onclick = () => {
    if (source.hidden) { xml.value = documentXml ? serialize() : xml.value; setSourceOpen(true); return; }
    const parsed = parse(xml.value);
    if (!parsed || !withinLimits(parsed)) { status.textContent = `Fix ${isPortableLayout() ? 'JSON errors' : 'XML errors'} or builder limits before closing Source`; return; }
    checkpoint(); documentXml = parsed; selected = elements(parsed).find(node => node.localName !== 'Style') || parsed.documentElement; setSourceOpen(false); changed();
  };
  document.querySelector('#styles').onclick = () => {
    if (!styleSource.hidden) { styleSource.hidden = true; return; }
    styleSource.hidden = false;
    if (styleVersion < 0 && linkedReferences.length < 2) beginStyleChoice(linkedReferences[0]);
  };
  previewLinkedStack.onclick = () => {
    if (locked || styleChoosing || stackRequest || !linkedReferences.length) return;
    stackRequest = { id: crypto.randomUUID(), version };
    updateStylePreviewControls();
    styleFeedback.textContent = 'Loading linked styles…';
    styleFeedback.hidden = false;
    vscode.postMessage({ type: 'previewLinkedStyles', ...stackRequest, sources: linkedReferences });
  };
  clearLinkedStack.onclick = () => {
    if (locked || styleChoosing) return;
    linkedStack = [];
    linkedStyleGraph = [];
    linkedCascadeCache = undefined;
    stackRequest = undefined;
    invalidateBackgroundPreviews();
    render();
    styleFeedback.textContent = styleFileUri ? 'Previewing the selected USS' : 'Linked cascade disabled';
    styleFeedback.hidden = false;
  };
  document.querySelector('#chooseStyle').onclick = () => beginStyleChoice();
  document.querySelector('#closeStyle').onclick = () => { styleSource.hidden = true; };
  document.querySelector('#saveStyle').onclick = () => {
    if (styleLocked || styleVersion < 0) { status.textContent = 'Open a USS file before saving styles'; return; }
    if (uss.value.length > 512_000) { status.textContent = 'USS exceeds the 512 KB Builder limit'; return; }
    styleLocked = true; uss.disabled = true; document.querySelector('#saveStyle').disabled = true;
    status.textContent = 'Saving USS…';
    vscode.postMessage({ type: 'saveStyle', text: uss.value, version: styleVersion, generation: styleGeneration });
  };
  const exportLabel = target => target === 'imgui-game' ? 'Data Center IMGUI' : target.toUpperCase();
  function exportCode(target) {
    if (!documentXml) { status.textContent = 'Open a valid UI layout before exporting C#'; return; }
    const toNode = node => ({
      type: node.localName, name: node.getAttribute('name') || '', text: node.getAttribute('text') || '',
      value: node.getAttribute('value') || '', attributes: portableAttributes(node),
      className: node.getAttribute('class') || '', style: node.getAttribute('style') || '',
      components: isPortableLayout() && node.hasAttribute('data-gregui-components')
        ? decodeComponentStack(node.getAttribute('data-gregui-components'), documentXml.documentElement.getAttribute('data-gregui-system') || 'ugui')?.components || [] : [],
      children: [...node.children].map(toNode),
    });
    status.textContent = `Generating ${exportLabel(target)} C#…`;
    vscode.postMessage({ type: 'exportCode', target, version, layout: toNode(documentXml.documentElement) });
  }
  function compatibilityNode(node) {
    const attributes = Object.create(null);
    for (const attribute of [...node.attributes]) {
      if (attribute.namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
      attributes[attribute.name] = attribute.value;
    }
    return { type: node.localName, namespaceURI: node.namespaceURI || '', attributes, children: [...node.children].map(compatibilityNode) };
  }
  function requestGregCoreCheck(explicit) {
    clearTimeout(validationTimer);
    if (!documentXml || isPortableLayout() || locked) return;
    const requestId = ++validationRequestId;
    pendingValidationRequest = { requestId, revision: layoutRevision, explicit };
    if (explicit) {
      status.textContent = 'Checking GregCore screen structure…';
      status.title = '';
    }
    vscode.postMessage({ type: 'validateGregCore', requestId, revision: layoutRevision, version, sourceLength: serialize().length, layout: compatibilityNode(documentXml.documentElement) });
  }
  document.querySelector('#validateGregCore').onclick = () => requestGregCoreCheck(true);
  document.querySelector('#exportUgui').onclick = () => exportCode('ugui');
  document.querySelector('#exportImgui').onclick = () => exportCode('imgui');
  document.querySelector('#exportImguiGame')?.addEventListener('click', () => exportCode('imgui-game'));

  function applyStylesheetDraft(text, rules = window.GregUiStyles.parse(text, previewStyles)) {
    uss.value = text;
    lastValidStyleText = text;
    styleDirty = text !== savedStyleText;
    scheduleStyleDraftSave();
    document.querySelector('#saveStyle').disabled = styleLocked || styleConflict || !styleDirty;
    stylesheetRules = rules;
    invalidateBackgroundPreviews();
    render();
  }
  uss.addEventListener('input', () => {
    if (uss.value.length > 512_000) {
      uss.value = lastValidStyleText;
      status.textContent = 'USS is limited to 512 KB; the oversized edit was reverted';
      return;
    }
    discardStylesheetHistory();
    applyStylesheetDraft(uss.value);
    status.textContent = 'USS preview updated · unsaved';
  });
  document.querySelector('#apply').onclick = () => {
    const parsed = parse(xml.value);
    if (!parsed || !withinLimits(parsed)) { status.textContent = 'Invalid XML or layout exceeds builder limits'; return; }
    if (documentXml) checkpoint();
    documentXml = parsed; selected = null; setSourceOpen(false); changed();
  };
  window.addEventListener('message', event => {
    const message = event.data;
    if (message.type === 'templatePreview') {
      if (!templateRequest || message.id !== templateRequest.id || message.version !== templateRequest.version) return;
      templateRequest = undefined;
      if (message.version !== version || typeof message.error === 'string') {
        render();
        const reason = message.error || 'Layout changed. Refresh the template preview.';
        status.textContent = templateFiles.some(file => file.root) ? `${reason} Keeping the previous preview.` : reason;
        return;
      }
      const { files, stylesheets, assets } = message;
      let remaining = 512_000;
      const parsed = parsePreviewStyles(message);
      if (!parsed || !Array.isArray(files) || !files.length || files.length > 9 || files[0]?.text !== ''
        || [...files].some(file => !file || typeof file.text !== 'string' || (remaining -= file.text.length) < 0
          || !validPreviewLinks(file.links, files.length) || !validPreviewLinks(file.styles, stylesheets.length)
          || !validPreviewLinks(file.assets, assets.length))) {
        render();
        status.textContent = 'Invalid linked template response';
        return;
      }
      const { graph: parsedStyles, imageLinks, imageCount: images } = parsed;
      const flattenedStyles = parsedStyles.map((_, index) => window.GregUiStyles.flattenImports(parsedStyles, index));
      templateFiles = files.map((file, index) => {
        const root = index > 0 ? parse(file.text)?.documentElement : null;
        return {
          root, length: file.text.length, count: root ? root.querySelectorAll('*').length + 1 : 0,
          links: new Map(file.links.map(link => [link.source, link.index])),
          styles: new Map(file.styles.map(link => [link.source, flattenedStyles[link.index].rules])),
          assets: imageLinks(file.assets),
          declarations: root ? templateDeclarations(root) : new Map(),
        };
      });
      render();
      const count = templateFiles.filter(file => file.root).length;
      const limited = message.limited || flattenedStyles.some(sheet => sheet.limited);
      status.textContent = count ? `Loaded ${count} linked UXML template${count === 1 ? '' : 's'}${stylesheets.length ? ` · ${stylesheets.length} USS` : ''}${images ? ` · ${images} image${images === 1 ? '' : 's'}` : ''}${limited ? ' · preview limit reached' : ''}`
        : 'No readable linked templates in this workspace';
      return;
    }
    if (message.type === 'themeArtworkPreview') {
      if (!themeArtworkRequest || message.id !== themeArtworkRequest.id) return;
      const { revision, version: requestedVersion } = themeArtworkRequest;
      themeArtworkRequest = null;
      if (locked || !knownThemeScreen || revision !== layoutRevision || version !== requestedVersion || message.version !== requestedVersion) {
        render();
        return;
      }
      if (message.error || message.cancelled || !Array.isArray(message.images) || message.images.length > themeArtworkNames.size) {
        render();
        if (typeof message.error === 'string') status.textContent = message.error;
        return;
      }
      themeArtwork.clear();
      let remaining = 4_194_304;
      for (const item of message.images) {
        if (!themeArtworkNames.has(item?.name) || themeArtwork.has(item.name)) continue;
        const asset = previewAsset(item, 2_800_000);
        if (!asset || asset.length > remaining) continue;
        remaining -= asset.length;
        themeArtwork.set(item.name, asset);
      }
      render();
      const skipped = Number.isSafeInteger(message.skipped) && message.skipped >= 0 && message.skipped <= themeArtworkNames.size ? message.skipped : 0;
      const missing = skipped + message.images.length - themeArtwork.size;
      if (themeArtwork.size && linkedReferences.length && !styleFileUri && !linkedStack.length && !stackRequest) previewLinkedStack.click();
      status.textContent = themeArtwork.size
        ? `${themeArtwork.size} theme artwork preview${themeArtwork.size === 1 ? '' : 's'} loaded${missing ? ` · ${missing} outside preview limits` : ''}`
        : 'No supported theme artwork to preview';
      return;
    }
    if (message.type === 'uguiImageChosen') {
      if (!imageChoice || message.id !== imageChoice.id) return;
      const { owner, revision, version: requestedVersion, apply } = imageChoice;
      imageChoice = null;
      if (locked || selected !== owner || layoutRevision !== revision || version !== requestedVersion || message.version !== requestedVersion) {
        renderInspector();
        return;
      }
      if (message.error || message.cancelled || typeof message.reference !== 'string' || message.reference.length > 256) {
        renderInspector();
        if (typeof message.error === 'string') status.textContent = message.error;
        return;
      }
      if (!apply(message.reference)) {
        renderInspector();
        return;
      }
      const asset = previewAsset(message.image);
      previewImages.delete(message.reference);
      if (asset) {
        previewImages.set(message.reference, asset);
        if (previewImages.size > 8) previewImages.delete(previewImages.keys().next().value);
      }
      render();
      status.textContent = asset ? 'Image assigned in layout' : 'Image assigned but outside the supported preview formats or limits';
      return;
    }
    if (message.type === 'previewImages') {
      if (!imageRequest || message.id !== imageRequest.id) return;
      const { sources, backgrounds, revision, version: requestedVersion, stylesheetRevision: requestedStylesheet } = imageRequest;
      imageRequest = null;
      if (revision !== layoutRevision || version !== requestedVersion || message.version !== requestedVersion) { render(); return; }
      if (message.busy === true) {
        render();
        status.textContent = 'Image previews are still loading. Try again when the current request finishes.';
        return;
      }
      previewImages.clear();
      previewBackgrounds.clear();
      if (message.eligible === true && Array.isArray(message.images) && message.images.length <= 8) {
        for (const item of message.images) {
          if (!item) continue;
          const background = item.background === true;
          if (background ? requestedStylesheet !== stylesheetRevision || !backgrounds.has(item.source) : !sources.has(item.source)) continue;
          const asset = previewAsset(item);
          if (asset) (background ? previewBackgrounds : previewImages).set(item.source, asset);
        }
      }
      render();
      status.textContent = message.eligible === true
        ? `${previewImages.size + previewBackgrounds.size} of ${sources.size + backgrounds.size} image previews loaded`
        : 'Image preview requires a saved layout inside a trusted local workspace';
      return;
    }
    if (message.type === 'error') { status.textContent = message.message; return; }
    if (message.type === 'exportError') { status.textContent = message.message; return; }
    if (message.type === 'exported') { status.textContent = `${exportLabel(message.target)} C# opened in a new editor; Save As to choose its path.`; return; }
    if (message.type === 'linkedStylesPreview') {
      if (!stackRequest || message.id !== stackRequest.id || message.version !== stackRequest.version) return;
      stackRequest = undefined;
      updateStylePreviewControls();
      if (message.version !== version) {
        styleFeedback.textContent = 'Layout changed while loading styles. Refresh the cascade.';
        return;
      }
      if (typeof message.error === 'string') {
        styleFeedback.textContent = linkedStack.length ? `${message.error} Keeping the previous cascade.` : message.error;
        return;
      }
      const { roots, uris } = message;
      const parsed = parsePreviewStyles(message);
      let lastIndex = -1;
      if (!parsed || !Array.isArray(uris) || uris.length !== parsed.graph.length
        || [...uris].some(uri => typeof uri !== 'string' || !uri.startsWith('file:') || uri.length > 4096)
        || !validPreviewLinks(roots, parsed.graph.length) || roots.length > 8 || roots.some(sheet => {
          const index = linkedReferences.indexOf(sheet.source);
          if (index <= lastIndex) return true;
          lastIndex = index;
          return false;
        })) {
        styleFeedback.textContent = 'Invalid linked styles response';
        return;
      }
      linkedStack = roots;
      linkedPreviewLimited = message.limited === true;
      linkedStyleGraph = parsed.graph.map((sheet, index) => ({
        ...sheet, uri: uris[index],
        rules: isThemeStylesheet(uris[index]) ? sheet.rules.map(rule => ({ ...rule, themeBackground: true })) : sheet.rules,
      }));
      invalidateBackgroundPreviews();
      render();
      const limit = message.limited || linkedCascadeCache?.limited || activePreviewRules.length >= window.GregUiStyles.ruleLimit;
      styleFeedback.textContent = linkedStack.length
        ? `Previewing ${linkedStack.length} linked styles · ${linkedStyleGraph.length} files${limit ? ' · preview limit reached' : ''}`
        : 'No linked styles could be loaded from the workspace';
      status.textContent = styleFeedback.textContent;
      return;
    }
    if (message.type === 'styleError') {
      discardCurrentDraftOnAttach = false; endStyleChoice();
      const draft = vscode.getState()?.styleDraft;
      if (message.uri && draft?.dirty === true && draft.uri === message.uri && typeof draft.text === 'string' && draft.text.length <= 512_000 && Number.isInteger(draft.version)) {
        uss.value = draft.text; lastValidStyleText = draft.text; styleFileUri = draft.uri;
        styleVersion = draft.version; styleGeneration = message.generation; styleDirty = true;
        styleConflict = true; styleLocked = false; uss.disabled = false;
        stylesheetRules = parseStylesheet(uss.value); document.querySelector('#styleFile').textContent = 'Recovered USS draft';
        document.querySelector('#saveStyle').disabled = true; render();
      }
      styleFeedback.textContent = message.message;
      styleFeedback.hidden = false;
      status.textContent = message.message; return;
    }
    if (message.type === 'styleCancelled') { discardCurrentDraftOnAttach = false; endStyleChoice(); status.textContent = styleDirty ? 'USS draft kept unchanged' : 'No stylesheet selected'; return; }
    if (message.type === 'styleDocument') {
      endStyleChoice();
      styleFeedback.hidden = true;
      const draft = vscode.getState()?.styleDraft;
      const recoverDraft = !discardCurrentDraftOnAttach && draft?.dirty === true && draft.uri === message.uri
        && typeof draft.text === 'string' && draft.text.length <= 512_000 && Number.isInteger(draft.version);
      discardStylesheetHistory();
      savedStyleText = message.text.replace(/\r\n?/g, '\n');
      uss.value = recoverDraft ? draft.text : message.text;
      lastValidStyleText = uss.value;
      styleVersion = recoverDraft ? draft.version : message.version;
      styleGeneration = message.generation;
      styleLocked = false;
      styleDirty = recoverDraft;
      styleConflict = recoverDraft && styleVersion !== message.version;
      styleFileUri = typeof message.uri === 'string' ? message.uri : '';
      styleLinkedSource = typeof message.linkedSource === 'string' ? message.linkedSource : '';
      discardCurrentDraftOnAttach = false;
      uss.disabled = false;
      stylesheetRules = parseStylesheet(uss.value);
      document.querySelector('#styleFile').textContent = message.name || 'Selected USS';
      document.querySelector('#saveStyle').disabled = !styleDirty || styleConflict;
      render();
      status.textContent = styleConflict ? 'Recovered USS draft conflicts with the current file; copy and reconcile before replacing it.'
        : recoverDraft ? 'Recovered unsaved USS draft' : 'USS loaded · simplified preview rules active';
      persistStyleDraft();
      return;
    }
    if (message.type === 'styleSaved') {
      if (message.generation !== styleGeneration) return;
      if (message.oversized) {
        styleLocked = false; uss.disabled = false; document.querySelector('#saveStyle').disabled = false;
        status.textContent = 'USS exceeds the 512 KB document limit after line-ending normalization';
        return;
      }
      if (message.busy) {
        styleLocked = false; uss.disabled = false; document.querySelector('#saveStyle').disabled = styleConflict;
        status.textContent = 'Another file operation is in progress. You can try saving again.';
        return;
      }
      if (message.ok) { styleVersion = message.version; savedStyleText = uss.value; status.textContent = 'USS saved'; }
      else if (message.conflict) status.textContent = 'USS changed in VS Code. Copy this draft before reopening the current file to reconcile.';
      else if (message.diskSaveFailed) status.textContent = 'USS remains in VS Code’s buffer; save it from VS Code.';
      else status.textContent = 'USS save failed';
      styleDirty = !message.ok;
      styleConflict = Boolean(message.conflict);
      styleLocked = Boolean(message.diskSaveFailed);
      uss.disabled = styleLocked; document.querySelector('#saveStyle').disabled = styleLocked || styleConflict || !styleDirty;
      persistStyleDraft();
      return;
    }
    if (message.type === 'gregCoreValidation') {
      const pending = pendingValidationRequest;
      if (!pending || message.requestId !== pending.requestId || message.revision !== pending.revision) return;
      pendingValidationRequest = null;
      if (message.revision !== layoutRevision) return;
      const issues = Array.isArray(message.issues) && message.issues.length <= 32 && message.issues.every(item => typeof item === 'string')
        ? message.issues.map(item => item.slice(0, 512)) : ['Invalid validator response'];
      validationResult = { revision: layoutRevision, issues };
      renderPreviewStatus();
      if (pending.explicit) {
        status.textContent = issues.length ? `GregCore check found ${issues.length} issue${issues.length === 1 ? '' : 's'}` : 'GregCore screen structure passes the source contract';
        status.title = issues.join('\n');
      }
    } else if (message.type === 'document') {
      themeArtworkRequest = null;
      themeArtwork.clear();
      imageRequest = null;
      imageChoice = null;
      previewImages.clear();
      previewBackgrounds.clear();
      templateFiles = [];
      templateRequest = undefined;
      linkedStack = [];
      linkedStyleGraph = [];
      linkedCascadeCache = undefined;
      stackRequest = undefined;
      styleFeedback.hidden = true;
      filename = message.name || filename;
      version = message.version;
      clearTimeout(validationTimer);
      layoutRevision = 0;
      pendingValidationRequest = null;
      validationResult = null;
      knownThemeScreen = message.runtimeScreen === true;
      runtimeScreen = knownThemeScreen;
      status.title = '';
      if (message.format !== 'portable' && message.format !== 'uxml') { status.textContent = 'Unsupported GregUI document format'; return; }
      layoutKind = message.format;
      const title = document.querySelector('#layout-title');
      title.textContent = filename;
      title.title = filename;
      const portable = isPortableLayout();
      document.querySelector('#code').textContent = portable ? 'JSON source' : 'UXML';
      document.querySelector('#styles').hidden = portable;
      document.querySelector('#save').textContent = portable ? 'Save layout' : 'Save UXML';
      document.querySelector('#exportUgui').hidden = false;
      document.querySelector('#exportImgui').hidden = false;
      xml.setAttribute('aria-label', portable ? 'GregUI JSON layout source' : 'UXML source');
      document.querySelector('#apply').textContent = portable ? 'Apply valid JSON' : 'Apply valid UXML';
      documentXml = parse(message.text);
      if (!documentXml) { status.textContent = 'Layout parse error. Use Source to repair the document.'; xml.value = message.text; setSourceOpen(true); return; }
      selected = elements().find(node => node.localName !== 'Style') || documentXml.documentElement;
      rebuildPalette();
      render(); status.textContent = `Ready · ${portable ? `Unity ${documentXml.documentElement.getAttribute('data-gregui-system')}` : 'UI Toolkit'} layout`;
    } else if (message.type === 'saved') {
      if (message.busy) {
        unlockEditor();
        status.textContent = 'Another file operation is in progress. You can try saving again.';
        return;
      }
      if (message.ok && message.reopenSavedFile) {
        status.textContent = 'Layout saved. Open the saved file in the Builder to continue.';
      } else if (message.ok) {
        version = message.version;
        unlockEditor();
        status.textContent = 'Layout saved';
      } else if (message.conflict) {
        status.textContent = 'File changed in the editor. Reopen Builder to avoid overwriting those edits.';
        lockEditor();
      } else if (message.oversized) {
        unlockEditor(); status.textContent = 'Layout exceeds the 512 KB document limit after line-ending normalization';
      } else if (message.diskSaveFailed) {
        if (message.retryable) {
          version = message.version;
          unlockEditor();
          status.textContent = 'Layout is in the VS Code buffer. Try saving again.';
        } else {
          status.textContent = 'Could not save the layout to disk. Check the VS Code editor buffer before reopening the Builder.';
        }
      }
      else status.textContent = 'Save failed';
    }
  });
  document.querySelector('#save').onclick = () => {
    if (locked) return;
    if (styleDirty) { status.textContent = 'Save the USS edits or finish them before saving UXML'; return; }
    if (!documentXml) { status.textContent = 'Fix the UXML parse errors before saving'; return; }
    const text = serialize();
    if (text.length > 512_000 || !withinLimits(documentXml)) { status.textContent = 'Layout exceeds the GregUI builder limits'; return; }
    lockEditor(); status.textContent = 'Saving…';
    vscode.postMessage({ type: 'save', text, format: layoutKind, version });
  };
  vscode.postMessage({ type: 'ready' });
})();
