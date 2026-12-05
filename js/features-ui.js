/** features.html: mounts the brand mark and the two panels (indirect exposure, wallet ownership proof). */
import { initExposure } from './exposure-ui.js';
import { initWallet } from './wallet-ui.js';
import { markSvg } from './ws/icons.js';

const NAV_MARK_PX = 22;

const slot = document.getElementById('brand-mark');
if (slot && !slot.firstChild) slot.append(markSvg(document, { size: NAV_MARK_PX, animate: true, cls: 'mark--shell' }));

await Promise.all([initExposure(), initWallet()]);
