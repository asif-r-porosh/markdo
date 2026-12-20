/* constants.js - page sizes, margin presets, doc styles, regexes, storage keys, markdown renderer handle */

/* ------------------------------------------------------------ const ---- */
export var PAGE_SIZES = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  A5: [148, 210],
  A3: [297, 420]
};
export var MARGIN_PRESETS = { Narrow: 12, Normal: 20, Wide: 28 };

/* Document style presets (toolbar: Doc style). The colors live in CSS
 * under html[data-docstyle="..."]; this list drives the dropdown and
 * validates the value that travels in the settings comment. */
export var DOC_STYLES = [
  { v: 'default',          label: 'Default light',              group: 'Default', mode: 'light', paper: '#FFFFFF', text: '#111827' },
  { v: 'default-dark',     label: 'Default dark',               group: 'Default', mode: 'dark', paper: '#0F172A', text: '#E2E8F0' },
  { v: 'github',           label: 'GitHub light',               group: 'GitHub', mode: 'light', paper: '#FFFFFF', text: '#1F2328' },
  { v: 'github-dark',      label: 'GitHub dark',                group: 'GitHub', mode: 'dark', paper: '#0D1117', text: '#E6EDF3' },
  { v: 'academic',         label: 'Academic light',             group: 'Academic', mode: 'light', paper: '#FFFFFF', text: '#000000' },
  { v: 'academic-dark',    label: 'Academic dark',              group: 'Academic', mode: 'dark', paper: '#121212', text: '#EDEDED' },
  { v: 'sepia',            label: 'Sepia light',                group: 'Sepia', mode: 'light', paper: '#FBF7EE', text: '#4A3F35' },
  { v: 'sepia-dark',       label: 'Sepia dark',                 group: 'Sepia', mode: 'dark', paper: '#1E1913', text: '#E8DDC9' },
  { v: 'solarized',        label: 'Solarized light',            group: 'Solarized', mode: 'light', paper: '#FDF7E5', text: '#47565C' },
  { v: 'solarized-dark',   label: 'Solarized dark',             group: 'Solarized', mode: 'dark', paper: '#002B36', text: '#93A1A1' },
  { v: 'gruvbox-light',    label: 'Gruvbox light',              group: 'Gruvbox', mode: 'light', paper: '#FDF8E1', text: '#3C3836' },
  { v: 'gruvbox-dark',     label: 'Gruvbox dark',               group: 'Gruvbox', mode: 'dark', paper: '#282828', text: '#EBDBB2' },
  { v: 'catppuccin-latte',  label: 'Catppuccin Latte light',     group: 'Catppuccin', mode: 'light', paper: '#F6F7FA', text: '#4C4F69' },
  { v: 'catppuccin-mocha',  label: 'Catppuccin Mocha dark',      group: 'Catppuccin', mode: 'dark', paper: '#1E1E2E', text: '#CDD6F4' },
  { v: 'flexoki',          label: 'Flexoki light',              group: 'Flexoki', mode: 'light', paper: '#FFFCF0', text: '#100F0F' },
  { v: 'flexoki-dark',     label: 'Flexoki dark',               group: 'Flexoki', mode: 'dark', paper: '#100F0F', text: '#CECDC3' },
  { v: 'atom-light',       label: 'Atom One light',             group: 'Atom One', mode: 'light', paper: '#FAFAFA', text: '#383A42' },
  { v: 'atom-dark',        label: 'Atom One dark',              group: 'Atom One', mode: 'dark', paper: '#282C34', text: '#ABB2BF' },
  { v: 'nord-light',       label: 'Nord light',                 group: 'Nord', mode: 'light', paper: '#F6F7FA', text: '#2E3440' },
  { v: 'nord',             label: 'Nord dark',                  group: 'Nord', mode: 'dark', paper: '#2E3440', text: '#D8DEE9' },
  { v: 'alucard',          label: 'Alucard light',              group: 'Dracula', mode: 'light', paper: '#FFFBEB', text: '#1F1F1F' },
  { v: 'dracula',          label: 'Dracula dark',               group: 'Dracula', mode: 'dark', paper: '#282A36', text: '#F8F8F2' }
];
export var DEFAULT_DOC_STYLE = 'default';
export var PT_RE = /^\d+(\.\d+)?pt$/;
export var LH_RE = /^\d+(\.\d+)?$/;

export var LS_DOC = 'mdpdf.doc';
export var LS_CFG = 'mdpdf.cfg';
export var LS_SAVED = 'mdpdf.saved';   /* baseline of the last save/open/new: keeps the unsaved flag across reloads */
export var PB_TEST = /pagebreak/i;
export var LB_TEST = /linebreak/i;    /* <!--linebreak--> blank-line marker */
/* settings header comment: <!--settings:{...}--> (flat JSON) */
export var SETTINGS_RE = /^[ \t]*<!--\s*settings\s*:\s*(\{[\s\S]*?\})\s*-->\s*\n?/;
export var MD_ACCEPT_TYPES = [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] } }];
export var TABLE_INTERNAL = /^(TD|TH|TR|TBODY|THEAD|TFOOT)$/;

export var VOID_KEEP = /^(IMG|BR|HR|INPUT|SVG|CANVAS)$/;
export var MIN_LINE = 26;          /* px: never try to fit less than ~1.5 lines */
var meGuard = 0;

export var MD = null;
if (window.marked) {
  MD = (typeof window.marked.parse === 'function') ? window.marked
     : (window.marked.marked && typeof window.marked.marked.parse === 'function' ? window.marked.marked : null);
}