# shutter-count

Read a camera's shutter count (number of actuations) from **one original photo**, in pure JavaScript with no dependencies. It runs in the browser (for example in a Web Worker, so the photo never leaves the device) and in Node.

This is the reader behind **[Find Shutter Count](https://findshuttercount.com/)**, a free in-browser shutter count checker. If you just want to check a camera, use the website: drop a photo, nothing is uploaded.

## What it reads

| Brand | Where the count is | Status |
|---|---|---|
| Nikon (DSLR, Nikon 1, Z) | maker-note tag `0x00A7` ShutterCount | supported |
| Sony (Alpha, NEX, RX) | encrypted maker-note tag `0x9050` (a/b/c/d layouts by model) | supported |
| Pentax | maker-note tag `0x005D`, date/time encrypted | supported |
| Fujifilm (X-T1 and later) | maker-note tag `0x1438` ImageCount, read per model: all 16 bits from the X-T4 on; on older bodies the low 15 bits, plus 32,768 once the top bit has cleared (ExifTool reads 15 bits for every model, so above 32,767 results can differ). Includes electronic-shutter and pre-shot frames | beta |
| Canon EOS R3, R5, R6, R6 Mark II, R7, R8, R10, R50, R100, RP, 1D Mark III, G5 X Mark II | CameraInfo, or CTMD timed metadata at the end of CR3 files | beta |
| Canon DSLRs (5D, 6D, 7D, xxD, Rebel), Olympus/OM, Panasonic, Leica | not stored in photos | returns a reason, never a guessed number |

It was checked against 73 real camera files, and on each one it returns the same value as ExifTool 13.64. The files themselves are not in this repository.

## Use

```js
import { readShutterCount } from 'shutter-count';

const bytes = new Uint8Array(await file.arrayBuffer()); // a File from <input type="file">, or fs.readFileSync(path) in Node
const r = readShutterCount(bytes, file.name);

if (r.count != null) console.log(`${r.make} ${r.model}: ${r.count}`);
else console.log('No count:', r.reason, r.notes);
```

The result object:

- `count` — the number, or `null`
- `kind` — what the number is (shutter count, mechanical shutter count, image count)
- `reason` when there is no count: `brand` (this brand does not store it), `model`, `no-makernote` (the file was edited or re-saved and lost its maker notes), `truncated`, `format`, `corrupt`, …
- `make`, `model`, `date`, `software`, `edited`, `notes[]`, `warnings[]`

Command line (Node 18+; not published on npm yet, so run it from a clone):

```
git clone https://github.com/shenjiayi692-maker/shutter-count.git
node shutter-count/bin/shutter-count.js DSC_0001.NEF IMG_0042.CR3
```

## Rated shutter life (ratings.js)

`ratings.js` is a table of the shutter life each maker has published for 56 bodies (Nikon, Canon, Sony, Fujifilm, Ricoh/Pentax). A figure goes in only when the maker's own product page, press release or brochure states it, and every row names that source. Figures from reviews, shops or forums are left out, so a missing model means no maker figure is on file.

```js
import { ratingFor, RATINGS } from 'shutter-count/ratings';
ratingFor('ILCE-7M3'); // { name: 'Sony A7 III', n: 200000, q: 'about', by: 'Sony', src: '…', srcJa: '…' }
```

Pass the model as written in the photo (EXIF Model, for example `r.model` from `readShutterCount`). A rated figure is the maker's test result, not a guarantee: shutters can fail earlier or last much longer.

## Why a photo must be original

The counter lives in the manufacturer's private "maker notes". Phone galleries, messaging apps, editors and most websites drop or rewrite that block, so a forwarded or edited JPG usually has no count. Use the file straight from the memory card (RAW is the safest).

## Credits and license

The counter locations, the Sony cipher, the Pentax decryption and the model rules are ported from [ExifTool](https://exiftool.org/) by Phil Harvey (version 13.64). Only the parts needed to read one counter were ported. Like ExifTool, this code is free software under the same terms as Perl itself: the Artistic License or the GNU GPL (version 1 or later). See `LICENSE`.

Not affiliated with or endorsed by Nikon, Sony, Canon, Fujifilm, Pentax/Ricoh or any other camera maker.
