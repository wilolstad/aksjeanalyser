// Laster ned SECs offentlige selskapsliste og lagrer den kompakt i Workeren.
import { writeFile } from 'node:fs/promises';
import { tickerList } from '../worker/src/sec.js';
const r = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: { 'User-Agent': 'aksjeanalyser/1.0' } });
if (!r.ok) throw new Error(`SEC svarte med ${r.status}. Vent ti minutter og prøv igjen.`);
const list = tickerList(await r.json());
if (list.split('\n').length < 5000) throw new Error('Listen er uventet kort. Beholder den gamle.');
await writeFile(new URL('../worker/src/sec-tickers.js', import.meta.url), `// Laget av npm run tickers\nexport const TICKERS = \`${list}\`;\n`);
console.log(`${list.split('\n').length} selskaper lagret.`);
