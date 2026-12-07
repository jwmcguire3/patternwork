import { NextResponse } from "next/server";
import { consumeViewReportToken } from "../_server/access";
import { reportViewRedirectResponse } from "./redirect-response";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  try {
    const access = await consumeViewReportToken(token);
    return reportViewRedirectResponse(url, access);
  } catch {
    return NextResponse.redirect(new URL("/reports?error=invalid", url.origin), 303);
  }
}
