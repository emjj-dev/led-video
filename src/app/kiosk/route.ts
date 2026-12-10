import { buildTvHtml, tvHtmlResponse } from "@/lib/tv-html";

export async function GET() {
  const html = await buildTvHtml();
  return tvHtmlResponse(html);
}
