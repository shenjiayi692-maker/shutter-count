#!/usr/bin/env node
// Usage: shutter-count <photo> [more photos]   (prints the count, or why there is none)
import fs from 'node:fs';
import path from 'node:path';
import { readShutterCount } from '../index.js';

const files = process.argv.slice(2);
if (!files.length) { console.error('Usage: shutter-count <photo.jpg|nef|arw|cr3|raf|pef|dng> ...'); process.exit(1); }
let failed = 0;
for (const f of files) {
  const r = readShutterCount(fs.readFileSync(f), path.basename(f));
  const first = (r.make || '').split(/[\s,]/)[0].toLowerCase();
  const cam = (r.model && first && r.model.toLowerCase().startsWith(first) ? r.model : [r.make, r.model].filter(Boolean).join(' ')) || 'unknown camera';
  if (r.count != null) console.log(`${f}: ${r.count} (${r.kind || 'shutter count'}, ${cam})`);
  else { failed++; console.log(`${f}: no count (${r.reason || 'unknown'}, ${cam})`); }
  for (const n of [...r.notes, ...r.warnings]) console.log(`  - ${n}`);
}
process.exit(failed && failed === files.length ? 2 : 0);
