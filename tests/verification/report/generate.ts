import { CheckResult } from '../checks/level1.js';

export interface VerificationReport {
  status: 'HEALTHY' | 'BUGS_DETECTED';
  timestamp: string;
  activeBugFlags: string[];
  results: {
    level1: { passed: number; failed: number; checks: CheckResult[] };
    level2: { passed: number; failed: number; checks: CheckResult[] };
    level3: { passed: number; failed: number; checks: CheckResult[] };
  };
  evidence: {
    screenshots: string[];
    stateDiffs: any[];
    latencies: any[];
  };
}

export function generateReport(
  activeBugFlags: string[],
  level1Checks: CheckResult[],
  level2Checks: CheckResult[],
  level3Checks: CheckResult[],
  screenshots: string[] = [],
  stateDiffs: any[] = [],
  latencies: any[] = []
): VerificationReport {
  const level1Passed = level1Checks.filter(c => c.passed).length;
  const level1Failed = level1Checks.filter(c => !c.passed).length;
  const level2Passed = level2Checks.filter(c => c.passed).length;
  const level2Failed = level2Checks.filter(c => !c.passed).length;
  const level3Passed = level3Checks.filter(c => c.passed).length;
  const level3Failed = level3Checks.filter(c => !c.passed).length;

  const totalFailed = level1Failed + level2Failed + level3Failed;

  return {
    status: totalFailed > 0 ? 'BUGS_DETECTED' : 'HEALTHY',
    timestamp: new Date().toISOString(),
    activeBugFlags,
    results: {
      level1: { passed: level1Passed, failed: level1Failed, checks: level1Checks },
      level2: { passed: level2Passed, failed: level2Failed, checks: level2Checks },
      level3: { passed: level3Passed, failed: level3Failed, checks: level3Checks },
    },
    evidence: { screenshots, stateDiffs, latencies },
  };
}

export function generateMarkdown(report: VerificationReport): string {
  const md = [
    '# Verification Report',
    '',
    `**Status**: ${report.status === 'HEALTHY' ? '✅ HEALTHY' : '❌ BUGS_DETECTED'}`,
    `**Timestamp**: ${report.timestamp}`,
    `**Active Bug Flags**: ${report.activeBugFlags.length > 0 ? report.activeBugFlags.join(', ') : 'None'}`,
    '',
    '## Summary',
    '',
    `| Level | Passed | Failed | Total |`,
    `|-------|--------|--------|-------|`,
    `| Level 1 | ${report.results.level1.passed} | ${report.results.level1.failed} | ${report.results.level1.passed + report.results.level1.failed} |`,
    `| Level 2 | ${report.results.level2.passed} | ${report.results.level2.failed} | ${report.results.level2.passed + report.results.level2.failed} |`,
    `| Level 3 | ${report.results.level3.passed} | ${report.results.level3.failed} | ${report.results.level3.passed + report.results.level3.failed} |`,
    '',
    '## Detailed Results',
    '',
    '### Level 1: Layout & Basic Flow',
    '',
    ...report.results.level1.checks.map(c => `- ${c.passed ? '✅' : '❌'} **${c.name}**${c.error ? `\n  - Error: ${c.error}` : ''}`),
    '',
    '### Level 2: Incident State & Faults',
    '',
    ...report.results.level2.checks.map(c => `- ${c.passed ? '✅' : '❌'} **${c.name}**${c.error ? `\n  - Error: ${c.error}` : ''}`),
    '',
    '### Level 3: Sync & Resilience',
    '',
    ...report.results.level3.checks.map(c => `- ${c.passed ? '✅' : '❌'} **${c.name}**${c.error ? `\n  - Error: ${c.error}` : ''}`),
    '',
    '## Evidence',
    '',
    `**Screenshots**: ${report.evidence.screenshots.length > 0 ? report.evidence.screenshots.join(', ') : 'None captured'}`,
    `**State Diffs**: ${report.evidence.stateDiffs.length}`,
    `**Latency Measurements**: ${report.evidence.latencies.length}`,
    '',
  ].join('\n');

  return md;
}

export function writeReportFiles(report: VerificationReport, outputDir: string): void {
  const fs = require('fs');
  const path = require('path');

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const jsonPath = path.join(outputDir, 'verification-report.json');
  const mdPath = path.join(outputDir, 'verification-report.md');

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(mdPath, generateMarkdown(report));

  console.log(`Report written to ${jsonPath} and ${mdPath}`);
}
