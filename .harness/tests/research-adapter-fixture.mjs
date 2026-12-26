// Deterministic mechanical collector/verifier for integration tests only. It is
// not a browser, search service, LLM, or live internet adapter.
export async function collector(brief) {
  const publishedAt = brief.asOf;
  const evidence = [];
  for (const question of brief.explicitQuestions) {
    if (/retirement date/i.test(question.question)) evidence.push({
      id: 'E-retirement', claimIds: question.claimIds, claim: 'The official WidgetAPI retirement date is 2027-06-30', value: '2027-06-30',
      quote: 'WidgetAPI reaches end of support and is retired on June 30, 2027.', url: 'https://vendor.example.test/widgetapi/retirement-notice',
      locator: 'Retirement notice, date line', publisher: 'vendor documentation', publishedAt, primary: true,
    });
    else if (/support status/i.test(question.question)) evidence.push({
      id: 'E-supported', claimIds: question.claimIds, claim: 'WidgetAPI is currently in supported status', value: 'supported',
      quote: 'WidgetAPI remains in supported status through 2027-06-30.', url: 'https://vendor.example.test/widgetapi/support',
      locator: 'Status section, first paragraph', publisher: 'vendor documentation', publishedAt, primary: true,
    });
  }
  return { evidence, usage: { usd: 0.012, tokens: 700 } };
}

export async function verifier(request) {
  return {
    verifications: request.evidence.map((evidence) => ({ evidenceId: evidence.id, support: 'supports', authority: 'primary', freshness: 'current', relevance: 'relevant', conflict: false, missingCounterevidence: [] })),
    gaps: [], usage: { usd: 0.04, tokens: 900 },
  };
}
