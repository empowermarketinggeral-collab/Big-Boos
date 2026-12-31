/* ---------------------------------------------------------
   PREÇOS DOS SERVIÇOS (pricing_calculations) — usados pela calculadora
   ("Serviços e preços") e pelas propostas dos Clientes novos.
--------------------------------------------------------- */

export function mapProductRow(row) {
  return {
    id: row.id,
    type: row.pricing_type,
    name: row.name,
    marginPct: row.margin_pct,
    exclusivity: row.exclusivity,
    currentPrice: row.current_price_practiced != null ? String(row.current_price_practiced) : "",
    costLines: row.cost_lines || [],
    deliverables: row.deliverables || [],
    ...(row.inputs || {}),
  };
}

export function calcTotals(product) {
  const lineTotal = product.costLines.reduce((sum, l) => sum + (parseFloat(l.amount) || 0), 0);
  const margin = (parseFloat(product.marginPct) || 0) / 100;
  const exclusivity = parseFloat(product.exclusivity) || 1;
  let baseCost = lineTotal;
  let unitLabel = "por unidade";

  if (product.type === "servico_hora") {
    const hours = parseFloat(product.hoursPerSession) || 0;
    const rate = parseFloat(product.hourlyRate) || 0;
    baseCost = lineTotal + hours * rate;
    unitLabel = "por sessão";
  } else if (product.type === "produto_fisico") {
    const qty = parseFloat(product.quantity) || 1;
    baseCost = lineTotal / qty;
    unitLabel = "por unidade";
  } else if (product.type === "pacote_projeto") {
    const rate = parseFloat(product.hourlyRate) || 0;
    const deliverablesCost = (product.deliverables || []).reduce((sum, d) => sum + (parseFloat(d.hours) || 0) * rate, 0);
    baseCost = lineTotal + deliverablesCost;
    unitLabel = "por projeto";
  } else if (product.type === "recorrente") {
    const setup = parseFloat(product.setupCost) || 0;
    const months = parseFloat(product.amortizeMonths) || 1;
    baseCost = lineTotal + setup / months;
    unitLabel = "por mês";
  }

  const suggested = baseCost * (1 + margin) * exclusivity;
  const currentPrice = parseFloat(product.currentPrice) || null;
  const realMarginPct = currentPrice ? ((currentPrice - baseCost) / currentPrice) * 100 : null;
  return { costPerUnit: baseCost, suggested, currentPrice, realMarginPct, unitLabel };
}

// Preço a pôr numa proposta: o praticado, se existir; senão o sugerido.
export function proposalPrice(product) {
  const t = calcTotals(product);
  const value = t.currentPrice != null ? t.currentPrice : t.suggested;
  return Number.isFinite(value) ? Math.round(value * 100) : 0;
}
