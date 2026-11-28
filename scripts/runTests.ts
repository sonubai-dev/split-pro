import fs from 'fs';
import path from 'path';
import { runSeniorEngineeringAudit } from '../src/lib/seniorTestSuite';
import { extractPosterFrameSafe } from '../src/lib/posterFrame';
import { getUserCredits, syncCreditsToFirestore } from '../src/lib/firebase';

async function main() {
  console.log('====================================================');
  console.log('   VISTAROAI SENIOR ENGINEERING VERIFICATION SUITE   ');
  console.log('====================================================\n');

  const suite = runSeniorEngineeringAudit();

  // Async Review Focus verification checks
  const posterSafe = (await extractPosterFrameSafe('')) === null && (await extractPosterFrameSafe('blob:revoked')) === null;
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Poster Frame Extractor Null-Safe on Invalid/Revoked URL',
    category: 'Video',
    passed: posterSafe,
    durationMs: 0.1,
    details: 'extractPosterFrameSafe returns null without throwing on empty or invalid URLs',
  });

  const defaultCredits = await getUserCredits('');
  await syncCreditsToFirestore('uid_offline', 200);
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Firestore Credit Helpers Non-Blocking Offline',
    category: 'State',
    passed: defaultCredits === 250,
    durationMs: 0.1,
    details: `getUserCredits("")=${defaultCredits}, syncCreditsToFirestore non-throwing`,
  });

  const vercelConfig = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const rewrites: Array<{ source: string; destination: string }> = vercelConfig.rewrites || [];
  const apiIdx = rewrites.findIndex((r) => r.source.startsWith('/api/'));
  const spaIdx = rewrites.findIndex((r) => r.source === '/(.*)');
  const rewriteOrderOk = apiIdx !== -1 && spaIdx !== -1 && apiIdx < spaIdx;
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Vercel Rewrite Order (/api before SPA catch-all)',
    category: 'API',
    passed: rewriteOrderOk,
    durationMs: 0.1,
    details: `apiIdx=${apiIdx}, spaIdx=${spaIdx}`,
  });

  suite.allPassed = suite.results.every((r) => r.passed);

  suite.results.forEach((r) => {
    const icon = r.passed ? '✅ PASS' : '❌ FAIL';
    console.log(`[${icon}] Test ${r.testNumber} [${r.category}]: ${r.name} (${r.durationMs}ms)`);
    console.log(`       Details: ${r.details}\n`);
  });

  console.log('----------------------------------------------------');
  console.log(`Total Tests: ${suite.results.length} | Passed: ${suite.results.filter((r) => r.passed).length} | Failed: ${suite.results.filter((r) => !r.passed).length}`);
  console.log(`Total Execution Time: ${suite.totalDurationMs}ms`);
  console.log(`Verdict: ${suite.allPassed ? 'ALL TESTS PASSED (100% HEALTHY)' : 'TEST FAILURES DETECTED'}`);
  console.log('====================================================');

  if (!suite.allPassed) {
    process.exit(1);
  }
}

main();
