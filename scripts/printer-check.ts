/**
 * Talks to a printer from your computer using the same code the app uses.
 *
 *   npx tsx scripts/printer-check.ts <host>                 status + dry-run validation
 *   npx tsx scripts/printer-check.ts <host> --print a.jpg   really print one JPEG page
 *
 * Optional: --media na_letter_8.5x11in | iso_a4_210x297mm   --mono   --draft
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { basename } from 'node:path';
import {
  describeReason,
  getActiveJobs,
  getJob,
  getPrinterInfo,
  isJobFinished,
  printDocument,
  setTransport,
  validateJob,
  type PrintOptions,
  type Printer,
} from '../src/printer/client';

const args = process.argv.slice(2);
const host = args.find((arg) => !arg.startsWith('--') && !arg.endsWith('.jpg'));
if (!host) {
  console.error('Usage: npx tsx scripts/printer-check.ts <host> [--print page.jpg]');
  process.exit(1);
}
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

const printer: Printer = { host: host.split(":")[0], port: Number(host.split(":")[1] ?? 631), path: 'ipp/print', name: host };

// node:http keeps header capitalisation, which this printer insists on.
setTransport(
  (url, body, timeoutMs) =>
    new Promise((resolve, reject) => {
      const request = http.request(
        url,
        {
          method: 'POST',
          family: 4,
          timeout: timeoutMs,
          headers: { 'Content-Type': 'application/ipp', 'Content-Length': String(body.length) },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
        },
      );
      request.on('timeout', () => request.destroy(new Error('The printer took too long to answer.')));
      request.on('error', reject);
      request.end(body);
    }),
);

async function main() {
  const info = await getPrinterInfo(printer);
  console.log(`${info.name}  (${info.model})`);
  console.log(`  state:      ${info.state}${info.acceptingJobs ? '' : ' — not accepting jobs'}`);
  console.log(`  notices:    ${info.stateReasons.map(describeReason).join(', ') || 'none'}`);
  console.log(`  queued:     ${info.queuedJobs}`);
  console.log(`  formats:    ${info.formats.join(', ')}`);
  console.log(`  color:      ${info.colorModes.join(', ')}`);
  console.log(`  quality:    ${info.qualities.join(', ')}`);
  console.log(`  scaling:    ${info.scalings.join(', ')}`);
  console.log(`  paper:      default ${info.mediaDefault}, ${info.mediaSupported.length} sizes`);
  console.log(`  max JPEG:   ${(info.maxJpegBytes / 1024 / 1024).toFixed(0)} MB`);
  console.log(`  web page:   ${info.webUrl}`);

  const file = option('print');
  const options: PrintOptions = {
    jobName: file ? basename(file) : 'printitHP check',
    copies: 1,
    colorMode: flag('mono') ? 'monochrome' : 'color',
    quality: flag('draft') ? 'draft' : 'normal',
    media: option('media') ?? 'na_letter_8.5x11in',
    scaling: 'fit',
  };

  await validateJob(printer, options);
  console.log(`\nValidate-Job: the printer would accept a JPEG page on ${options.media}.`);

  const active = await getActiveJobs(printer);
  console.log(`Active jobs: ${active.length ? active.map((j) => `#${j.id} ${j.state}`).join(', ') : 'none'}`);

  if (file) {
    const data = new Uint8Array(readFileSync(file));
    console.log(`\nSending ${basename(file)} (${(data.length / 1024).toFixed(0)} KB)…`);
    const jobId = await printDocument(printer, data, options);
    console.log(`Accepted as job #${jobId}`);
    let last = '';
    for (let i = 0; i < 90; i++) {
      const job = await getJob(printer, jobId);
      const line = `${job.state}${job.reasons.length ? ` (${job.reasons.join(', ')})` : ''}`;
      if (line !== last) console.log(`  ${line}`);
      last = line;
      if (isJobFinished(job.state)) break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
