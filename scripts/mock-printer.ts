/**
 * A fake printer for testing without paper:  npm run mock-printer
 *
 * It answers status requests, accepts print jobs, and saves every page image
 * it receives to dist/mock-printer/. In the app, add it by address:
 *   - from the Android emulator:  10.0.2.2:8631
 *   - from a phone on the same Wi-Fi:  <this computer's IP>:8631
 */
import http from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { decodeResponse, utf8Encode, ValueTag } from '../src/printer/ipp';

const OUTPUT_DIR = 'dist/mock-printer';
mkdirSync(OUTPUT_DIR, { recursive: true });

type Attr = [tag: number, name: string, value: string | number | boolean | [number, number]];
function encode(status: number, requestId: number, groups: Array<[number, Attr[]]>): Buffer {
  const parts: Buffer[] = [];
  const u16 = (n: number) => Buffer.from([(n >> 8) & 255, n & 255]);
  const i32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
  parts.push(Buffer.from([2, 0]), u16(status), i32(requestId));
  for (const [groupTag, attrs] of groups) {
    parts.push(Buffer.from([groupTag]));
    for (const [tag, name, value] of attrs) {
      const n = Buffer.from(utf8Encode(name));
      let v: Buffer;
      if (Array.isArray(value)) v = Buffer.concat([i32(value[0]), i32(value[1])]);
      else if (tag === ValueTag.Integer || tag === ValueTag.Enum) v = i32(value as number);
      else if (tag === ValueTag.Boolean) v = Buffer.from([value ? 1 : 0]);
      else v = Buffer.from(utf8Encode(String(value)));
      parts.push(Buffer.from([tag]), u16(n.length), n, u16(v.length), v);
    }
  }
  parts.push(Buffer.from([3]));
  return Buffer.concat(parts);
}
const base: Attr[] = [[ValueTag.Charset, 'attributes-charset', 'utf-8'], [ValueTag.NaturalLanguage, 'attributes-natural-language', 'en']];
const jobs = new Map<number, number>(); // job id -> polls seen
let nextJob = 100;

http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const msg = decodeResponse(new Uint8Array(body));
    const op = msg.statusCode; // in a request this field is the operation id
    const opAttrs = msg.groups[0]?.attributes ?? {};
    const jobAttrs = msg.groups.find((g) => g.tag === 2)?.attributes ?? {};
    let reply: Buffer;
    if (op === 0x0004 || op === 0x000a) {
      // Validate-Job: always fine. Get-Jobs: nothing waiting.
      reply = encode(0, msg.requestId, [[1, base]]);
    } else if (op === 0x000b) {
      reply = encode(0, msg.requestId, [[1, base], [4, [
        [ValueTag.Name, 'printer-dns-sd-name', 'Fake Test Printer'],
        [ValueTag.Text, 'printer-make-and-model', 'Mock IPP Printer'],
        [ValueTag.Uri, 'printer-uuid', 'urn:uuid:00000000-0000-0000-0000-00000000f4ke'],
        [ValueTag.Enum, 'printer-state', jobs.size && [...jobs.values()].some((p) => p < 3) ? 4 : 3],
        [ValueTag.Keyword, 'printer-state-reasons', 'none'],
        [ValueTag.Boolean, 'printer-is-accepting-jobs', true],
        [ValueTag.Integer, 'queued-job-count', 0],
        [ValueTag.MimeMediaType, 'document-format-supported', 'image/jpeg'],
        [ValueTag.RangeOfInteger, 'copies-supported', [1, 99]],
      ]]]);
    } else if (op === 0x0002) {
      const start = body.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
      const id = nextJob++;
      const jpeg = body.subarray(start);
      writeFileSync(`${OUTPUT_DIR}/job-${id}.jpg`, jpeg);
      jobs.set(id, 0);
      const headerNames = req.rawHeaders.filter((_, i) => i % 2 === 0).join(', ');
      console.log(`PRINT-JOB #${id}: jpeg ${jpeg.length} bytes (starts at ${start}, valid end ${jpeg[jpeg.length - 2] === 0xff && jpeg[jpeg.length - 1] === 0xd9})`);
      console.log(`  op attrs : ${JSON.stringify({ name: opAttrs['job-name'], format: opAttrs['document-format'], uri: opAttrs['printer-uri'] })}`);
      console.log(`  job attrs: ${JSON.stringify(jobAttrs)}`);
      console.log(`  http     : ${headerNames} | UA=${req.headers['user-agent']} | CL=${req.headers['content-length']} body=${body.length}`);
      reply = encode(0, msg.requestId, [[1, base], [2, [[ValueTag.Integer, 'job-id', id], [ValueTag.Enum, 'job-state', 5]]]]);
    } else if (op === 0x0009) {
      const id = (opAttrs['job-id']?.[0] as number) ?? 0;
      const polls = (jobs.get(id) ?? 0) + 1;
      jobs.set(id, polls);
      const state = polls >= 3 ? 9 : 5;
      if (polls === 3) console.log(`  job #${id} -> completed`);
      reply = encode(0, msg.requestId, [[1, base], [2, [[ValueTag.Integer, 'job-id', id], [ValueTag.Enum, 'job-state', state], [ValueTag.Keyword, 'job-state-reasons', state === 9 ? 'job-completed-successfully' : 'job-printing']]]]);
    } else if (op === 0x0008) {
      console.log(`CANCEL-JOB #${opAttrs['job-id']?.[0]}`);
      reply = encode(0, msg.requestId, [[1, base]]);
    } else {
      console.log(`unsupported op 0x${op.toString(16)}`);
      reply = encode(0x0501, msg.requestId, [[1, base]]);
    }
    res.writeHead(200, { 'Content-Type': 'application/ipp', 'Content-Length': reply.length });
    res.end(reply);
  });
}).listen(8631, '0.0.0.0', () => console.log(`Fake printer listening on port 8631; pages are saved to ${OUTPUT_DIR}/`));
