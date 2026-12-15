(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GregUiFields = api;
})(typeof globalThis === 'object' ? globalThis : null, function () {
  function create(document, isLocked) {
    function isTrueValue(value) { return String(value ?? '').trim().toLowerCase() === 'true'; }
    function isTrueAttribute(node, name) { return isTrueValue(node.getAttribute(name)); }
    function field(name, value, onChange, kind = 'text') {
      const wrap = document.createElement('label'); wrap.className = 'field';
      const caption = document.createElement('span'); caption.textContent = name;
      const input = document.createElement(kind === 'textarea' ? 'textarea' : 'input');
      if (kind === 'checkbox' || kind === 'portable-checkbox' || kind === 'portable-exact-checkbox') {
        input.type = 'checkbox';
        input.checked = kind === 'portable-checkbox'
          ? String(value ?? '').toLowerCase() === 'true'
          : kind === 'portable-exact-checkbox' ? value !== 'false' : isTrueValue(value);
        input.indeterminate = kind === 'checkbox' && value === null;
      } else if (kind === 'password') {
        input.type = 'password'; input.value = value;
      } else {
        if (kind === 'number') input.type = 'number';
        input.value = value;
      }
      input.disabled = isLocked();
      input.onchange = () => {
        const checkbox = kind === 'checkbox' || kind === 'portable-checkbox' || kind === 'portable-exact-checkbox';
        if (kind === 'checkbox') input.indeterminate = false;
        onChange(checkbox ? String(input.checked) : input.value);
      };
      wrap.append(caption, input); return wrap;
    }
    function choiceField(name, value, onChange, choices) {
      const wrap = document.createElement('label'); wrap.className = 'field';
      const caption = document.createElement('span'); caption.textContent = name;
      const select = document.createElement('select'); select.disabled = isLocked();
      const values = new Set(choices);
      const currentValue = String(value ?? '');
      if (!values.has(currentValue)) {
        const existing = document.createElement('option'); existing.value = currentValue;
        existing.textContent = currentValue ? `${currentValue} (custom)` : '(empty)'; select.append(existing);
      }
      for (const optionValue of choices) {
        const option = document.createElement('option'); option.value = optionValue; option.textContent = optionValue; select.append(option);
      }
      select.value = currentValue;
      select.onchange = () => onChange(select.value);
      wrap.append(caption, select); return wrap;
    }
    return { field, choiceField, isTrueValue, isTrueAttribute };
  }
  return { create };
});
