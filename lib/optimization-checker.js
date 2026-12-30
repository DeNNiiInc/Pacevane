// Only count scored audits that actually ran in this version of Lighthouse.
const groups = {
  Images: ['image-delivery-insight', 'uses-optimized-images'],
  Compression: ['uses-text-compression'],
  Caching: ['cache-insight', 'uses-long-cache-ttl'],
  Rendering: ['render-blocking-insight', 'render-blocking-resources'],
  JavaScript: ['unused-javascript', 'unminified-javascript', 'legacy-javascript-insight'],
  CSS: ['unused-css-rules', 'unminified-css'],
  Protocol: ['modern-http-insight', 'uses-http2'],
  Loading: ['document-latency-insight', 'lcp-discovery-insight', 'font-display-insight']
};

function analyzeOptimizations({ audits }) {
  const checks = [];
  let totalChecks = 0;
  for (const [category, keys] of Object.entries(groups)) {
    for (const key of keys) {
      const audit = audits[key];
      if (!Number.isFinite(audit?.score)) continue;
      totalChecks++;
      if (audit.score >= 0.9) continue;
      checks.push({
        category, title: audit.title,
        description: audit.displayValue || 'See the Lighthouse report for affected resources.',
        savings: audit.details?.overallSavingsMs ?? audit.metricSavings?.LCP ?? 0,
        status: audit.score < 0.5 ? 'error' : 'warning'
      });
    }
  }
  checks.sort((a,b) => b.savings - a.savings);
  const passed = totalChecks - checks.length;
  const errors = checks.filter(check => check.status === 'error').length;
  return { checks, summary: { totalChecks, passed, errors, warnings: checks.length - errors,
    score: totalChecks ? Math.round(passed / totalChecks * 100) : null } };
}
module.exports = { analyzeOptimizations };
