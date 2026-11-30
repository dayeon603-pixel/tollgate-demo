// Writes icons/sprite.svg from js/ws/icons.js. Run: node scripts/build_sprite.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spriteFile } from '../js/ws/icons.js';

const target = fileURLToPath(new URL('../icons/sprite.svg', import.meta.url));
writeFileSync(target, spriteFile());
console.log(`wrote ${target}`);
