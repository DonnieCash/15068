// NK Spatial Commerce: the storefront's entry point. The same file starts every business.
//
// The five parts, each in its own folder:
//   business/     who the business is and how it looks      (business.json)
//   inventory/    what is for sale, with photos             (inventory.json)
//   environment/  the 3D space and where things can sit     (environment.json)
//   interaction/  moving, looking, selecting, the panel and the list
//   commerce/     what the main button does
//
// A storefront page is a folder holding those three JSON files, its photos and the small
// index.html every storefront shares. No code changes per business.
import { loadBusiness, applyBranding } from './business/business.js';
import { loadInventory } from './inventory/inventory.js';
import { createShell } from './interaction/shell.js';
import { el } from './util.js';

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
}

async function main() {
  const root = document.getElementById('nks-root');
  if (!root) return;
  const base = new URL(root.getAttribute('data-business') || './', document.baseURI);
  const params = new URLSearchParams(location.search);

  let business, inventory;
  try {
    business = await loadBusiness(base);
    applyBranding(business, root);
    inventory = await loadInventory(business.inventoryUrl);
  } catch (e) {
    console.error(e);
    root.classList.add('nks-root');
    root.replaceChildren(el('div', { class: 'nks-loading' },
      el('p', { class: 'nks-loading-name', text: 'This storefront could not open' }),
      el('p', { class: 'nks-loading-text', text: String(e && e.message ? e.message : e) })));
    return;
  }

  const shell = createShell(root, business, inventory);
  window.nks = { business, inventory, shell, view: null };   // handy for support and testing

  if (params.has('list')) { shell.listOnly('chosen'); shell.fromHash(); return; }
  if (!hasWebGL()) { shell.listOnly('no-webgl'); shell.fromHash(); return; }

  try {
    shell.setProgress(0.08, 'Loading the 3D viewer');
    const { startView } = await import('./interaction/view3d.js');
    if (shell.isListOnly()) return;
    const view = await startView({ shell, business, inventory, params });
    if (shell.isListOnly()) { view.dispose(); return; }
    window.nks.view = view;
    shell.attachView(view, view.info);
  } catch (e) {
    console.error('[nks] 3D view failed:', e);
    shell.listOnly('failed');
  }
  shell.fromHash();
}

main();
