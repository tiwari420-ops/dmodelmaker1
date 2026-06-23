import { createFileRoute } from "@tanstack/react-router";
import { generateText } from "ai";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";
import { resolveCompany } from "@/data/universe";
import {
  buildIncome, buildBalance, buildCashFlow, buildRatios,
  defaultForecast, projectForecast, defaultDCFInputs, runDCF, relativeValuation,
} from "@/lib/financials";

export const Route = createFileRoute("/api/report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env.LOVABLE_API_KEY;
        if (!apiKey) return new Response(JSON.stringify({ error: "Missing LOVABLE_API_KEY" }), { status: 500 });
        const { ticker } = (await request.json()) as { ticker: string };
        const c = resolveCompany(ticker);
        if (!c) return new Response(JSON.stringify({ error: "Company not found" }), { status: 404 });

        const inc = buildIncome(c.history, c.history[c.history.length - 1].shares);
        const bal = buildBalance(c.history);
        const cf = buildCashFlow(c.history, inc);
        const ratios = buildRatios(inc, bal, c.history);
        const f = defaultForecast(c);
        const fc = projectForecast(c, f);
        const dcf = runDCF(c, fc, defaultDCFInputs(c));
        const rel = relativeValuation(c);
        const last = inc[inc.length - 1];

        const context = [
          `${c.name} (NSE:${c.ticker}) — ${c.sector} / ${c.industry}`,
          c.description,
          `CMP ₹${c.cmp}, MCap ₹${(rel.marketCap / 1e5).toFixed(2)} L Cr, EV ₹${(rel.enterpriseValue / 1e5).toFixed(2)} L Cr`,
          `Multiples: PE ${rel.pe.toFixed(1)}x, PB ${rel.pb.toFixed(1)}x, EV/EBITDA ${rel.evEbitda.toFixed(1)}x`,
          `5Y revenue CAGR ${(((last.revenue / inc[0].revenue) ** (1 / (inc.length - 1)) - 1) * 100).toFixed(1)}%`,
          `Latest FY (${last.year}): Revenue ₹${last.revenue.toFixed(0)} Cr, EBITDA margin ${((last.ebitda / last.revenue) * 100).toFixed(1)}%, PAT ₹${last.pat.toFixed(0)} Cr, EPS ₹${last.eps.toFixed(1)}`,
          `Latest ratios: ROE ${(ratios[ratios.length - 1].roe * 100).toFixed(1)}%, ROCE ${(ratios[ratios.length - 1].roce * 100).toFixed(1)}%, D/E ${ratios[ratios.length - 1].debtEquity.toFixed(2)}`,
          `FCF trend: ${cf.map((x) => `${x.year} ₹${x.fcf.toFixed(0)} Cr`).join(", ")}`,
          `Forecast: ${f.revenueGrowth.toFixed(1)}% revenue growth, ${f.ebitdaMargin.toFixed(1)}% EBITDA margin, ${f.years}y horizon`,
          `DCF: WACC ${(dcf.wacc * 100).toFixed(2)}%, terminal growth 4.5%, intrinsic ₹${dcf.intrinsicPrice.toFixed(0)} → ${(dcf.upside * 100).toFixed(1)}% upside vs CMP`,
          `Peers: ${c.peers.join(", ")}`,
        ].join("\n");

        const gateway = createLovableAiGatewayProvider(apiKey);
        const { text } = await generateText({
          model: gateway("google/gemini-3-flash-preview"),
          system: `You write institutional-grade Indian equity research reports. Output strict markdown with these H2 sections in this order:
## Business Overview
## Industry & Competitive Positioning
## Management & Strategy
## Financial Analysis
## Key Ratios
## Strengths
## Weaknesses
## Opportunities
## Risks
## Valuation Summary
## Investment Thesis
### Bull Case
### Base Case
### Bear Case
## Target Price & Recommendation

Use bullet points where natural. Quote concrete numbers (₹ Cr, %, x). End with a clear BUY / HOLD / SELL recommendation, a 12-month target price, and a one-line disclaimer that this is generated from seeded data and not investment advice.`,
          prompt: `Write the research note for the following company. Use only the data below.\n\n${context}`,
        });

        return Response.json({ markdown: text });
      },
    },
  },
});
