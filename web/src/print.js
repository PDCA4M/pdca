import { api } from './api.js';
import { computeTotal } from '@shared/modules.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Opens a print-ready page (Print → Save as PDF) for quotations, invoices, purchase orders and test reports,
// using the letterhead and bank details from the selected template.
export async function printRecord(def, rec, org) {
  const w = window.open('', '_blank');
  if (!w) { alert('Allow pop-ups to print.'); return; }
  let tpl = {};
  if (rec.template_id) {
    const all = await api('/org/templates').catch(() => []);
    tpl = all.find((t) => t.id === rec.template_id)?.data || {};
  }
  let party = {};
  const partyId = rec.customer_id || rec.supplier_id;
  if (partyId) party = await api(`/records/${rec.customer_id ? 'customers' : 'suppliers'}/${partyId}`).catch(() => ({}));

  const company = tpl.company_name || org?.name || '';
  let body = '';
  if (def.name === 'reports') {
    body = `<table><thead><tr><th>Parameter</th><th>Unit</th><th>Method</th><th>Result</th><th>LOQ/LOD</th><th>Limit</th></tr></thead><tbody>
      ${(rec.results || []).map((r) => `<tr><td>${esc(r.parameter)}</td><td>${esc(r.unit)}</td><td>${esc(r.method)}</td><td>${esc(r.result)}</td><td>${esc(r.loq)}</td><td>${esc(r.limit)}</td></tr>`).join('')}
      </tbody></table><p>${esc(rec.remarks)}</p>`;
  } else {
    const items = rec.items || [];
    const sub = items.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
    const disc = sub * (Number(rec.discount) || 0) / 100;
    const tax = (sub - disc) * (Number(rec.tax_rate) || 0) / 100;
    const split = rec.supply_type === 'inter_state'
      ? `<tr><td colspan="4">IGST ${esc(rec.tax_rate)}%</td><td>${inr(tax)}</td></tr>`
      : `<tr><td colspan="4">CGST ${esc((rec.tax_rate || 0) / 2)}%</td><td>${inr(tax / 2)}</td></tr><tr><td colspan="4">SGST ${esc((rec.tax_rate || 0) / 2)}%</td><td>${inr(tax / 2)}</td></tr>`;
    body = `${rec.scope || tpl.scope ? `<h3>Scope of work</h3><p>${esc(rec.scope || tpl.scope)}</p>` : ''}
      <table><thead><tr><th>#</th><th>Description</th><th>SAC/HSN</th><th>Qty × Rate</th><th>Amount</th></tr></thead><tbody>
      ${items.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td>${esc(l.sac)}</td><td>${esc(l.qty)} × ${inr(l.rate)}</td><td>${inr((Number(l.qty) || 0) * (Number(l.rate) || 0))}</td></tr>`).join('')}
      <tr><td colspan="4">Subtotal</td><td>${inr(sub)}</td></tr>
      ${disc ? `<tr><td colspan="4">Discount ${esc(rec.discount)}%</td><td>-${inr(disc)}</td></tr>` : ''}
      ${split}
      <tr class="total"><td colspan="4">Total</td><td>${inr(computeTotal(rec))}</td></tr>
      </tbody></table>
      ${tpl.bank_name ? `<h3>Payment details</h3><p>${esc(tpl.bank_name)} · A/c ${esc(tpl.account_number)} · IFSC ${esc(tpl.ifsc)}${tpl.upi ? ' · UPI ' + esc(tpl.upi) : ''}</p>` : ''}
      ${rec.terms || tpl.terms ? `<h3>Terms</h3><p>${esc(rec.terms || tpl.terms)}</p>` : ''}`;
  }

  w.document.write(`<!doctype html><html><head><title>${esc(def.singular)} ${esc(rec.number || '')}</title><style>
    body{font-family:Arial,sans-serif;margin:32px;color:#111;font-size:13px} h1{margin:0;font-size:20px} h2{font-size:16px;margin:24px 0 8px}
    h3{font-size:13px;margin:18px 0 4px} table{width:100%;border-collapse:collapse;margin-top:12px} th,td{border:1px solid #ccc;padding:6px;text-align:left}
    .head{display:flex;justify-content:space-between;border-bottom:2px solid #0f766e;padding-bottom:12px} .total td{font-weight:bold}
    .muted{color:#555} img{max-height:60px} .sign{margin-top:40px;text-align:right}
  </style></head><body>
    <div class="head"><div>${tpl.logo_url ? `<img src="${esc(tpl.logo_url)}" alt="">` : ''}<h1>${esc(company)}</h1>
      <div class="muted">${esc(tpl.address || org?.address || '')}<br>${esc(tpl.phone || '')} ${esc(tpl.email || '')}${tpl.gstin ? '<br>GSTIN ' + esc(tpl.gstin) : ''}</div></div>
      <div style="text-align:right"><h2 style="margin:0">${esc(def.singular)}</h2>${esc(rec.number || '')}<br>${esc(rec.date || rec.reported_on || '')}
      ${rec.valid_until ? '<br>Valid until ' + esc(rec.valid_until) : ''}${rec.due_date ? '<br>Due ' + esc(rec.due_date) : ''}</div></div>
    <h3>To</h3><p>${esc(party.name)}<br>${esc(party.contact_person || party.contact || '')}<br>${esc(party.address || '')}${party.gstin ? '<br>GSTIN ' + esc(party.gstin) : ''}</p>
    ${body}
    <div class="sign">${tpl.signature_url ? `<img src="${esc(tpl.signature_url)}" alt=""><br>` : ''}For ${esc(company)}<br>${esc(tpl.from_name || '')}</div>
    <script>window.onload = () => window.print();</script>
  </body></html>`);
  w.document.close();
}
