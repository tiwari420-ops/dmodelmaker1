import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, type UIMessage } from "ai";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";
import { resolveCompany } from "@/data/universe";
import {
  buildIncome, buildBalance, buildCashFlow, buildRatios,
  defaultForecast, projectForecast, defaultDCFInputs, runDCF, relativeValuation,
} from "@/lib/financials";

function companyContext(ticker: string): string {
  const c = resolveCompany(ticker);
  if (!c) return "No company context available.";
  const inc = buildIncome(c.history, c.history[c.history.length - 1].shares);
  const bal = buildBalance(c.history);
  const cf = buildCashFlow(c.history, inc);
  const ratios = buildRatios(inc, bal, c.history);
  const f = defaultForecast(c);
  const fc = projectForecast(c, f);
  const dcf = runDCF(c, fc, defaultDCFInputs(c));
  const rel = relativeValuation(c);
  const last = inc[inc.length - 1];
  return [
    `Company: ${c.name} (NSE:${c.ticker}${c.bse ? ` / BSE:${c.bse}` : ""})`,
    `Sector: ${c.sector} | Industry: ${c.industry}`,
    `Description: ${c.description}`,
    `CMP: ₹${c.cmp} | MCap: ₹${(rel.marketCap / 1e5).toFixed(2)} L Cr | EV: ₹${(rel.enterpriseValue / 1e5).toFixed(2)} L Cr`,
    `Multiples: PE ${rel.pe.toFixed(1)}x, PB ${rel.pb.toFixed(1)}x, EV/EBITDA ${rel.evEbitda.toFixed(1)}x`,
    `DCF: WACC ${(dcf.wacc * 100).toFixed(2)}%, Intrinsic ₹${dcf.intrinsicPrice.toFixed(0)} (${(dcf.upside * 100).toFixed(1)}% vs CMP)`,
    `Last FY (${last.year}): Revenue ₹${last.revenue.toFixed(0)} Cr | EBITDA margin ${((last.ebitda / last.revenue) * 100).toFixed(1)}% | PAT ₹${last.pat.toFixed(0)} Cr | EPS ₹${last.eps.toFixed(1)}`,
    `Historical income (₹ Cr):\n${inc.map((r) => `  ${r.year}: Rev ${r.revenue.toFixed(0)}, EBITDA ${r.ebitda.toFixed(0)}, PAT ${r.pat.toFixed(0)}, EPS ${r.eps.toFixed(2)}`).join("\n")}`,
    `Cash flows (₹ Cr):\n${cf.map((r) => `  ${r.year}: CFO ${r.cfo.toFixed(0)}, Capex ${r.capex.toFixed(0)}, FCF ${r.fcf.toFixed(0)}`).join("\n")}`,
    `Key ratios:\n${ratios.map((r) => `  ${r.year}: ROE ${(r.roe * 100).toFixed(1)}%, ROCE ${(r.roce * 100).toFixed(1)}%, D/E ${r.debtEquity.toFixed(2)}`).join("\n")}`,
    `Forecast assumptions: revenue growth ${f.revenueGrowth.toFixed(1)}%, EBITDA margin ${f.ebitdaMargin.toFixed(1)}%, capex/sales ${f.capexPctRevenue.toFixed(1)}%`,
    `Peers: ${c.peers.join(", ")}`,
  ].join("\n");
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env.LOVABLE_API_KEY;
        if (!apiKey) {
          return new Response(JSON.stringify({ error: "Missing LOVABLE_API_KEY" }), { status: 500 });
        }
        const body = (await request.json()) as { messages: UIMessage[]; ticker?: string };
        const ctx = body.ticker ? companyContext(body.ticker) : "";
        const gateway = createLovableAiGatewayProvider(apiKey);
        const system = `You are an institutional-grade Indian equity analyst. Use only the data provided as context. Be quantitative, cite figures (with units like ₹ Cr or %), and structure answers with short sections or bullets. When asked about valuation, mention DCF intrinsic vs CMP and margin of safety. Always note that this is seeded research data, not live market data, and not investment advice.\n\n--- COMPANY CONTEXT ---\n${ctx}`;

        const result = streamText({
          model: gateway("google/gemini-3-flash-preview"),
          system,
          messages: await convertToModelMessages(body.messages),
        });
        return result.toUIMessageStreamResponse();
      },
    },
  },
});
