// The parts of vibe-audit.mjs that need no browser, so tests can load them.

/** The app under audit: localhost on $WIKIMEM_AUDIT_PORT, or 3456. */
export function auditBaseUrl(env) {
  return `http://localhost:${env.WIKIMEM_AUDIT_PORT || '3456'}`;
}

/** 1 when any surface failed or logged a console error, else 0. */
export function auditExitCode(summary) {
  return summary.surfacesFailed > 0 || summary.surfacesWithErrors > 0 ? 1 : 0;
}
