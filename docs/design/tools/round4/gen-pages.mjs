// Writes docs/design/artboards/round4/icon-<concept>.dc.html from one layout (UX-P7.4a, design-advisor opening ruling).
import { readFileSync, writeFileSync } from 'node:fs';
const root = 'docs/design/artboards/round4/';
const codicon = name => {
    const src = readFileSync(`node_modules/@vscode/codicons/src/icons/${name}.svg`, 'utf8');
    const viewBox = /viewBox="([^"]+)"/.exec(src)[1];
    const inner = src.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/ clip-rule="evenodd"/g, '');
    return (size, colour) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="${viewBox}" fill="${colour}" style="flex:none;display:block">${inner}</svg>`;
};
const icons = Object.fromEntries(['files', 'search', 'source-control', 'extensions', 'file', 'package', 'verified-filled'].map(n => [n, codicon(n)]));

const ACCENT = '#0E8F80';
// The tile rendering's constants, identical on every page (provisional; P7.4b's ruling fixes them).
const TILE_RADIUS = 0.1875; // of the tile's size
const GLYPH = 0.625;        // the glyph's size as a share of the tile's (inset 0.1875 each side)

const CONCEPTS = [
    { state: 'icon-box-list', file: 'box-list.svg', name: 'A, box and list', text: 'a lidded box whose body holds a three-line list' },
    { state: 'icon-nu-cup', file: 'nu-cup.svg', name: 'B, nU cup', text: 'a lowercase n and a U that cradles a small package' },
    { state: 'icon-stacked', file: 'stacked.svg', name: 'C, stacked packages', text: 'three stacked blocks, the top one carrying an up chevron' },
];

const page = concept => {
    const mask = (size, colour, extra = '') => `<span aria-hidden="true" style="flex:none;display:block;width:${size}px;height:${size}px;background-color:${colour};-webkit-mask:url(./${concept.file}) center / ${size}px ${size}px no-repeat;mask:url(./${concept.file}) center / ${size}px ${size}px no-repeat;${extra}"></span>`;
    // F1 and the Marketplace, card and tab renderings: the glyph in white on the accent tile.
    const tile = (size, extra = '') => `<span aria-hidden="true" style="flex:none;display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:${+(size * TILE_RADIUS).toFixed(2)}px;background:${ACCENT};${extra}">${mask(+(size * GLYPH).toFixed(2), '#FFFFFF')}</span>`;
    // F2 (artboard A's form) and F3: a neutral tile with radius 2 and a glyph of 20/36 of the tile in icon.foreground.
    const neutral = (size, glyph) => `<span aria-hidden="true" style="flex:none;display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:var(--nuiget-radius-icon);background:var(--nuiget-color-icon-tile)">${glyph}</span>`;
    const f2 = size => neutral(size, icons.package(+(size * 20 / 36).toFixed(2), 'var(--vscode-icon-foreground)'));
    const f3 = size => neutral(size, mask(+(size * 20 / 36).toFixed(2), 'var(--vscode-icon-foreground)'));
    const neighbour = (cls, size) => `<span aria-hidden="true" class="${cls}" style="flex:none;display:block;width:${size}px;height:${size}px;border-radius:var(--nuiget-radius-icon);background-size:${size}px ${size}px"></span>`;

    const caption = text => `<p style="margin:0 0 6px;font-size:11px;line-height:15px;color:var(--vscode-descriptionForeground)">${text}</p>`;
    const verified = icons['verified-filled'](12, 'var(--vscode-extensionIcon-verifiedForeground)');
    const row = (icon, name, meta, _size) => `<div style="height:72px;display:flex;align-items:center;padding-left:16px;box-sizing:border-box;min-width:0">${icon}<div style="margin-left:16px;min-width:0;flex:1"><div style="font-size:13px;line-height:20px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--vscode-foreground)">${name}</div><div style="display:flex;align-items:center;gap:4px;font-size:11px;line-height:24px;color:var(--vscode-descriptionForeground);white-space:nowrap;overflow:hidden">${meta}</div></div></div>`;
    const rows = size => [
        row(neighbour('nb-serilog', size), 'Serilog', `3.1.1 · ${verified}<span style="font-weight:600">Serilog Contributors</span>`, size),
        row(neighbour('nb-bson', size), 'Newtonsoft.Json.Bson', `1.0.3 · ${verified}<span style="font-weight:600">James Newton-King</span>`, size),
        row(tile(size), 'F1: the mark', 'a package without its own icon', size),
        row(f2(size), 'F2: the package codicon on the tile', 'a package without its own icon', size),
        row(f3(size), 'F3: the mark\'s glyph on the tile', 'a package without its own icon', size),
    ].join('');

    const actItem = (inner, active) => `<div style="position:relative;width:48px;height:48px;display:flex;align-items:center;justify-content:center">${active ? '<span style="position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--vscode-activityBar-activeBorder)"></span>' : ''}${inner}</div>`;
    const activityBar = hovered => `<div style="width:48px;background:var(--vscode-activityBar-background);border-right:1px solid var(--vscode-activityBar-border)">${[
        actItem(icons.files(24, 'var(--vscode-activityBar-inactiveForeground)')),
        actItem(icons.search(24, 'var(--vscode-activityBar-inactiveForeground)')),
        actItem(icons['source-control'](24, 'var(--vscode-activityBar-inactiveForeground)')),
        actItem(icons.extensions(24, 'var(--vscode-activityBar-inactiveForeground)')),
        actItem(mask(24, hovered ? 'var(--vscode-activityBar-foreground)' : 'var(--vscode-activityBar-inactiveForeground)')),
    ].join('')}</div>`;

    const tab = (icon, label, active) => `<div style="height:33px;display:flex;align-items:center;gap:6px;padding:0 10px;box-sizing:border-box;font-size:13px;border-right:1px solid var(--vscode-tab-border);${active ? 'background:var(--vscode-tab-activeBackground);color:var(--vscode-tab-activeForeground);box-shadow:inset 0 1px 0 var(--vscode-tab-activeBorderTop)' : 'background:var(--vscode-tab-inactiveBackground);color:var(--vscode-tab-inactiveForeground)'}">${icon}<span>${label}</span></div>`;
    const strip = icon => `<div style="height:33px;display:flex;background:var(--vscode-editorGroupHeader-tabsBackground);border-bottom:1px solid var(--vscode-editorGroupHeader-tabsBorder)">${tab(icons.file(16, 'var(--vscode-tab-inactiveForeground)'), 'Gateway.csproj', false)}${tab(icon, 'Manage NuGet Packages', true)}</div>`;

    const cardText = `<div style="min-width:0;flex:1"><div style="font-size:13px;line-height:18.2px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--vscode-foreground)">nUIget - A NuGet Package Manager</div><div style="font-size:13px;line-height:18.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--vscode-descriptionForeground)">Manage the NuGet packages of your .NET projects without leaving VS Code</div><div style="font-size:11px;line-height:24px;font-weight:600;color:var(--vscode-foreground)">Gasrulle</div></div>`;
    const card = `<div style="width:290px;height:72px;box-sizing:border-box;display:flex;align-items:flex-start;padding-left:16px;background:var(--vscode-sideBar-background)"><div style="margin-top:18px;margin-right:16px">${tile(36)}</div><div style="padding-top:5.5px;min-width:0;flex:1">${cardText.replace(/^<div style="min-width:0;flex:1">/, '<div>')}</div></div>`;
    const narrowCard = `<div style="width:239px;height:72px;box-sizing:border-box;display:flex;align-items:flex-start;padding-left:16px;background:var(--vscode-sideBar-background)"><div style="width:48px;height:72px;box-sizing:border-box;padding-top:10px">${tile(24, 'margin-right:8px')}</div><div style="padding-top:5.5px;min-width:0;flex:1">${cardText.replace(/^<div style="min-width:0;flex:1">/, '<div>')}</div></div>`;

    const marketplace = `<div class="mp-body" style="width:1136px;padding-bottom:32px"><div style="background:#1F1F1F;color:#FFFFFF;display:flex;align-items:center;gap:32px;padding:32px 40px">${tile(128)}<div><div style="font-size:28px;line-height:36px;font-weight:600">nUIget - A NuGet Package Manager</div><div style="font-size:14px;line-height:22px;opacity:0.8">Gasrulle</div><div style="font-size:14px;line-height:22px;opacity:0.8;max-width:640px">Manage the NuGet packages of your .NET projects without leaving VS Code.</div></div></div><div class="mp-text" style="padding:16px 40px 0;font-size:14px;line-height:22px">Overview · Version History · Q &amp; A · Rating &amp; Review</div></div>`;

    const composition = `Round 4, concept ${concept.name}: ${concept.text}. One source, ${concept.file} (24 grid, one fill), drawn on every surface as a CSS mask over a colour. The tile rendering (Marketplace, Extensions card, tab T1, fallback F1) is the glyph in #FFFFFF on a tile of the accent ${ACCENT}, radius ${TILE_RADIUS} and glyph ${GLYPH} of the tile's size; provisional, P7.4b's ruling fixes them. The neighbour icons are cut from the README pool's CI crops (resources/readme/main-marketing-installed and -browse at a3f6f0c6, run 47598790040). Activity bar 48/24, the tab's 16 and the card's 36 are not read in the exemplar (DS-ROW-1 gives 36); the narrow card's 24 is docs/design/workbench/modern.json exemplar.sideBarWidths.250. The Marketplace colours are a mock, not measured. The swatch icon-accent is the render's colour sample.`;

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Icon ${concept.name}</title><script src="./support.js"></script><link id="theme" rel="stylesheet" href="../../themes/dark-modern.css"><script>(function () { var query = new URLSearchParams(location.search); var theme = query.get('theme'); var look = query.get('look'); if (theme && /^[a-z0-9-]+$/.test(theme)) { document.getElementById('theme').href = '../../themes/' + theme + '.css'; } document.documentElement.dataset.theme = theme || 'dark-modern'; document.documentElement.dataset.look = look === 'classic' ? 'classic' : 'modern'; })();</script><link rel="stylesheet" href="../round1/tokens-A.css"><style>
/* Round 4 (UX-P7.4a): one layout for the three concept pages; only the glyph file, the title and data-composition differ. */
body { margin: 0; background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: 13px; color: var(--vscode-foreground); }
h2 { margin: 0 0 8px; font-size: 13px; line-height: 18px; font-weight: 600; }
.nb-serilog { background-image: url(./neighbours/serilog.dark-modern.png); }
.nb-bson { background-image: url(./neighbours/newtonsoft.json.bson.dark-modern.png); }
[data-theme="light-modern"] .nb-serilog { background-image: url(./neighbours/serilog.light-modern.png); }
[data-theme="light-modern"] .nb-bson { background-image: url(./neighbours/newtonsoft.json.bson.light-modern.png); }
/* The Marketplace page under its own dark and light themes: a mock, not measured. */
.mp-body { background: #1B1B1B; }
.mp-text { color: #CCCCCC; }
[data-theme="light-modern"] .mp-body { background: #FFFFFF; }
[data-theme="light-modern"] .mp-text { color: #1F1F1F; }
</style></head><body>
<div data-testid="icon-page" data-composition="${composition}" style="width:1200px;box-sizing:border-box;padding:24px 32px 32px;background:var(--vscode-editor-background)">
<div style="display:flex;align-items:center;gap:8px;margin-bottom:20px"><h2 style="margin:0;font-size:18px;line-height:24px">Round 4, concept ${concept.name}</h2><span data-testid="icon-accent" aria-hidden="true" style="display:block;width:16px;height:16px;background:${ACCENT}"></span><span style="font-size:11px;color:var(--vscode-descriptionForeground)">accent ${ACCENT} (provisional)</span></div>
<div style="display:flex;gap:40px;align-items:flex-start;margin-bottom:28px">
<section><h2>Activity bar</h2>${caption('At rest, then hovered. 48 / 24 not read in the exemplar;<br>colours from the theme dump (#868686 / #d7d7d7 dark, #616161 / #1f1f1f light).')}<div style="display:flex;gap:24px">${activityBar(false)}${activityBar(true)}</div></section>
<section style="flex:1;min-width:0"><h2>Editor tabs</h2>${caption('Strip 33 high (exemplar editorTabs); the tab icon 16 not read; the .csproj file icon comes from the icon theme, not read. T1 the tile, T2 the glyph in the accent.')}<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px">${strip(tile(16))}${strip(mask(16, ACCENT))}</div>
<h2>Extensions view card</h2>${caption('290 × 72 (exemplar extensionsRow) with the icon at 36 (DS-ROW-1, not read in the exemplar); 239 wide at 24 with 8 end padding (exemplar sideBarWidths.250).')}<div style="display:flex;gap:16px;align-items:flex-start">${card}${narrowCard}</div></section>
</div>
<div style="display:flex;gap:40px;align-items:flex-start;margin-bottom:28px">
<section><h2>Rows at 36</h2>${caption('Artboard A\'s comfortable row (no check column); Serilog and Newtonsoft.Json.Bson cut from the README pool crops.')}<div style="width:420px;background:var(--vscode-sideBar-background)">${rows(36)}</div></section>
<section><h2>Rows at 24</h2>${caption('A list pane of 250 or less (DS-ROW-6): the icon at 24.')}<div style="width:250px;background:var(--vscode-sideBar-background)">${rows(24)}</div></section>
</div>
<section><h2>Marketplace header mock</h2>${caption('The icon at 128 on the galleryBanner colour #1F1F1F (theme dark), over the Marketplace page in the render\'s theme; a mock, not measured.')}${marketplace}</section>
</div>
</body></html>
`;
};
for (const concept of CONCEPTS) {
    writeFileSync(`${root}${concept.state}.dc.html`, page(concept));
}
