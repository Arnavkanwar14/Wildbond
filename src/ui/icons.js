// Type glyphs shared by every interface, drawn as strokes in currentColor.
const ICON = {
  fire: 'M12 3c1 4-3.5 6-3.5 10a3.5 3.5 0 0 0 7 0c0-1-.5-2-1-3 2 1 3.5 3.3 3.5 6A6 6 0 0 1 6 16c0-5.5 6-8 6-13z',
  water: 'M12 3c3.5 5 6 8.2 6 11.4a6 6 0 0 1-12 0C6 11.2 8.5 8 12 3z',
  grass: 'M5 19C5 10.5 11 5.5 19.5 4.5 18.5 13 13.5 19 5 19zm0 0 8.5-8.5',
  wind: 'M3 9h11a3 3 0 1 0-3-3M3 14h14.5a3 3 0 1 1-3 3M3 19h7',
  earth: 'M2.5 19.5 9 7.5l4 6 3-4 5.5 10z',
  origin: 'M12 3l2.3 6.4H21l-5.4 4 2.1 6.6L12 16l-5.7 4 2.1-6.6-5.4-4h6.7z',
  void: 'M15 3.5a8.5 8.5 0 1 0 5.8 14.7A7 7 0 0 1 15 3.5z',
  neutral: 'M12 4.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15z',
};

export const icon = (type) => `<svg viewBox="0 0 24 24" class="bt-icon"><path d="${ICON[type] || ICON.neutral}"/></svg>`;
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
