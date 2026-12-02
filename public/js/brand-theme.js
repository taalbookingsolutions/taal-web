/*
 * A studio's own colours and type for its taal page, and for your view of it in admin. Colours are checked so text
 * stays readable: the main colour is darkened, if it must be, until white text on it and it as text on white both
 * pass WCAG AA. Type uses fonts already on the device, so nothing loads from anyone else.
 */
(function () {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const mix = (c, to, t) => c.map((v, i) => v + (to[i] - v) * t);
  const FONTS = {
    elegant: "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
    modern: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    bold: "'Arial Black', 'Helvetica Neue', Arial, system-ui, sans-serif",
  };
  function theme(b) {
    if (!b || !/^#[0-9a-f]{6}$/i.test(b.colour || '')) return null;
    const white = [255, 255, 255];
    let c = rgb(b.colour);
    // Dark enough to carry white text and to be read as text on white.
    for (let i = 0; i < 20 && contrast(c, white) < 4.6; i++) c = mix(c, [0, 0, 0], 0.08);
    const brand = rgb(b.colour);
    const lightBrand = contrast(brand, white) < 3;
    return {
      ink: hex(c), deep: hex(mix(c, [0, 0, 0], 0.25)), tint: hex(mix(c, white, 0.88)),
      band: hex(lightBrand ? c : brand), on: '#FFFFFF',
      accent: /^#[0-9a-f]{6}$/i.test(b.accent || '') ? b.accent : hex(mix(c, white, 0.6)),
      head: FONTS[b.font] || '', weight: b.font === 'bold' ? 800 : b.font === 'elegant' ? 600 : 650,
    };
  }
  window.taalBrand = { theme };
})();
