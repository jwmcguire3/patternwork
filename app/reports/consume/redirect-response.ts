import { NextResponse } from "next/server";
import { issueReportViewCookie, REPORT_VIEW_COOKIE, reportViewCookieOptions } from "../_server/access";

export function reportViewRedirectResponse(url: URL, access: { readonly sessionId: string; readonly expiresAt: Date }): NextResponse {
  const response = NextResponse.redirect(new URL(`/reports/${encodeURIComponent(access.sessionId)}`, url.origin), 303);
  response.cookies.set(REPORT_VIEW_COOKIE, issueReportViewCookie(access.sessionId, access.expiresAt), reportViewCookieOptions);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
